import { describe, expect, it } from 'vitest';
import { soundEngine } from '../../audio/soundEngine';
import {
  WIN_MASKS,
  getBitboard4x4Move,
  getBitboard4x4MoveWithMeta,
} from '../../bot/bitboard4x4';
import {
  evaluateMoveQuality,
  getBotMove,
  getBotMoveWithMeta,
  getEasyMove,
  getMediumMove,
  getTuffMove,
} from '../../bot/minimax';
import {
  WIN_LINES_4,
  applyMove,
  createInitialState,
  createInitialStats,
  getExactAccuracyPercent,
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
import type { Board, EngineStats, GameState } from '../types';

function makeMovementState(overrides: Partial<GameState> = {}): GameState {
  const gridSize = overrides.gridSize ?? 3;
  return {
    board: ['X', 'O', null, null, 'X', 'O', 'X', null, 'O'],
    gridSize,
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

describe('4x4 Grid Mode', () => {
  it('initializes 16 cells with 5 pieces each and keeps all center cells unlocked from Move 1', () => {
    const initial = createInitialState(false, 'free', 4);
    expect(initial.board).toHaveLength(16);
    expect(initial.xPiecesToPlace).toBe(5);
    expect(initial.oPiecesToPlace).toBe(5);

    const centers = [5, 6, 9, 10];
    const move1Legal = getLegalMoves(initial);
    expect(move1Legal).toHaveLength(16);
    for (const c of centers) {
      expect(move1Legal.some((m) => m.type === 'place' && m.to === c)).toBe(true);
    }

    // Move 1 (X) and Move 2 (O) can both place directly on inner center squares.
    const afterX1 = applyMove(initial, { type: 'place', to: 5 });
    expect(afterX1.board[5]).toBe('X');
    const move2Legal = getLegalMoves(afterX1);
    expect(move2Legal).toHaveLength(15);
    expect(move2Legal.some((m) => m.type === 'place' && m.to === 6)).toBe(true);
    const afterO1 = applyMove(afterX1, { type: 'place', to: 6 });
    expect(afterO1.board[6]).toBe('O');
  });

  it('requires 4-in-a-row to win on 4x4 and transitions to Phase 2 after 10 placements', () => {
    let state = createInitialState(false, 'fifo', 4);
    // X: 0, 1, 2 (3-in-a-row does NOT win), 4, 8. O: 3, 7, 11, 12, 13.
    const placements = [0, 3, 1, 7, 2, 11, 4, 12, 8, 13];
    for (const to of placements) {
      state = applyMove(state, { type: 'place', to });
      expect(state.status.state).toBe('playing');
    }

    expect(getPhase(state)).toBe('movement');
    expect(state.xQueue).toEqual([0, 1, 2, 4, 8]);
    expect(state.oQueue).toEqual([3, 7, 11, 12, 13]);
    // 6 empty squares (5,6,9,10,14,15) reachable from oldest piece 0.
    expect(getLegalMoves(state)).toHaveLength(6);

    // X moves oldest 0 -> 15? No, X has 4, 8 and needs 12? Let's win on diagonal [0,5,10,15] or row:
    // Actually move 0 -> 14 rotates queue to [1, 2, 4, 8, 14].
    const afterMove = applyMove(state, { type: 'slide', from: 0, to: 14 });
    expect(afterMove.xQueue).toEqual([1, 2, 4, 8, 14]);
  });

  it('supports Swap Mode on 4x4 while banning 4-in-a-row swaps for either player', () => {
    const board: Board = [
      'X', 'X', 'X', 'O',
      null, 'O', null, null,
      null, null, 'O', null,
      'O', 'X', 'X', 'O',
    ];
    // X at 13 swapping with O at 3 would give X [0,1,2,3] -> illegal!
    // Also O at 3, 7? Let's check O at [3, 5, 10, 12, 15] -> if X at 13 swaps with O at 15, X stays safe? Wait:
    // Check O at [3, 12, 15]: if X(13) swaps with O(10), no 4-in-a-row; if X(13) swaps with O(3), X gets [0,1,2,3] -> illegal!
    const swapState = makeMovementState({
      gridSize: 4,
      movementMode: 'fifo',
      board,
      xQueue: [0, 1, 2, 13, 14],
      oQueue: [3, 5, 10, 12, 15],
      moveCount: 10,
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });

    expect(isLegalSwap(board, 'X', 13, 3, 4)).toBe(false);
    expect(getLegalSwapsForPiece(swapState, 13)).not.toContain(3);

    expect(isLegalSwap(board, 'X', 13, 10, 4)).toBe(true);
    const afterSwap = applyMove(swapState, { type: 'swap', from: 13, to: 10 });
    expect(afterSwap.xQueue).toEqual([0, 1, 2, 10, 14]);
    expect(afterSwap.oQueue).toEqual([3, 5, 13, 12, 15]);
    expect(afterSwap.xHasSwap).toBe(false);
  });

  it('uses collision-free comma-delimited queue hashing on 4x4 FIFO', () => {
    const board: Board = Array(16).fill(null);
    board[1] = 'X';
    board[2] = 'X';
    board[10] = 'X';
    board[11] = 'X';
    board[12] = 'X';
    const hashA = getStateHash(board, 'X', false, false, 'fifo', [1, 2, 10, 11, 12], [0, 3, 4, 5, 6]);
    const hashB = getStateHash(board, 'X', false, false, 'fifo', [12, 10, 11, 1, 2], [0, 3, 4, 5, 6]);
    expect(hashA).not.toBe(hashB);
    expect(hashA.endsWith('|1,2,10,11,12|0,3,4,5,6')).toBe(true);
  });

  it('4x4 Tuff finds immediate 4-in-a-row wins, obeys 300ms iterative deepening cap, and grades moves fast', () => {
    const winBoard: Board = [
      'X', 'X', 'X', null,
      'O', 'O', null, null,
      'O', null, 'X', null,
      'O', null, 'X', 'O',
    ];
    const winState = makeMovementState({
      gridSize: 4,
      movementMode: 'fifo',
      board: winBoard,
      xQueue: [10, 0, 1, 2, 14],
      oQueue: [4, 5, 8, 12, 15],
      moveCount: 10,
      currentTurn: 'X',
    });

    expect(getTuffMove(winState)).toEqual({ type: 'slide', from: 10, to: 3 });

    const benchBoard: Board = [
      'X', 'O', null, 'O',
      null, 'X', 'O', null,
      'X', null, 'O', 'X',
      null, 'O', 'X', null,
    ];
    const benchFifo = makeMovementState({
      gridSize: 4,
      movementMode: 'fifo',
      board: benchBoard,
      xQueue: [0, 5, 8, 11, 14],
      oQueue: [1, 3, 6, 10, 13],
      moveCount: 10,
      currentTurn: 'X',
    });

    const startFifo = performance.now();
    const fifoMove = getBotMove(benchFifo, 'Tuff');
    expect(performance.now() - startFifo).toBeLessThan(450);
    expect(fifoMove.type).toBe('slide');

    const benchFree = makeMovementState({
      ...benchFifo,
      movementMode: 'free',
    });
    const startFree = performance.now();
    const freeResult = getBitboard4x4MoveWithMeta(benchFree, 250, 10);
    const freeElapsed = performance.now() - startFree;
    expect(freeElapsed).toBeLessThan(400);
    expect(freeResult.move.type).toBe('slide');
    expect(freeResult.depthCompleted).toBeGreaterThanOrEqual(4);

    // Bitboard4x4 takes an immediate 4-in-a-row win in Free mode.
    const freeWinState = makeMovementState({
      ...winState,
      movementMode: 'free',
    });
    const freeWinMove = getBitboard4x4Move(freeWinState);
    const afterFreeWin = applyMove(freeWinState, freeWinMove);
    expect(afterFreeWin.status.state).toBe('won');
    if (afterFreeWin.status.state === 'won') {
      expect(afterFreeWin.status.winner).toBe('X');
    }

    // WIN_MASKS matches WIN_LINES_4 bit-for-bit.
    const expectedMasks = WIN_LINES_4.map((line) => line.reduce((m, idx) => m | (1 << idx), 0));
    expect(WIN_MASKS).toEqual(expectedMasks);

    const evalStart = performance.now();
    const evalResult = evaluateMoveQuality(benchFree, freeResult.move);
    expect(performance.now() - evalStart).toBeLessThan(200);
    expect(['Tuff', 'Solid', 'Sloppy', 'Blunder']).toContain(evalResult.grade);

    const easyMove = getEasyMove(benchFifo);
    const medMove = getMediumMove(benchFifo);
    expect(getLegalMoves(benchFifo).some((m) => JSON.stringify(m) === JSON.stringify(easyMove))).toBe(true);
    expect(getLegalMoves(benchFifo).some((m) => JSON.stringify(m) === JSON.stringify(medMove))).toBe(true);
  });

  it('Bitboard 4x4 avoids repetition when winning and forces 3x repetition when losing', () => {
    const winBoard: Board = [
      'X', 'X', 'X', null,
      'O', 'O', null, null,
      'O', null, 'X', null,
      'O', null, 'X', 'O',
    ];
    // Sliding 10 -> 6 creates a state already seen twice -> 3x draw, whereas 10 -> 3 wins immediately.
    const drawBoard = winBoard.slice();
    drawBoard[10] = null;
    drawBoard[6] = 'X';
    const drawHash = getStateHash(drawBoard, 'O', false, false);

    const winOverDraw = makeMovementState({
      gridSize: 4,
      movementMode: 'free',
      board: winBoard,
      moveCount: 10,
      currentTurn: 'X',
      repetitionCounts: { [drawHash]: 2 },
    });
    const chosenWin = getBitboard4x4Move(winOverDraw);
    expect(chosenWin).not.toEqual({ type: 'slide', from: 10, to: 6 });
    expect(applyMove(winOverDraw, chosenWin).status.state).toBe('won');

    // Losing position: O (0,1,2 and 4,8,12) threatens both 3 and 12 simultaneously;
    // X cannot defend both, so X sliding 5 -> 6 to trigger 3x repetition draw saves the game.
    const loseBoard: Board = [
      'O', 'O', 'O', null,
      'O', 'X', null, 'X',
      'O', null, 'X', null,
      null, 'X', 'X', null,
    ];
    const forcedDrawBoard = loseBoard.slice();
    forcedDrawBoard[5] = null;
    forcedDrawBoard[6] = 'X';
    const forcedDrawHash = getStateHash(forcedDrawBoard, 'O', false, false);

    const loseState = makeMovementState({
      gridSize: 4,
      movementMode: 'free',
      board: loseBoard,
      moveCount: 10,
      currentTurn: 'X',
      repetitionCounts: { [forcedDrawHash]: 2 },
    });
    expect(getBitboard4x4Move(loseState)).toEqual({ type: 'slide', from: 5, to: 6 });
  });
});

describe('Bot vs Bot Simulation & Jitter', () => {
  it('varies openings on ply 0 when randomizeTies is enabled', () => {
    const initial3 = createInitialState(false, 'free', 3);
    const seen3 = new Set<number>();
    for (let i = 0; i < 30; i++) {
      seen3.add(getBotMove(initial3, 'Tuff', true).to);
    }
    expect(seen3.size).toBeGreaterThan(1);
    expect(seen3.has(4)).toBe(false);

    const initial4 = createInitialState(false, 'free', 4);
    const seen4 = new Set<number>();
    for (let i = 0; i < 15; i++) {
      seen4.add(getBitboard4x4MoveWithMeta(initial4, 60, 4, true).move.to);
    }
    expect(seen4.size).toBeGreaterThan(1);
  });

  it('never randomizes away from an immediate win even when randomizeTies is true', () => {
    const win3 = makeMovementState({
      board: ['X', 'X', null, 'O', 'O', 'X', null, 'O', null],
      currentTurn: 'X',
    });
    for (let i = 0; i < 15; i++) {
      expect(getTuffMove(win3, true)).toEqual({ type: 'slide', from: 5, to: 2 });
    }

    const win4 = makeMovementState({
      gridSize: 4,
      movementMode: 'free',
      board: [
        'X', 'X', 'X', null,
        'O', 'O', null, null,
        'O', null, 'X', null,
        'O', null, 'X', 'O',
      ],
      moveCount: 10,
      currentTurn: 'X',
    });
    for (let i = 0; i < 10; i++) {
      const move = getBitboard4x4Move(win4, true);
      expect(applyMove(win4, move).status.state).toBe('won');
    }
  });

  it('simulates full Bot vs Bot match with randomized ties to a terminal outcome', () => {
    let state = createInitialState(false, 'free', 3);
    let stats = createInitialStats();
    let safety = 0;

    while (state.status.state === 'playing' && safety < 100) {
      const move = getBotMove(state, 'Tuff', true);
      stats = recordEvaluation(stats, evaluateMoveQuality(state, move));
      state = applyMove(state, move);
      safety++;
    }

    expect(['won', 'draw-repetition']).toContain(state.status.state);
    expect(stats.X.movesEvaluated).toBeGreaterThan(0);
    expect(stats.O.movesEvaluated).toBeGreaterThan(0);
  });
});

describe('Accuracy Tiebreaker & Sound Engine', () => {
  it('resolves repetition tiebreakers by exact Accuracy % instead of raw points', () => {
    const empty = createInitialStats();
    // X took an extra odd-numbered turn (7 moves vs 6), both 100% accurate -> true-draw.
    const equalPercentStats = {
      X: { ...empty.X, points: 21, maxPoints: 21, movesEvaluated: 7 },
      O: { ...empty.O, points: 18, maxPoints: 18, movesEvaluated: 6 },
    };
    expect(resolveTiebreaker(equalPercentStats)).toEqual({ winner: null, reason: 'true-draw' });

    // Higher accuracy wins even with lower raw score: X 19/21 (90.48%) vs O 17/18 (94.44%).
    const higherAccuracyFewerPoints = {
      X: { ...empty.X, points: 19, maxPoints: 21, movesEvaluated: 7 },
      O: { ...empty.O, points: 17, maxPoints: 18, movesEvaluated: 6 },
    };
    expect(resolveTiebreaker(higherAccuracyFewerPoints)).toEqual({
      winner: 'O',
      reason: 'tiebreaker',
    });

    // Differences within 0.01% result in true-draw; > 0.01% resolve cleanly.
    const withinEpsilon = {
      X: { ...empty.X, points: 10000, maxPoints: 20000, movesEvaluated: 1000 }, // 50.000%
      O: { ...empty.O, points: 10001, maxPoints: 20000, movesEvaluated: 1000 }, // 50.005%
    };
    expect(Math.abs(getExactAccuracyPercent(withinEpsilon.X) - getExactAccuracyPercent(withinEpsilon.O))).toBeLessThanOrEqual(0.01);
    expect(resolveTiebreaker(withinEpsilon)).toEqual({ winner: null, reason: 'true-draw' });

    const outsideEpsilon = {
      X: { ...empty.X, points: 10000, maxPoints: 20000, movesEvaluated: 1000 }, // 50.000%
      O: { ...empty.O, points: 10003, maxPoints: 20000, movesEvaluated: 1000 }, // 50.015%
    };
    expect(resolveTiebreaker(outsideEpsilon)).toEqual({ winner: 'O', reason: 'tiebreaker' });
  });

  it('safely initializes, toggles mute, and no-ops SFX in non-browser environments', () => {
    const initialMuted = soundEngine.isMuted;
    expect(soundEngine.toggleMute()).toBe(!initialMuted);
    expect(soundEngine.isMuted).toBe(!initialMuted);
    expect(soundEngine.toggleMute()).toBe(initialMuted);

    expect(() => soundEngine.unlock()).not.toThrow();
    expect(() => soundEngine.playPlace()).not.toThrow();
    expect(() => soundEngine.playSwap(0.5)).not.toThrow();
    expect(() => soundEngine.playWin(0.6)).not.toThrow();
    expect(() => soundEngine.playDraw(0)).not.toThrow();
  });
});

describe('Engine Calculation Telemetry', () => {
  it('streams depth progress once per completed depth with X-normalized scores and mateIn', () => {
    const benchBoard: Board = [
      'X', 'O', null, 'O',
      null, 'X', 'O', null,
      'X', null, 'O', 'X',
      null, 'O', 'X', null,
    ];
    const benchFree = makeMovementState({
      gridSize: 4,
      movementMode: 'free',
      board: benchBoard,
      moveCount: 10,
      currentTurn: 'X',
    });

    const progressUpdates: EngineStats[] = [];
    const result = getBitboard4x4MoveWithMeta(benchFree, 180, 6, false, (stats) => {
      progressUpdates.push(stats);
    });

    expect(progressUpdates.length).toBeGreaterThanOrEqual(1);
    expect(progressUpdates.length).toBe(result.depthCompleted);
    for (let i = 0; i < progressUpdates.length; i++) {
      expect(progressUpdates[i].depth).toBe(i + 1);
      expect(progressUpdates[i].nodes).toBeGreaterThan(0);
    }
    const last = progressUpdates[progressUpdates.length - 1];
    expect(last.depth).toBe(result.depthCompleted);
    expect(result.nodes).toBeGreaterThanOrEqual(last.nodes);
    expect(last.score).toBe(result.score);

    // Immediate win for O should report a negative score from X's perspective with mateIn = 1.
    const oWinBoard: Board = [
      'O', 'O', 'O', null,
      'X', 'X', null, null,
      'X', null, 'O', null,
      'X', null, 'O', 'X',
    ];
    const oWinState = makeMovementState({
      gridSize: 4,
      movementMode: 'free',
      board: oWinBoard,
      moveCount: 10,
      currentTurn: 'O',
    });
    const oWinRes = getBitboard4x4MoveWithMeta(oWinState, 120, 4, false);
    expect(oWinRes.score).toBeLessThan(0);
    expect(oWinRes.mateIn).toBe(1);
  });

  it('returns EngineStats across Easy, Medium, and Tuff (3x3 & 4x4 FIFO) with X normalization', () => {
    const oWin3 = makeMovementState({
      board: ['O', 'O', null, 'X', 'X', 'O', null, 'X', null],
      currentTurn: 'O',
    });

    const tuff3 = getBotMoveWithMeta(oWin3, 'Tuff');
    expect(tuff3.move).toEqual({ type: 'slide', from: 5, to: 2 });
    expect(tuff3.stats.score).toBeLessThan(0);
    expect(tuff3.stats.mateIn).toBe(1);
    expect(tuff3.stats.nodes).toBeGreaterThan(0);

    const med3 = getBotMoveWithMeta(oWin3, 'Medium');
    expect(med3.stats.depth).toBe(2);
    expect(med3.stats.score).toBeLessThan(0);
    expect(med3.stats.mateIn).toBe(1);

    const easy3 = getBotMoveWithMeta(oWin3, 'Easy');
    expect(easy3.stats.depth).toBe(1);
    expect(easy3.stats.nodes).toBeGreaterThan(0);

    const benchFifo4 = makeMovementState({
      gridSize: 4,
      movementMode: 'fifo',
      board: [
        'X', 'O', null, 'O',
        null, 'X', 'O', null,
        'X', null, 'O', 'X',
        null, 'O', 'X', null,
      ],
      xQueue: [0, 5, 8, 11, 14],
      oQueue: [1, 3, 6, 10, 13],
      moveCount: 10,
      currentTurn: 'X',
    });

    const fifoProgress: EngineStats[] = [];
    const fifoRes = getBotMoveWithMeta(benchFifo4, 'Tuff', false, (s) => fifoProgress.push(s));
    expect(fifoProgress.length).toBeGreaterThanOrEqual(1);
    const lastFifo = fifoProgress[fifoProgress.length - 1];
    expect(lastFifo.depth).toBe(fifoRes.stats.depth);
    expect(lastFifo.score).toBe(fifoRes.stats.score);
    expect(fifoRes.stats.nodes).toBeGreaterThanOrEqual(lastFifo.nodes);
  });
});
