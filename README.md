# Tether

A 3x3 sliding strategy game exploring infinite Tic-Tac-Toe with a 3-piece inventory, a client-side Minimax engine, and an accuracy-based tiebreaker system.

**Live Demo:** https://tether-runspear.vercel.app/

> **Note:** This project is fully vibecoded. It was built for fun as an experiment to playtest and refine the mechanics of infinite 3-piece Tic-Tac-Toe, rather than as a hand-crafted production engine.

---

## How It Works

Tether splits a standard 3x3 grid into two distinct phases so the board never fills up into a dead end:

1. **Phase 1 — Placement:** Each player starts with 3 pieces in their tray and alternates placing them on empty squares. To prevent a first-turn advantage, the center square is locked for both players during Round 1 (the first two moves of the match).
2. **Phase 2 — Movement:** Once all 6 pieces are on the board, players alternate selecting any of their 3 placed pieces and moving it to any empty square.
3. **Optional Swap Mode:** When enabled, each player receives a single-use Swap Token usable only in Phase 2. On their turn, a player can trade positions between one of their pieces and any opponent piece. Swaps that directly create 3-in-a-row for either player are illegal.
4. **Win Condition:** Align 3 pieces horizontally, vertically, or diagonally.
5. **Threefold Repetition & Tactical Tiebreaker:** Every board state (layout, active turn, and remaining Swap Tokens) is hashed. If the exact same state occurs 3 times in a match, the game ends in a draw and is resolved by the Tactical Score tiebreaker.

---

## Bot Engine & Tactical Scoring

All bot logic runs locally in the browser with zero external APIs.

- **Easy:** Plays mostly random legal moves with a low probability of blocking immediate 1-move threats.
- **Medium:** Depth-limited Minimax (depth 2) with controlled randomness on non-critical moves.
- **Tuff:** Alpha-Beta pruned Minimax with depth-adjusted scoring (preferring faster wins and slower losses) and cycle detection to avoid unwanted draws or force threefold repetition from losing positions.
- **Tactical Score Tiebreaker:** Every human move is evaluated silently against the Tuff Minimax engine and graded (`Tuff Move`, `Solid`, `Sloppy`, or `Blunder`). If a match hits a threefold repetition draw, the player with the higher cumulative Tactical Score wins.

---

## Project Structure

```text
src/
├── engine/
│   ├── types.ts          # Core state, move, and scoring type definitions
│   └── rules.ts          # Pure functions for legal moves, win checks, swaps, and state hashing
├── bot/
│   └── minimax.ts        # Easy, Medium, and Tuff algorithms + move quality evaluator
├── components/
│   ├── Board.tsx         # 3x3 grid, piece rendering, and valid-move indicators
│   ├── PieceTray.tsx     # 3-slot inventory trays and Swap Token toggle
│   ├── Header.tsx        # Mode/difficulty controls, theme toggle, rules, and repo link
│   ├── MatchModal.tsx    # End-game summary and Tactical Score breakdown
│   └── RulesModal.tsx    # Concise in-game rules reference
├── App.tsx               # Game loop, state orchestration, and bot turn scheduling
└── index.css             # WCAG-compliant Light and Matte Dark design tokens
```

---

## Tech Stack

- **Frontend:** React, TypeScript, Tailwind CSS
- **Build Tool:** Vite
- **Deployment:** Vercel

---

## Running Locally

```bash
git clone https://github.com/RunSpear/tether.git
cd tether
npm install
npm run dev
```

To generate a production build:

```bash
npm run build
```

---

## License

This project is licensed under the [GNU AGPLv3](LICENSE).