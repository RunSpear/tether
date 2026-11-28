# Tether

A tactical sliding strategy game exploring infinite Tic-Tac-Toe on **3×3** and **4×4** grids with **Free** and **FIFO** movement modes, a client-side Minimax + 16-bit Bitboard Web Worker engine, and an accuracy-based tiebreaker system.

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
5. **Play as X or O:** In `vs Bot` mode, toggle between playing as **X** (first) or **O** (letting the bot open).
6. **Threefold Repetition & Tactical Tiebreaker:** Every board state (board layout, active turn, remaining Swap Tokens, and piece queue order in `FIFO` mode) is hashed. If the exact same state occurs 3 times in a match, the game ends in a draw and is resolved by the Tactical Score tiebreaker.

---

## Bot Engine & Tactical Scoring

All bot searches and move evaluations run locally inside a dedicated **Web Worker** (`src/bot/botWorker.ts`) with zero external APIs, keeping the main UI thread responsive at all times.

- **Easy:** Plays random legal moves 90% of the time with a 10% chance of blocking immediate 1-move threats.
- **Medium:** Depth-limited Minimax (depth 2, cycle-forcing disabled) with a 35% chance of picking safe 2nd or 3rd best moves.
- **Tuff:** Alpha-Beta pruned Minimax backed by Transposition Tables, depth-adjusted scoring (preferring faster wins and slower losses), threat-first move ordering, and cycle detection:
  - **3×3:** Depth 5 in `Free` mode; scales up to depth **12** in `FIFO` Phase 2.
  - **4×4 FIFO:** Iterative Deepening with a **300ms** time budget up to depth **10**, paired with a FIFO-aware heuristic scoring unblocked 3-, 2-, and 1-in-a-row lines plus inner center control.
  - **4×4 Free:** Powered by a dedicated allocation-free **16-bit Bitboard Engine** (`src/bot/bitboard4x4.ts`) using two 16-bit masks (`xMask`, `oMask`), precomputed `WIN_MASKS`, numeric integer Transposition Table keys, 2-slot Killer Move heuristics, PV/threat/center ordering, and Iterative Deepening up to depth **10** within an **800ms** budget.
- **Tactical Score Tiebreaker:** Every human move is evaluated silently in the Web Worker against the Minimax engine and graded (`Tuff +3`, `Solid +2`, `Sloppy +1`, or `Blunder 0`). On `4×4`, move grading uses fast bounded depths (depth 4 in `FIFO`, depth 2 in `Free`). If a match hits a threefold repetition draw, the player with the higher cumulative Tactical Score wins.

---

## Project Structure

```text
src/
├── engine/
│   ├── types.ts              # Core state, grid size, movement mode, queue, and scoring types
│   ├── rules.ts              # Dynamic 3x3/4x4 rules, FIFO queues, swaps, and state hashing
│   └── __tests__/
│       └── game.test.ts      # Vitest suite covering 3x3/4x4, Free/FIFO, bitboard, and bot search
├── bot/
│   ├── bitboard4x4.ts        # Allocation-free 16-bit bitboard engine for 4x4 Free (Tuff)
│   ├── botWorker.ts          # Module Web Worker for off-thread bot search and move grading
│   └── minimax.ts            # Easy, Medium, Tuff (Alpha-Beta + TT + 4x4 FIFO ID) & move grader
├── components/
│   ├── Board.tsx             # Responsive 3x3/4x4 grid, FIFO oldest markers, and move cues
│   ├── PieceTray.tsx         # 3- or 5-slot inventory trays and Swap Token toggle
│   ├── Header.tsx            # Board size, mode/difficulty/X-O, Free/FIFO, Swap, and theme controls
│   ├── MatchModal.tsx        # End-game summary and Tactical Score breakdown
│   └── RulesModal.tsx        # Concise in-game rules reference
├── App.tsx                   # Game loop, worker orchestration, and state management
└── index.css                 # WCAG-compliant Light and Matte Dark design tokens
```

---

## Tech Stack

- **Frontend:** React, TypeScript, Tailwind CSS v4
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
