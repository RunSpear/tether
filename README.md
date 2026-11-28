# Tether

A 3x3 tactical strategy game exploring infinite Tic-Tac-Toe with a 3-piece inventory, **Free** and **FIFO** movement modes, a client-side Minimax + Transposition Table engine, and an accuracy-based tiebreaker system.

**Live Demo:** https://tether-runspear.vercel.app/

> **Note:** This project is fully vibecoded. It was built for fun as an experiment to playtest and refine the mechanics of infinite 3-piece Tic-Tac-Toe, rather than as a hand-crafted production engine.

---

## How It Works

Tether splits a standard 3x3 grid into two distinct phases so the board never fills up into a dead end:

1. **Phase 1 — Placement:** Each player starts with 3 pieces in their tray and alternates placing them on empty squares. To prevent a first-turn advantage, the center square is locked for both players during Round 1 (the first two plies of the match).
2. **Phase 2 — Movement (`Free` or `FIFO`):** Once all 6 pieces are placed, movement follows the selected mode:
   - **Free Mode (Default):** Select any of your 3 placed pieces and move it to any empty square.
   - **FIFO Mode:** Each player's 3 pieces are tracked in an ordered queue from oldest to newest. On your turn, you may only move your **oldest piece** (visually marked and auto-selected) to any empty square, which then rotates to the back of your queue as your newest piece.
3. **Optional Swap Mode:** Works independently with both `Free` and `FIFO` modes. Each player receives a single-use Swap Token usable only in Phase 2 to trade one of their pieces with any opponent piece (preserving piece age/order in FIFO queues). Swaps that directly create 3-in-a-row for either player are illegal.
4. **Play as X or O:** In `vs Bot` mode, toggle between playing as **X** (first) or **O** (letting the bot open).
5. **Win Condition:** Align 3 pieces horizontally, vertically, or diagonally.
6. **Threefold Repetition & Tactical Tiebreaker:** Every board state (layout, active turn, remaining Swap Tokens, and piece queue order in `FIFO` mode) is hashed. If the exact same state occurs 3 times in a match, the game ends in a draw and is resolved by the Tactical Score tiebreaker.

---

## Bot Engine & Tactical Scoring

All bot logic runs locally in the browser with zero external APIs.

- **Easy:** Plays random legal moves 90% of the time with a 10% chance of blocking immediate 1-move threats.
- **Medium:** Depth-limited Minimax (depth 2, cycle-forcing disabled) with a 35% chance of picking safe 2nd or 3rd best moves.
- **Tuff:** Alpha-Beta pruned Minimax backed by a per-search **Transposition Table** (`EXACT` / `LOWER` / `UPPER` bounds), depth-adjusted scoring (preferring faster wins and slower losses), and cycle detection to avoid unwanted draws or force threefold repetition from losing positions. Searches at depth 5 in `Free` mode and scales up to depth **12** in `FIFO` Phase 2.
- **Tactical Score Tiebreaker:** Every human move is evaluated silently against the Tuff Minimax engine and graded (`Tuff +3`, `Solid +2`, `Sloppy +1`, or `Blunder 0`). If a match hits a threefold repetition draw, the player with the higher cumulative Tactical Score wins.

---

## Project Structure

```text
src/
├── engine/
│   ├── types.ts              # Core state, movement mode, queue, and scoring types
│   ├── rules.ts              # Pure functions for legal moves, FIFO queues, swaps, and hashing
│   └── __tests__/
│       └── game.test.ts      # Vitest suite covering Free/FIFO rules, swaps, and bot search
├── bot/
│   └── minimax.ts            # Easy, Medium, and Tuff (Alpha-Beta + TT) + move quality evaluator
├── components/
│   ├── Board.tsx             # 3x3 grid, piece rendering, FIFO oldest markers, and move cues
│   ├── PieceTray.tsx         # 3-slot inventory trays and Swap Token toggle
│   ├── Header.tsx            # Mode/difficulty/X-O/Free-FIFO controls, theme toggle, rules, repo link
│   ├── MatchModal.tsx        # End-game summary and Tactical Score breakdown
│   └── RulesModal.tsx        # Concise in-game rules reference
├── App.tsx                   # Game loop, state orchestration, and bot turn scheduling
└── index.css                 # WCAG-compliant Light and Matte Dark design tokens
```

---

## Tech Stack

- **Frontend:** React, TypeScript, Tailwind CSS v4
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
