# Tether

A tactical sliding strategy game exploring infinite Tic-Tac-Toe across **vs Bot**, **vs Human**, and **Bot vs Bot** modes on **3×3** and **4×4** grids with **Free** and **FIFO** movement, a Minimax + 16-bit Bitboard Web Worker engine, procedural Web Audio synthesis, GPU-composited micro-animations, and an exact **Accuracy %** tiebreaker.

**Live Demo:** https://tether-runspear.vercel.app/

> **Note:** This project is fully vibecoded. It was built for fun as an experiment to playtest and refine the mechanics of infinite Tic-Tac-Toe, rather than as a hand-crafted production engine.

---

## How It Works

Tether splits each match into two distinct phases so the board never fills up into a dead end:

1. **Board Sizes (`3×3` or `4×4`):**
   - **3×3 (Default):** 3 pieces per player, 3-in-a-row to win. The center square is locked for both players during Round 1 (the first two plies).
   - **4×4:** 5 pieces per player, 4-in-a-row to win (4 rows, 4 columns, 2 main diagonals). All 16 squares are unlocked from Move 1.
2. **Phase 1 — Placement:** Each player starts with their pieces in their tray (3 on `3×3`, 5 on `4×4`) and alternates placing them on empty squares until all pieces are on the board (6 total on `3×3`, 10 total on `4×4`).
3. **Phase 2 — Movement (`Free` or `FIFO`):** Once all pieces are placed, movement follows the selected mode:
   - **Free Mode (Default):** Select any of your placed pieces and move it to any empty square.
   - **FIFO Mode:** Each player's pieces are tracked in an ordered queue from oldest to newest. On your turn, you may only move your **oldest piece** (visually marked and auto-selected) to any empty square, which then rotates to the back of your queue as your newest piece.
4. **Optional Swap Mode:** Works independently with both `Free` and `FIFO` across both `3×3` and `4×4`. Each player receives a single-use Swap Token usable only in Phase 2 to trade one of their pieces with any opponent piece (preserving piece age/order in FIFO queues). Swaps that directly complete a winning line for either player are illegal.
5. **Player Modes (`vs Bot`, `vs Human`, `Bot vs Bot`):**
   - **vs Bot:** Play against Easy, Medium, or Tuff AI and toggle between **X** (first) or **O** (bot opens).
   - **vs Human:** Local pass-and-play on a single device.
   - **Bot vs Bot:** Watch two AI engines play across any grid size and ruleset with a compact playback bar (**Play / Pause**, **Slow / Normal / Fast** speeds at `900ms` / `450ms` / `100ms`, and a live move counter).
6. **Threefold Repetition & Accuracy Tiebreaker:** Every board state (board layout, active turn, remaining Swap Tokens, and piece queue order in `FIFO` mode) is hashed. If the exact same state occurs 3 times in a match, the game ends in a repetition draw and is resolved by comparing each player's exact **Accuracy %** (`points / maxPoints`), declaring a True Draw only when both players match within `0.01%`.

---

## Bot Engine & Tactical Scoring

All bot searches and move evaluations run locally inside a dedicated **Web Worker** (`src/bot/botWorker.ts`) with zero external APIs, keeping the main UI thread responsive at all times and streaming per-depth telemetry (`depth`, `nodes`, X-normalized `score`, and `mateIn`) once per completed iterative-deepening iteration with zero per-node overhead.

- **Easy:** Plays random legal moves 90% of the time with a 10% chance of blocking immediate 1-move threats.
- **Medium:** Depth-limited Minimax (depth 2, cycle-forcing disabled) with a 35% chance of picking safe 2nd or 3rd best moves.
- **Tuff:** Alpha-Beta pruned Minimax backed by Transposition Tables, depth-adjusted scoring (preferring faster wins and slower losses), threat-first move ordering, and cycle detection:
  - **3×3:** Depth 5 in `Free` mode; scales up to depth **12** in `FIFO` Phase 2.
  - **4×4 FIFO:** Iterative Deepening with a **300ms** time budget up to depth **10**, paired with a FIFO-aware heuristic scoring unblocked 3-, 2-, and 1-in-a-row lines plus inner center control.
  - **4×4 Free:** Powered by a dedicated allocation-free **16-bit Bitboard Engine** (`src/bot/bitboard4x4.ts`) using two 16-bit masks (`xMask`, `oMask`), precomputed `WIN_MASKS`, numeric integer Transposition Table keys, 2-slot Killer Move heuristics, PV/threat/center ordering, and Iterative Deepening up to depth **10** within an **800ms** budget.
- **Bot vs Bot Variety & Tie-Breaking:** When simulating AI vs AI matches (`randomizeTies`), the bot explores different games via top-3 opening jitter on plies 0–1 and `±2` midgame tie-breaking without ever randomizing away from forced wins or forced blocks.
- **Accuracy % Scoring & Tiebreaker:** Every move is evaluated silently in the Web Worker against the Minimax engine and graded (`Tuff +3`, `Solid +2`, `Sloppy +1`, or `Blunder 0`). On `4×4`, move grading uses fast bounded depths (depth 4 in `FIFO`, depth 2 in `Free`). On a threefold repetition draw, the player with the higher exact **Accuracy %** (`points / maxPoints`) wins the tiebreaker—preventing odd-turn raw-point bias for Player X—with a True Draw declared only within `0.01%`.

---

## Audio & Visual Feedback

- **Procedural Web Audio Engine (`src/audio/soundEngine.ts`):** Zero external audio files. Lazily unlocks `AudioContext` on the first user gesture and synthesizes a cycling low-pass filtered pentatonic/major-7th ambient pad (`~0.08` gain with smooth crossfades) alongside crisp tactile SFX for placements/moves, swaps, wins, and draws. SFX scale down cleanly in `Bot vs Bot` mode (skipping per-move clicks on `Fast` speed), and a header Mute/Unmute button persists preferences to `localStorage`.
- **Last-Move Ghost Imprint & GPU Micro-Animations:** Every vacated `from` cell shows a subtle dashed color-matched ghost silhouette until the next move replaces it, paired with a soft rim accent on the destination square. Placements pop (`140ms`), moves glide smoothly across the grid (`180ms`), swaps glide both pieces simultaneously, winning lines pulse softly, and `Fast` simulations tighten animations to `60ms`—all using GPU-composited `transform`/`opacity` keyframes with `prefers-reduced-motion` support and zero input delay.
- **Live Engine Telemetry & 4px Eval Bar:** Bot trays display a single-line monospace readout (`Depth 8 · 184k nodes · +1.4`, or `Forced win in N` / `Mate in N`) updated per completed depth without layout shift, paired with a `4px`-thin horizontal Eval Bar along the top edge of the board (`50 + 50 * tanh(score / 180)`, clamped to `98%` / `2%` on forced wins, hidden in `vs Human` mode).

---

## Project Structure

```text
src/
├── audio/
│   └── soundEngine.ts        # Zero-asset Web Audio synth (ambient pad, tactile SFX, mute persistence)
├── engine/
│   ├── types.ts              # Core state, grid size, movement mode, last-move, and scoring types
│   ├── rules.ts              # Dynamic 3x3/4x4 rules, FIFO queues, swaps, state hashing & tiebreaker
│   └── __tests__/
│       └── game.test.ts      # Vitest suite covering 3x3/4x4, Bot vs Bot jitter, audio & tiebreaker
├── bot/
│   ├── bitboard4x4.ts        # Allocation-free 16-bit bitboard engine for 4x4 Free (Tuff)
│   ├── botWorker.ts          # Module Web Worker streaming depth telemetry & move grading
│   └── minimax.ts            # Easy, Medium, Tuff (Alpha-Beta + TT + 4x4 FIFO ID) & move grader
├── components/
│   ├── Board.tsx             # Responsive 3x3/4x4 grid, 4px Eval Bar, ghost imprints & glides
│   ├── PieceTray.tsx         # 3- or 5-slot trays, Swap toggle & monospace engine telemetry
│   ├── Header.tsx            # Board size, mode/difficulty/X-O, Free/FIFO, Swap, mute & theme controls
│   ├── MatchModal.tsx        # End-game summary and Accuracy % / Tactical Score breakdown
│   └── RulesModal.tsx        # Concise in-game rules reference
├── App.tsx                   # Game loop, Bot vs Bot playback, audio wiring, and worker orchestration
└── index.css                 # WCAG-compliant theme tokens and GPU-composited animation keyframes
```

---

## Tech Stack

- **Frontend:** React, TypeScript, Tailwind CSS v4
- **Audio:** Web Audio API (procedural synthesis, zero external assets)
- **Concurrency:** Module Web Workers
- **Build & Test:** Vite, Vitest
- **Deployment:** Vercel

---

## Running Locally

```bash
git clone https://github.com/RunSpear/tether.git
cd tether
npm install
npm run dev
```

To run the test suite and generate a production build:

```bash
npm test
npm run build
```

---

## License

This project is licensed under the [GNU AGPLv3](LICENSE).
