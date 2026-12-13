# GazeMaia

**Can the squares a player looks at help predict their next move?**

Two players of the same rating can reach the same position and consider different moves. One might keep looking between a knight and an outpost while the other scans the kingside. GazeMaia tests whether those differences help [Maia-3](https://github.com/CSSLab/maia3) predict the move each player actually plays.

[`gazemaia.py`](gazemaia.py) is an independent, offline research prototype. It runs on CPU using recorded gaze from completed sessions. The repository contains the benchmark code. You supply the checkpoint and data.

## How it works

1. **Score legal moves.** Frozen Maia-3 79M scores each move using the position, player ratings and available move history.
2. **Encode gaze.** A small transformer processes up to 48 square visits, including their timing and duration. The model also builds maps of how often and how recently the player looked at each square.
3. **Combine the scores.** For each move, the gaze model examines its origin and destination. The benchmark learns how much weight to give that evidence alongside Maia.

```text
score(move) = w1 × Maia logit(move) + w2 × gaze score(move)
```

The model applies softmax over legal moves. The weights scale scores and need not sum to one. The benchmark compares four variants on the same held-out decisions.

| Variant | What it tests |
| --- | --- |
| `maia` | Original Maia predictions, with no gaze input |
| `calibrated` | Whether learning a single scale for Maia improves its probabilities |
| `constant` | Whether one learned gaze weight helps across all positions |
| `dynamic` | Whether the gaze weight should vary with gaze concentration, sample count and Maia's uncertainty |

## Run the benchmark

Use Python 3.11 or newer and Git. These commands set up a virtual environment on macOS or Linux and download the [79M checkpoint](https://huggingface.co/UofTCSSLab/Maia3-79M).

```bash
git clone https://github.com/pranny-coder/GazeMaia-Study.git
cd GazeMaia-Study
python3 -m venv .venv
source .venv/bin/activate
python -m pip install 'git+https://github.com/CSSLab/maia3.git@1e13597c42d4858b7cfd7cfdae01e297263364b2'
maia3-cache --model maia3-79m
```

### Prepare the data

Create two nonempty JSON Lines files with one decision per line. Assign each participant to exactly one split. For an 80/20 split, hold out about 20% of players and keep all their moves together. The script checks for overlapping participant IDs.

The following two synthetic rows are enough to check that the code runs. They cannot measure predictive performance.

**`train.jsonl`**

```json
{"participant":"p01","fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","sequence":[[0,"e2"],[20,"e2"],[40,"e4"],[60,"e4"]],"target_uci":"e2e4"}
```

**`test.jsonl`**

```json
{"participant":"p02","fen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1","prior_uci":["e2e4"],"sequence":[[0,"c7"],[20,"c7"],[60,"c5"]],"target_uci":"c7c5"}
```

- `participant` is a nonempty pseudonymous player ID. `fen` describes the position immediately before the legal move in `target_uci`.
- `sequence` contains ordered `[milliseconds, square]` pairs in 20 ms bins. Use standard board coordinates even for Black. Missing bins are allowed. Each benchmark row needs at least one sample.
- Optional `prior_uci` lists moves from the starting position and must reproduce the FEN. Optional `own_rating` and `opponent_rating` each default to 1500.

**Prevent leakage.** Before preparing the files, choose a time margin and cut off gaze that far before the first click, tap or drag on the board. The script cannot check this cutoff from the supplied fields. Gaze during the move could reveal the answer.

### Train and evaluate

Replace the checkpoint path below with the local file path printed by `maia3-cache`.

```bash
python gazemaia.py --checkpoint /path/to/maia3-79m.pt train.jsonl test.jsonl
```

The command trains the gaze model and fits the score weights on the training split. It prints JSON metrics and does not save model weights. For each variant, `n` counts test decisions, `hits` counts correct first choices, and `nll` is the mean negative log-likelihood of the move played.

Higher **top-1 accuracy** (`hits / n`) and lower **NLL** are better. Compare gaze variants with calibrated Maia to see whether gaze adds information beyond rescaling Maia's scores. A gain on new players remains an open research question.

## Future work

These are proposed experiments.

- **Validate the gaze signal.** Collect at least 1,000 synchronized decisions from consenting players across ratings and time controls. Compare true gaze with shuffled traces and earlier cutoffs. Report uncertainty by resampling players.
- **Fine-tune Maia.** Compare frozen and partially unfrozen Maia on identical splits. Include a fine-tuned Maia baseline without gaze to isolate the contribution of eye tracking.
- **Test heart rate.** Measure whether changes from each player's baseline add predictive value beyond gaze and time remaining. Use only readings available before the decision cutoff.
- **Study mouse slips.** Ask players to label intended and executed moves in practice sessions. Test whether gaze and pointer motion can flag accidental drops. Measure missed slips and false alarms before testing an optional confirmation prompt.
- **Test human-like play.** Compare sampled moves with human choices across skill levels and under time pressure. Evaluate how well the model reproduces the variety of moves people play in the same position.

## Reference

GazeMaia builds on [CSSLab's Maia-3](https://github.com/CSSLab/maia3) and the architecture described by Monroe et al. in [Chessformer: A Unified Architecture for Chess Modeling](https://openreview.net/forum?id=2ltBRzEHyd).
