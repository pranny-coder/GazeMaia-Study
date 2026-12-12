# GazeMaia Study

[Open the chess pilot](https://pranny-coder.github.io/GazeMaia-Study/)

This is a personal pilot for collecting webcam gaze estimates alongside decisions in an unrated chess game against a small local computer opponent. There is no account, automatic submission, Maia model or live move advice. Practice works without a camera.

## Record your first game

1. Use desktop Chrome, a fixed camera, even lighting and a maximized window. Use a non-identifying player code such as P001 and reuse it across games. Rating is optional.
2. Review the privacy notice. If you agree, check the box, choose **Set up camera**, and allow camera access. Keep your face centered. Only one person should be visible.
3. Choose **Begin calibration**. Follow 16 dots with your eyes, keeping your head still. Another five dots check the fit. A failed check can be repeated. If tracking stalls, check lighting and eye visibility.
4. Choose **Start game**. Click your piece and then its destination. Keep the tab visible, window fixed and posture steady. There is no clock. Stop and discard at any time. Switching tabs or moving the board interrupts a study game.
5. Finish the game or resign. Review the sample counts and heatmap. Choose **Download session JSON** before refreshing or playing again. PGN contains just the game. A game with no completed human moves has no session download.

## Privacy

This pilot asks adults for permission to process the webcam locally. The camera stays on through calibration and play, including computer turns. No audio is requested. The app uses images and face landmarks in memory. It does not record video or export landmarks. No session goes to a server. GitHub Pages serves the site. After opt-in, the browser requests MediaPipe Tasks Vision 0.10.22-rc.20250304 from jsDelivr and Face Landmarker float16 v1 from Google Storage. Those providers can receive normal request metadata including IP address.

The file contains a random session ID, optional player code and self-reported rapid rating, board geometry, calibration errors, game and timed gaze estimates. Treat the file as private. Delete unwanted downloads locally. Do not post files to GitHub. Permission to run the tracker is separate from permission to share data or train models. Before recruiting others, provide a study contact, purpose, retention and withdrawal terms, agree on private transfer, and complete applicable research review.

## Check a session locally

With Node.js 22 or newer, run these commands from a checkout.

```sh
node --test study.test.mjs
node audit.mjs ~/Downloads/gazemaia-*.json
```

The audit checks calibration, timing, board coordinates and legal move replay. It counts turns with on-board estimates at 100, 250 and 500 ms cutoffs. Five samples spanning 200 ms is a coverage diagnostic only. A sample is neither a verified fixation nor proof of move intent. Exclude interrupted games from training. A personal pilot can establish feasibility. Evaluating generalization requires independent players and held-out games.

To serve the site locally, run `python3 -m http.server 8733 --bind 127.0.0.1` and open http://127.0.0.1:8733/. Camera mode needs network access to the tracker assets.

## Measurement notes

- The fit uses iris positions relative to eye corners plus head-position features and regularized linear regression. Each dot uses ten detected frames after 650 ms settling. Five held-out targets must have median error at most 1.5 squares and maximum at most 3. This is a provisional filter. Drift and head motion can still cause large errors.
- In gazemaia-pilot-v1, moves contains both sides in UCI and SAN. Each human turn in turns contains the pre-move FEN, one-based ply, target_uci, start, firstAction, commit, processed frame count and samples. Times use the same monotonic browser clock in milliseconds. Frame processing time is an approximation of acquisition time.
- Sample x and y are continuous normalized board coordinates from the visible upper left. Off-board estimates retain their coordinates and have a null square. Square labels account for playing Black. Missing detections produce no samples.
- The raw file includes gaze up to move completion for auditing. For prediction use only samples after turn start whose inference finished at least 250 ms before the first board pointer press, including misclicks. See usable in core.mjs. Never train on raw full turns, the current move, the future game or selection timing as input. The heatmap counts qualifying samples, without correcting for frame rate.
- The local opponent has no assigned rating. Keep this source distinct from rated games. No weights or player records belong in this repository.

Chess rules use [chess.js 1.4.0](https://github.com/jhlywa/chess.js) under the [BSD license](CHESS-LICENSE.txt). The browser loads [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js) on demand.
