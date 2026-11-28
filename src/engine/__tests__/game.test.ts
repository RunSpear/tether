import { describe, expect, it } from 'vitest';
import {
  evaluateMoveQuality,
  getBotMove,
  getEasyMove,
  getMediumMove,
  getTuffMove,
} from '../../bot/minimax';
import {
  applyMove,
  createInitialState,
  createInitialStats,
  getLegalMoves,
  getLegalSlidesForPiece,
  getLegalSwapsForPiece,
  getOldestPiece,
  getPhase,
  getStateHash,
  isLegalSwap,
  recordEvaluation,
  resolveTiebreaker,
} from '../rules';
import type { Board, GameState } from '../types';

function makeMovementState(overrides: Partial<GameState> = {}): GameState {
  return {
    board: ['X', 'O', null, null, 'X', 'O', 'X', null, 'O'],
    currentTurn: 'X',
    movementMode: 'free',
    xPiecesToPlace: 0,
    oPiecesToPlace: 0,
    xQueue: [0, 4, 6],
    oQueue: [1, 5, 8],
    moveCount: 6,
    swapMode: false,
    xHasSwap: false,
    oHasSwap: false,
    repetitionCounts: {},
    currentStateRepetition: 0,
    lastMove: null,
    status: { state: 'playing' },
    ...overrides,
  };
}

describe('Tether Game Engine (Free Movement)', () => {
  it('enforces Round 1 center restriction for both players and unlocks center on Move 3', () => {
    const initial = createInitialState(false);
    const turn1XMoves = getLegalMoves(initial);
    expect(turn1XMoves).toHaveLength(8);
    expect(turn1XMoves.some((m) => m.type === 'place' && m.to === 4)).toBe(false);
    expect(() => applyMove(initial, { type: 'place', to: 4 })).toThrow();

    // Move 2 (Player O's first turn): center index 4 must remain locked.
    const afterX1 = applyMove(initial, { type: 'place', to: 0 });
    const turn1OMoves = getLegalMoves(afterX1);
    expect(turn1OMoves).toHaveLength(7);
    expect(turn1OMoves.some((m) => m.type === 'place' && m.to === 4)).toBe(false);
    expect(() => applyMove(afterX1, { type: 'place', to: 4 })).toThrow();
    expect(getBotMove(afterX1, 'Tuff').to).not.toBe(4);

    // Move 3 (Player X's second turn): center index 4 unlocks.
    const afterO1 = applyMove(afterX1, { type: 'place', to: 2 });
    const turn2XMoves = getLegalMoves(afterO1);
    expect(turn2XMoves).toHaveLength(7);
    expect(turn2XMoves.some((m) => m.type === 'place' && m.to === 4)).toBe(true);
    const afterX2 = applyMove(afterO1, { type: 'place', to: 4 });
    expect(afterX2.board[4]).toBe('X');
  });

  it('allows free movement from any owned piece to any empty square in Phase 2', () => {
    const state = makeMovementState({
      board: ['X', 'O', null, null, 'O', 'X', null, 'X', 'O'],
      currentTurn: 'X',
    });

    // Empty squares are 2, 3, 6. Every X piece (0, 5, 7) can move to all of them (9 legal moves).
    expect(getLegalSlidesForPiece(state, 0)).toEqual([2, 3, 6]);
    expect(getLegalSlidesForPiece(state, 5)).toEqual([2, 3, 6]);
    expect(getLegalSlidesForPiece(state, 7)).toEqual([2, 3, 6]);
    expect(getLegalMoves(state)).toHaveLength(9);

    // Non-adjacent jump from 0 -> 6 succeeds cleanly.
    const next = applyMove(state, { type: 'slide', from: 0, to: 6 });
    expect(next.board[0]).toBeNull();
    expect(next.board[6]).toBe('X');

    // Moving onto an occupied square is rejected.
    expect(() => applyMove(state, { type: 'slide', from: 0, to: 1 })).toThrow();
  });

  it('detects immediate 3-in-a-row win during Phase 1 and transitions to Phase 2 after 6 pieces', () => {
    let state = createInitialState(false);
    state = applyMove(state, { type: 'place', to: 0 }); // X
    state = applyMove(state, { type: 'place', to: 3 }); // O
    state = applyMove(state, { type: 'place', to: 1 }); // X
    state = applyMove(state, { type: 'place', to: 5 }); // O
    state = applyMove(state, { type: 'place', to: 2 }); // X completes top row

    expect(state.status).toEqual({
      state: 'won',
      winner: 'X',
      reason: 'three-in-a-row',
      winningLine: [0, 1, 2],
    });

    let phase2 = createInitialState(false);
    const placements = [0, 2, 4, 1, 7, 3]; // X: 0,4,7; O: 2,1,3 (no 3-in-a-row)
    for (const to of placements) {
      phase2 = applyMove(phase2, { type: 'place', to });
    }
    expect(getPhase(phase2)).toBe('movement');
    expect(phase2.xPiecesToPlace).toBe(0);
    expect(phase2.oPiecesToPlace).toBe(0);
    expect(phase2.status.state).toBe('playing');
  });

  it('allows swapping with any non-adjacent opponent piece while banning winning swaps for either player', () => {
    // Swap disallowed in Phase 1.
    const phase1 = createInitialState(true);
    expect(getLegalMoves(phase1).every((m) => m.type === 'place')).toBe(true);

    // Swapping X(0) <-> O(3) would complete O's [0,1,2] line -> illegal!
    const illegalOppWinState = makeMovementState({
      board: ['X', 'O', 'O', 'O', 'X', 'X', null, null, null],
      currentTurn: 'X',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });
    expect(isLegalSwap(illegalOppWinState.board, 'X', 0, 3)).toBe(false);
    expect(getLegalSwapsForPiece(illegalOppWinState, 0)).not.toContain(3);
    expect(() =>
      applyMove(illegalOppWinState, { type: 'swap', from: 0, to: 3 }),
    ).toThrow();

    // Swapping X(4) <-> O(0) would complete X's own [0,1,2] line -> ALSO illegal!
    const illegalSelfWinState = makeMovementState({
      board: ['O', 'X', 'X', null, 'X', null, 'O', null, 'O'],
      currentTurn: 'X',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });
    expect(isLegalSwap(illegalSelfWinState.board, 'X', 4, 0)).toBe(false);
    expect(getLegalSwapsForPiece(illegalSelfWinState, 4)).not.toContain(0);
    expect(() =>
      applyMove(illegalSelfWinState, { type: 'swap', from: 4, to: 0 }),
    ).toThrow();

    // Non-adjacent tactical swap (X at 0 <-> O at 8) succeeds, consumes Swap Token, and keeps playing.
    const tacticalSwapState = makeMovementState({
      board: ['X', null, 'O', null, 'X', 'O', 'X', null, 'O'],
      currentTurn: 'X',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });
    expect(isLegalSwap(tacticalSwapState.board, 'X', 0, 8)).toBe(true);
    expect(getLegalSwapsForPiece(tacticalSwapState, 0)).toContain(8);
    const afterSwap = applyMove(tacticalSwapState, { type: 'swap', from: 0, to: 8 });
    expect(afterSwap.xHasSwap).toBe(false);
    expect(afterSwap.board[0]).toBe('O');
    expect(afterSwap.board[8]).toBe('X');
    expect(afterSwap.status.state).toBe('playing');
  });

  it('builds exact canonical hashes and triggers Threefold Repetition Draw on 3rd occurrence', () => {
    const hash = getStateHash(
      ['X', null, 'O', null, 'O', null, 'X', null, null],
      'X',
      true,
      false,
    );
    expect(hash).toBe('X.O.O.X..|X|true|false');

    let state = makeMovementState({
      board: ['X', null, 'O', null, 'X', null, 'X', 'O', 'O'],
      currentTurn: 'X',
    });

    const cycle = () => {
      state = applyMove(state, { type: 'slide', from: 0, to: 1 });
      state = applyMove(state, { type: 'slide', from: 2, to: 5 });
      state = applyMove(state, { type: 'slide', from: 1, to: 0 });
      state = applyMove(state, { type: 'slide', from: 5, to: 2 });
    };

    cycle();
    expect(state.currentStateRepetition).toBe(1);
    expect(state.status.state).toBe('playing');

    cycle();
    expect(state.currentStateRepetition).toBe(2);
    expect(state.status.state).toBe('playing');

    state = applyMove(state, { type: 'slide', from: 0, to: 1 });
    expect(state.currentStateRepetition).toBe(3);
    expect(state.status).toEqual({ state: 'draw-repetition' });
  });
});

describe('Bot AI & Tactical Score Evaluator', () => {
  it('Easy and Medium bots return valid legal moves and Medium takes immediate wins', () => {
    const initial = createInitialState(false);
    const easyMove = getEasyMove(initial);
    expect(easyMove.type).toBe('place');
    expect(easyMove.to).not.toBe(4);

    const winInOne = makeMovementState({
      board: ['X', 'X', null, 'O', 'O', 'X', null, 'O', null],
      currentTurn: 'X',
    });
    // X can move 5 -> 2 to complete [0,1,2].
    const medMove = getMediumMove(winInOne);
    expect(medMove).toEqual({ type: 'slide', from: 5, to: 2 });

    const safeChoiceState = makeMovementState({
      board: ['X', null, 'O', null, 'X', 'O', null, 'O', 'X'],
      currentTurn: 'X',
    });
    for (let i = 0; i < 15; i++) {
      const m = getMediumMove(safeChoiceState);
      expect(getLegalMoves(safeChoiceState).some((lm) => JSON.stringify(lm) === JSON.stringify(m))).toBe(true);
    }
  });

  it('Tuff avoids repetition when winning and forces 3x repetition when losing', () => {
    // 1. Winning position where 5 -> 8 triggers 3x draw while 5 -> 2 wins immediately.
    const winningBoard: Board = ['X', 'X', null, 'O', 'O', 'X', null, 'O', null];
    const afterDrawMoveBoard: Board = ['X', 'X', null, 'O', 'O', null, null, 'O', 'X'];
    const drawHash = getStateHash(afterDrawMoveBoard, 'O', false, false);

    const winOverDrawState = makeMovementState({
      board: winningBoard,
      currentTurn: 'X',
      repetitionCounts: { [drawHash]: 2 },
    });

    const tuffWin = getTuffMove(winOverDrawState);
    expect(tuffWin).toEqual({ type: 'slide', from: 5, to: 2 });

    // 2. Losing position under Free Movement: O (4, 6, 8) threatens 0, 2, and 7 simultaneously,
    //    so every non-draw X move loses in 1 ply. Sliding 1 -> 0 forces 3x repetition draw!
    const losingBoard: Board = [null, 'X', null, 'X', 'O', 'X', 'O', null, 'O'];
    const forcedDrawBoard: Board = ['X', null, null, 'X', 'O', 'X', 'O', null, 'O'];
    const forcedDrawHash = getStateHash(forcedDrawBoard, 'O', false, false);

    const losingState = makeMovementState({
      board: losingBoard,
      currentTurn: 'X',
      repetitionCounts: { [forcedDrawHash]: 2 },
    });

    const tuffDrawSave = getTuffMove(losingState);
    expect(tuffDrawSave).toEqual({ type: 'slide', from: 1, to: 0 });
  });

  it('Tuff executes rapidly (< 250ms) even in Swap Mode with Free Movement', () => {
    const swapState = makeMovementState({
      board: ['X', 'O', null, 'O', 'X', null, null, 'X', 'O'],
      currentTurn: 'O',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });

    const start = performance.now();
    const move = getBotMove(swapState, 'Tuff');
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(250);
    const legal = getLegalMoves(swapState);
    expect(legal.some((m) => JSON.stringify(m) === JSON.stringify(move))).toBe(true);
  });

  it('grades moves into Tuff/Solid/Sloppy/Blunder and resolves tiebreakers accurately', () => {
    const state = makeMovementState({
      board: ['X', 'X', null, null, 'O', 'X', 'O', null, 'O'],
      currentTurn: 'X',
    });

    const optimalEval = evaluateMoveQuality(state, { type: 'slide', from: 5, to: 2 });
    expect(optimalEval.grade).toBe('Tuff');
    expect(optimalEval.points).toBe(3);

    // X moves 0 -> 3, handing O an immediate 1-move win ([0,4,8], [2,4,6], or [6,7,8]).
    const blunderEval = evaluateMoveQuality(state, { type: 'slide', from: 0, to: 3 });
    expect(blunderEval.grade).toBe('Blunder');
    expect(blunderEval.points).toBe(0);

    let stats = createInitialStats();
    stats = recordEvaluation(stats, optimalEval);
    stats = recordEvaluation(stats, { ...blunderEval, player: 'O' });
    expect(resolveTiebreaker(stats)).toEqual({ winner: 'X', reason: 'tiebreaker' });

    const equalStats = createInitialStats();
    expect(resolveTiebreaker(equalStats)).toEqual({ winner: null, reason: 'true-draw' });
  });
});

describe('FIFO Mode & Transposition Table', () => {
  it('tracks placement queues, enforces oldest-piece movement, and rotates queue on move', () => {
    let state = createInitialState(false, 'fifo');
    // Round 1 center lock still applies in FIFO mode.
    expect(() => applyMove(state, { type: 'place', to: 4 })).toThrow();

    // Place 6 pieces without winning: X: [0, 4, 7], O: [2, 1, 3].
    const placements = [0, 2, 4, 1, 7, 3];
    for (const to of placements) {
      state = applyMove(state, { type: 'place', to });
    }

    expect(getPhase(state)).toBe('movement');
    expect(state.xQueue).toEqual([0, 4, 7]);
    expect(state.oQueue).toEqual([2, 1, 3]);
    expect(getOldestPiece(state, 'X')).toBe(0);
    expect(getOldestPiece(state, 'O')).toBe(2);

    // Only oldest X piece (0) has legal moves (to empty cells 5, 6, 8).
    expect(getLegalSlidesForPiece(state, 0)).toEqual([5, 6, 8]);
    expect(getLegalSlidesForPiece(state, 4)).toEqual([]);
    expect(getLegalSlidesForPiece(state, 7)).toEqual([]);
    expect(getLegalMoves(state)).toEqual([
      { type: 'slide', from: 0, to: 5 },
      { type: 'slide', from: 0, to: 6 },
      { type: 'slide', from: 0, to: 8 },
    ]);

    // Attempting to move non-oldest piece throws.
    expect(() => applyMove(state, { type: 'slide', from: 4, to: 5 })).toThrow();

    // Moving oldest piece 0 -> 5 rotates X's queue to [4, 7, 5].
    state = applyMove(state, { type: 'slide', from: 0, to: 5 });
    expect(state.xQueue).toEqual([4, 7, 5]);
    expect(getOldestPiece(state, 'X')).toBe(4);
    expect(state.board[0]).toBeNull();
    expect(state.board[5]).toBe('X');
  });

  it('preserves queue age/order on Swap in FIFO mode while banning winning swaps', () => {
    const fifoSwapState = makeMovementState({
      movementMode: 'fifo',
      board: ['X', null, 'O', null, 'X', 'O', 'X', null, 'O'],
      xQueue: [0, 4, 6],
      oQueue: [2, 5, 8],
      currentTurn: 'X',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });

    // X swaps middle piece 4 with O's oldest piece 2: ages/positions in queues stay intact.
    const next = applyMove(fifoSwapState, { type: 'swap', from: 4, to: 2 });
    expect(next.xQueue).toEqual([0, 2, 6]);
    expect(next.oQueue).toEqual([4, 5, 8]);
    expect(next.xHasSwap).toBe(false);
    expect(next.board[2]).toBe('X');
    expect(next.board[4]).toBe('O');
  });

  it('includes queue order in FIFO canonical state hash', () => {
    const board: Board = ['X', 'O', null, null, 'X', 'O', 'X', null, 'O'];
    const hashA = getStateHash(board, 'X', false, false, 'fifo', [0, 4, 6], [1, 5, 8]);
    const hashB = getStateHash(board, 'X', false, false, 'fifo', [4, 6, 0], [1, 5, 8]);
    expect(hashA).not.toBe(hashB);
    expect(hashA).toBe('XO..XOX.O|X|false|false|046|158');
  });

  it('Tuff bot with Transposition Table searches FIFO depth 12 under 150ms and finds forced wins', () => {
    // X queue [0, 4, 7], O queue [2, 1, 3]; X's oldest piece 0 can move to 6? No, 4 and 7 aren't line with 6.
    // Give X a 1-move FIFO win: X queue [0, 1, 4], X moves oldest 0 -> 2 to complete [2,4,6]? No, X has 1,4 -> needs 7!
    const winState = makeMovementState({
      movementMode: 'fifo',
      board: ['X', 'X', 'O', 'O', 'X', null, null, null, 'O'],
      xQueue: [0, 1, 4],
      oQueue: [2, 3, 8],
      currentTurn: 'X',
    });
    expect(getTuffMove(winState)).toEqual({ type: 'slide', from: 0, to: 7 });

    // Benchmark depth-12 search in non-immediate FIFO movement position.
    const benchState = makeMovementState({
      movementMode: 'fifo',
      board: ['X', 'O', 'O', 'O', 'X', null, null, 'X', null],
      xQueue: [0, 4, 7],
      oQueue: [2, 1, 3],
      currentTurn: 'X',
    });

    const start = performance.now();
    const move = getBotMove(benchState, 'Tuff');
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(150);
    expect(move.type).toBe('slide');
    if (move.type === 'slide') {
      expect(move.from).toBe(0);
    }

    // Easy and Medium return valid oldest-piece moves in FIFO mode.
    const easyMove = getEasyMove(benchState);
    const medMove = getMediumMove(benchState);
    expect(easyMove.type === 'slide' && easyMove.from === 0).toBe(true);
    expect(medMove.type === 'slide' && medMove.from === 0).toBe(true);
  });
});
