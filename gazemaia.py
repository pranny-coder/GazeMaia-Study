"""Offline gaze-conditioned move prediction with a frozen Maia-3 model.

Requires Python 3.11+, torch, numpy, chess, and CSSLab/maia3 (1e13597).
Run: python gazemaia.py --checkpoint maia3-79m.pt train.jsonl test.jsonl

Each line contains fen, participant, target_uci and sequence (ordered pairs of
milliseconds and algebraic squares, binned every 20 ms). Use only gaze available
before the player's first board interaction, with a predeclared exclusion margin.
Missing bins are allowed. Optional fields are prior_uci (from the initial board),
own_rating and opponent_rating. Both ratings default to 1500 for puzzle data.
Use completed sessions only. Local CPU inference, no live play or network API.
"""

import argparse
import json
import math
from pathlib import Path

import chess
import numpy as np
import torch as t
from maia3.dataset import get_legal_moves_mask, tokenize_board
from maia3.uci import Maia3UCIEngine, parse_args
from torch import nn
from torch.nn import functional as F

SEED = 713


def open_maia(checkpoint):
    if not Path(checkpoint).is_file():
        raise FileNotFoundError(checkpoint)
    cfg = parse_args(
        [
            "--model",
            "maia3-79m",
            "--device",
            "cpu",
            "--use-uci-history",
            "--checkpoint",
            str(checkpoint),
        ]
    )
    engine = Maia3UCIEngine(cfg)
    engine.ensure_model_loaded()
    engine.model.eval().requires_grad_(False)
    return engine


@t.no_grad()
def legal_policy(engine, fen, prior_uci=(), own_rating=1500, opponent_rating=1500):
    """Decode legal logits in absolute board coordinates, preserving promotions."""
    board = chess.Board(fen)
    if prior_uci:
        replay = chess.Board()
        for move in prior_uci:
            replay.push_uci(move)
        if replay.fen() != board.fen():
            raise ValueError("History does not end at the supplied position")
        board = replay
    if not board.is_valid() or board.is_game_over():
        raise ValueError("Expected a nonterminal legal position")
    engine.board = board.copy()
    cursor = board.copy()
    engine.history.clear()
    for _ in range(engine.cfg.history):
        engine.history.appendleft(tokenize_board(cursor))
        if not cursor.move_stack:
            break
        cursor.pop()
    x = engine._tokens_from_history(engine.history).unsqueeze(0)
    logits = engine.model(x, t.tensor([own_rating]), t.tensor([opponent_rating]))[0][0]
    ids = get_legal_moves_mask(board, engine.all_moves_dict).bool().nonzero().flatten()
    moves = [engine._move_from_index(int(i)) for i in ids]
    if set(moves) != set(board.legal_moves) or len(moves) != len(set(moves)):
        raise ValueError("Maia move decoding failed")
    return moves, logits[ids].float()


def validate_trace(seq):
    if not seq:
        raise ValueError("Missing gaze sequence")
    last = -20
    for ms, square in seq:
        if not math.isfinite(ms) or ms - last < 20 or square not in chess.SQUARE_NAMES:
            raise ValueError(
                "Expected chronologically ordered 20 ms square observations"
            )
        last = ms


def streams(rows):
    # Chronologically pool repeated square visits. Retain separate runs across missing samples.
    tokens = []
    maps = []
    stats = []
    coord = t.tensor([[q % 8, q // 8] for q in range(64)], dtype=t.float32)
    kernel = t.exp(-t.cdist(coord, coord).square() / 2)
    for r in rows:
        seq = r["sequence"]
        validate_trace(seq)
        sq = t.tensor([chess.parse_square(q) for _, q in seq])
        times = t.tensor([ms for ms, q in seq], dtype=t.float32)
        d = t.bincount(sq, minlength=64).float() / len(sq)
        late = t.zeros(64).scatter_add_(0, sq, ((times - times[-1]) / 600).softmax(0))
        maps.append(t.stack([d, d @ kernel, late, late @ kernel], 1))
        stats.append([float(d.max()), float(late.max()), math.log(len(sq)) / 6])
        visits = []
        for ms, q in zip(times.tolist(), sq.tolist()):
            if visits and visits[-1][0] == q and ms == visits[-1][2] + 20:
                visits[-1][2] = ms
            else:
                visits.append([q, ms, ms])
        # Use up to 48 visits sampled across the trial. Include time and duration.
        tokens.append(
            t.tensor(
                [
                    [
                        q % 8 / 3.5 - 1,
                        q // 8 / 3.5 - 1,
                        math.log1p((end - start + 20) / 20) / 4,
                        (end - times[0].item())
                        / max(20, times[-1].item() - times[0].item()),
                        math.exp((end - times[-1].item()) / 600),
                    ]
                    for q, start, end in [
                        visits[k]
                        for k in np.linspace(
                            0, len(visits) - 1, min(48, len(visits)), dtype=int
                        )
                    ]
                ],
                dtype=t.float32,
            )
        )
    return (
        nn.utils.rnn.pad_sequence(tokens, batch_first=True),
        t.stack(maps),
        t.tensor(stats),
    )


class Gaze(nn.Module):
    def __init__(self):
        super().__init__()
        self.embed = nn.Linear(5, 16)
        self.attn = nn.TransformerEncoderLayer(16, 2, 32, dropout=0.1, batch_first=True)
        self.readout = nn.Sequential(nn.Linear(24, 16), nn.Tanh(), nn.Linear(16, 1))

    def forward(self, seq, maps, ends):
        mask = seq[:, :, 2] == 0
        h = self.attn(self.embed(seq), src_key_padding_mask=mask)
        xy = t.stack([ends % 8, ends // 8], -1) / 3.5 - 1
        # Attention-weighted pooling at each candidate endpoint.
        affinity = -6 * (xy[:, :, :, None, :] - seq[:, None, None, :, :2]).square().sum(
            -1
        )
        w = (
            (affinity + self.score(h)[:, None, None, :])
            .masked_fill(mask[:, None, None, :], -1e4)
            .softmax(-1)
        )
        context = t.einsum("bmet,bth->bmeh", w, h[:, :, :8])
        local = maps[t.arange(len(maps))[:, None, None], ends]
        return self.readout(t.cat([context, local], 3).flatten(2)).squeeze(-1)

    def score(self, h):
        return h[:, :, 8]


class Fuse(nn.Module):
    def __init__(self, kind):
        super().__init__()
        self.kind = kind
        self.temp = nn.Parameter(t.tensor(0.0))
        self.bias = nn.Parameter(t.tensor(-1.0))
        self.gate = nn.Linear(4, 1, bias=False)
        nn.init.zeros_(self.gate.weight)

    def forward(self, p, g, stats, mask):
        temp = self.temp.exp().clamp(0.1, 5)
        w = self.bias.sigmoid().expand(len(p))
        if self.kind == "dynamic":
            lp = p.masked_fill(~mask, -1e4).log_softmax(1)
            ent = -(lp.exp() * lp).sum(1) / mask.sum(1).clamp_min(2).float().log()
            w = (
                self.bias + self.gate(t.cat([stats, ent[:, None]], 1)).flatten()
            ).sigmoid()
        if self.kind == "calibrated":
            w = t.zeros_like(w)
        return temp * p + w[:, None] * g, w


def fit_gaze(tr, seq, maps, ends, mask, y):
    t.manual_seed(SEED)
    g = Gaze()
    opt = t.optim.AdamW(g.parameters(), lr=0.004, weight_decay=0.02)
    for epoch in range(15):
        for i in tr[t.randperm(len(tr))].split(32):
            opt.zero_grad()
            loss = F.cross_entropy(
                g(seq[i], maps[i], ends[i]).masked_fill(~mask[i], -1e4), y[i]
            )
            loss.backward()
            nn.utils.clip_grad_norm_(g.parameters(), 1.0, error_if_nonfinite=True)
            opt.step()
    return g.eval()


def fit_fuse(kind, tr, prior, gaze, stats, mask, y):
    f = Fuse(kind)
    opt = t.optim.Adam(f.parameters(), lr=0.05)
    for _ in range(120):
        opt.zero_grad()
        score, _w = f(prior[tr], gaze[tr], stats[tr], mask[tr])
        loss = F.cross_entropy(score.masked_fill(~mask[tr], -1e4), y[tr]) + 0.01 * (
            f.temp.square() + f.gate.weight.square().sum()
        )
        loss.backward()
        opt.step()
    return f.eval()


@t.no_grad()
def predict(engine, gaze_model, fusion, fen, sequence, **context):
    """Return a probability per legal UCI move. Missing gaze falls back to Maia."""
    moves, p = legal_policy(engine, fen, **context)
    if sequence and len(moves) > 1:
        seq, maps, stats = streams([{"sequence": sequence}])
        ends = t.tensor([[[m.from_square, m.to_square] for m in moves]])
        g = gaze_model.eval()(seq, maps, ends)
        scores, _ = fusion.eval()(p[None, :], g, stats, t.ones_like(g, dtype=t.bool))
        p = scores[0]
    return dict(zip((m.uci() for m in moves), p.softmax(0).tolist(), strict=True))


def prepare(engine, rows):
    policies, ends, labels = [], [], []
    cache = {}
    for row in rows:
        key = (
            row["fen"],
            tuple(row.get("prior_uci", [])),
            row.get("own_rating", 1500),
            row.get("opponent_rating", 1500),
        )
        if key not in cache:
            cache[key] = legal_policy(engine, *key)
        moves, p = cache[key]
        policies.append(p)
        ends.append(t.tensor([[m.from_square, m.to_square] for m in moves]))
        labels.append([m.uci() for m in moves].index(row["target_uci"]))
    pad = nn.utils.rnn.pad_sequence
    prior = pad(policies, batch_first=True)
    mask = (
        t.arange(prior.size(1))[None, :] < t.tensor([len(p) for p in policies])[:, None]
    )
    return prior, pad(ends, batch_first=True), mask, t.tensor(labels)


def benchmark(engine, train, test):
    """Fit on training participants and compare on identical held-out decisions."""
    if not train or not test:
        raise ValueError("Both splits must contain examples")
    groups = [{r["participant"] for r in rows} for rows in (train, test)]
    if any(not name for group in groups for name in group) or groups[0] & groups[1]:
        raise ValueError("Use distinct, nonempty participant IDs across splits")
    train_p, train_ends, train_mask, train_y = prepare(engine, train)
    seq, maps, stats = streams(train)
    ids = t.arange(len(train))
    gaze = fit_gaze(ids, seq, maps, train_ends, train_mask, train_y)
    with t.no_grad():
        train_g = gaze(seq, maps, train_ends)
    heads = {
        k: fit_fuse(k, ids, train_p, train_g, stats, train_mask, train_y)
        for k in ("calibrated", "constant", "dynamic")
    }
    with t.no_grad():
        p, ends, mask, y = prepare(engine, test)
        seq, maps, stats = streams(test)
        g = gaze(seq, maps, ends)
        scores = {"maia": p}
        for k, head in heads.items():
            scores[k] = head(p, g, stats, mask)[0]
        metrics = {}
        for k, q in scores.items():
            q = q.masked_fill(~mask, -t.inf)
            metrics[k] = {
                "n": len(test),
                "hits": int((q.argmax(1) == y).sum()),
                "nll": float(F.cross_entropy(q, y)),
            }
    return gaze, heads, metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("train", type=Path)
    parser.add_argument("test", type=Path)
    opts = parser.parse_args()
    t.set_num_threads(2)
    rows = [
        [json.loads(line) for line in f.read_text().splitlines() if line.strip()]
        for f in (opts.train, opts.test)
    ]
    _, _, report = benchmark(open_maia(opts.checkpoint), *rows)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
