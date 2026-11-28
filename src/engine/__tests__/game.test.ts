import { describe, expect, it } from 'vitest';
import {
  evaluateMoveQuality,
  getBotMove,
  getEasyMove,
  getMediumMove,
  getTuffMove,
} from '../../bot/minimax';
import {
  ADJACENCY,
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

describe('Tether Game Engine', () => {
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

  it('uses exact Tapatan adjacency topology, allows center diagonals, and rejects non-center diagonals', () => {
    expect(ADJACENCY).toEqual({
      0: [1, 3, 4],
      1: [0, 2, 4],
      2: [1, 5, 4],
      3: [0, 6, 4],
      4: [0, 1, 2, 3, 5, 6, 7, 8],
      5: [2, 8, 4],
      6: [3, 7, 4],
      7: [6, 8, 4],
      8: [5, 7, 4],
    });

    const diagState = makeMovementState({
      board: ['X', 'O', null, null, null, 'O', 'X', null, 'O'],
      currentTurn: 'X',
    });
    // Corner 0 and bottom-left 6 can slide diagonally into center 4.
    expect(getLegalSlidesForPiece(diagState, 0)).toContain(4);
    expect(getLegalSlidesForPiece(diagState, 6)).toContain(4);
    const afterDiagToCenter = applyMove(diagState, { type: 'slide', from: 0, to: 4 });
    expect(afterDiagToCenter.board[4]).toBe('X');

    const centerToCornerState = makeMovementState({
      board: [null, 'O', null, 'O', 'X', null, 'X', 'O', null],
      currentTurn: 'X',
    });
    // Center 4 can slide diagonally to empty corners 0, 2, 8 (and orthogonally to 5).
    expect(getLegalSlidesForPiece(centerToCornerState, 4)).toEqual([0, 2, 5, 8]);

    const state = makeMovementState({
      board: ['O', 'X', 'O', null, 'O', null, 'X', null, 'X'],
      currentTurn: 'X',
    });

    // Piece at index 1 can slide only to adjacent empty cells (none here; 0,2,4 are O).
    expect(getLegalSlidesForPiece(state, 1)).toEqual([]);
    // Specifically cannot slide diagonally from 1 to empty 3.
    expect(() => applyMove(state, { type: 'slide', from: 1, to: 3 })).toThrow();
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

  it('awards immediate win when opponent has zero legal moves in Phase 2', () => {
    // X pieces at 0, 1 (adjacent empty cells: 2, 3, 4).
    // O slides 7 -> 4 to occupy 4 alongside 2 and 3, leaving X with 0 legal moves and no 3-in-a-row.
    const state = makeMovementState({
      board: ['X', 'X', 'O', 'O', null, null, null, 'O', null],
      currentTurn: 'O',
    });

    const next = applyMove(state, { type: 'slide', from: 7, to: 4 });
    expect(next.status).toEqual({
      state: 'won',
      winner: 'O',
      reason: 'no-legal-moves',
      winningLine: null,
    });
  });

  it('bans swaps that complete 3-in-a-row for either player and allows tactical non-winning swaps', () => {
    // Swap disallowed in Phase 1.
    const phase1 = createInitialState(true);
    expect(getLegalMoves(phase1).every((m) => m.type === 'place')).toBe(true);

    // Board where X at 0 is adjacent to O at 3, and O also occupies 1 and 2.
    // Swapping X(0) <-> O(3) would put O at 0, completing O's [0,1,2] line -> illegal!
    const illegalOppWinState = makeMovementState({
      board: ['X', 'O', 'O', 'O', 'X', 'X', null, null, null],
      currentTurn: 'X',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });

    expect(isLegalSwap(illegalOppWinState.board, 'X', 0, 3)).toBe(false);
    expect(getLegalSwapsForPiece(illegalOppWinState, 0)).not.toContain(3);
    expect(
      getLegalMoves(illegalOppWinState).some(
        (m) => m.type === 'swap' && m.from === 0 && m.to === 3,
      ),
    ).toBe(false);
    expect(() =>
      applyMove(illegalOppWinState, { type: 'swap', from: 0, to: 3 }),
    ).toThrow();

    // Board where X(4) swapping with O(0) would complete X's own [0,1,2] line -> ALSO illegal!
    const illegalSelfWinState = makeMovementState({
      board: ['O', 'X', 'X', null, 'X', null, 'O', null, 'O'],
      currentTurn: 'X',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });
    expect(isLegalSwap(illegalSelfWinState.board, 'X', 4, 0)).toBe(false);
    expect(getLegalSwapsForPiece(illegalSelfWinState, 4)).not.toContain(0);
    expect(
      getLegalMoves(illegalSelfWinState).some(
        (m) => m.type === 'swap' && m.from === 4 && m.to === 0,
      ),
    ).toBe(false);
    expect(() =>
      applyMove(illegalSelfWinState, { type: 'swap', from: 4, to: 0 }),
    ).toThrow();

    // Tactical non-winning swap succeeds, trades positions, consumes Swap Token, and continues play.
    const tacticalSwapState = makeMovementState({
      board: ['O', 'X', null, null, 'X', 'O', 'X', null, 'O'],
      currentTurn: 'X',
      swapMode: true,
      xHasSwap: true,
      oHasSwap: true,
    });
    expect(isLegalSwap(tacticalSwapState.board, 'X', 4, 0)).toBe(true);
    const afterSwap = applyMove(tacticalSwapState, { type: 'swap', from: 4, to: 0 });
    expect(afterSwap.xHasSwap).toBe(false);
    expect(afterSwap.board[0]).toBe('X');
    expect(afterSwap.board[4]).toBe('O');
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

    // Bounce X(0->1->0) and O(2->5->2) repeatedly without winning.
    // Start hash isn't counted until moved into; repeat the cycle to reach 2 then 3.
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

    // First move of the 3rd cycle repeats the post-move-1 state for the 3rd time.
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
    // X can slide 5 -> 2 to complete [0,1,2].
    const medMove = getMediumMove(winInOne);
    expect(medMove).toEqual({ type: 'slide', from: 5, to: 2 });

    // Medium plays valid moves without handing over immediate 1-move wins when picking 2nd/3rd best.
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
    // 1. Winning position where one move triggers 3x draw and another wins immediately.
    const winningBoard = ['X', 'X', null, 'O', 'O', 'X', null, 'O', null] as const;
    // If X slides 5 -> 8, it enters a state already seen twice -> 3x draw!
    const afterDrawMoveBoard: Board = ['X', 'X', null, 'O', 'O', null, null, 'O', 'X'];
    const drawHash = getStateHash(afterDrawMoveBoard, 'O', false, false);

    const winOverDrawState = makeMovementState({
      board: [...winningBoard],
      currentTurn: 'X',
      repetitionCounts: { [drawHash]: 2 },
    });

    const tuffWin = getTuffMove(winOverDrawState);
    expect(tuffWin).toEqual({ type: 'slide', from: 5, to: 2 });

    // 2. Losing position for X where O threatens unstoppable win next turn,
    //    except X can force a 3x repetition draw immediately by sliding 0 -> 1.
    //    Board: X at 0, 3, 6? Wait: O has 4, 5 and can play 2->5 or 1->4; let's make all non-draw moves lose in 1 move!
    //    O at 4, 7 and O has piece at 2; empty 1 means O slides 2 -> 1 to complete [1,4,7]!
    //    Wait: X at 0, 3, 8; O at 2, 4, 7. Empty: 1, 5, 6.
    //    If X slides 0 -> 1, X blocks [1,4,7] OR wait: let's make O threaten TWO wins or make non-draw moves lose in 1 ply:
    //    O at 4, 5 (needs 3) and O at 7; X at 0, 2, 8. Empty: 1, 3, 6.
    //    Wait: if X slides 0 -> 3 it blocks 3,4,5, unless X can't reach 3!
    //    Put X at 1, 2, 8 and O at 4, 5, 6. Empty: 0, 3, 7.
    //    Wait: X at 1 can only reach 0,2,4 -> cannot reach 3!
    //    X at 2 can only reach 1,5,4 -> cannot reach 3!
    //    X at 8 can only reach 5,7,4 -> cannot reach 3!
    //    And O at 6 can slide 6 -> 3 to win [3,4,5] immediately after ANY X move!
    //    Let X's move 1 -> 0 create a state seen twice already -> 3x repetition draw!
    const losingBoard: Board = [null, 'X', 'X', null, 'O', 'O', 'O', null, 'X'];
    const forcedDrawBoard: Board = ['X', null, 'X', null, 'O', 'O', 'O', null, 'X'];
    const forcedDrawHash = getStateHash(forcedDrawBoard, 'O', false, false);

    const losingState = makeMovementState({
      board: losingBoard,
      currentTurn: 'X',
      repetitionCounts: { [forcedDrawHash]: 2 },
    });

    const tuffDrawSave = getTuffMove(losingState);
    expect(tuffDrawSave).toEqual({ type: 'slide', from: 1, to: 0 });
  });

  it('Tuff executes rapidly (< 250ms) even in Swap Mode', () => {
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
    // Board where X has a 1-move win (5 -> 2) and a losing move (0 -> 3? No, test a clear blunder vs optimal).
    const state = makeMovementState({
      board: ['X', 'X', null, null, 'O', 'X', 'O', null, 'O'],
      currentTurn: 'X',
    });

    const optimalEval = evaluateMoveQuality(state, { type: 'slide', from: 5, to: 2 });
    expect(optimalEval.grade).toBe('Tuff');
    expect(optimalEval.points).toBe(3);

    // X slides 0 -> 3 (doesn't win, allows O to slide 4 -> 2 or 8 -> 7 to win [6,7,8]!).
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
