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
    xPiecesToPlace: 0,
    oPiecesToPlace: 0,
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
