import type { Difficulty, GameState, Move, MoveEvaluation } from '../engine/types';
import { getBitboard4x4Move } from './bitboard4x4';
import { evaluateMoveQuality, getBotMove } from './minimax';

export type WorkerRequest =
  | {
      type: 'bot-move';
      requestId: number;
      state: GameState;
      difficulty: Difficulty;
      randomizeTies?: boolean;
    }
  | {
      type: 'evaluate-move';
      requestId: number;
      stateBeforeMove: GameState;
      chosenMove: Move;
    };

export type WorkerResponse =
  | {
      type: 'bot-move-result';
      requestId: number;
      move: Move;
    }
  | {
      type: 'evaluate-move-result';
      requestId: number;
      evaluation: MoveEvaluation;
    }
  | {
      type: 'error';
      requestId: number;
      message: string;
    };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const payload = event.data;

  try {
    if (payload.type === 'bot-move') {
      const { requestId, state, difficulty, randomizeTies } = payload;
      const jitter = Boolean(randomizeTies);
      const move =
        difficulty === 'Tuff' && state.gridSize === 4 && state.movementMode === 'free'
          ? getBitboard4x4Move(state, jitter)
          : getBotMove(state, difficulty, jitter);

      const response: WorkerResponse = {
        type: 'bot-move-result',
        requestId,
        move,
      };
      self.postMessage(response);
      return;
    }

    if (payload.type === 'evaluate-move') {
      const { requestId, stateBeforeMove, chosenMove } = payload;
      const evaluation = evaluateMoveQuality(stateBeforeMove, chosenMove);
      const response: WorkerResponse = {
        type: 'evaluate-move-result',
        requestId,
        evaluation,
      };
      self.postMessage(response);
    }
  } catch (err) {
    const response: WorkerResponse = {
      type: 'error',
      requestId: payload.requestId,
      message: err instanceof Error ? err.message : 'Worker execution failed.',
    };
    self.postMessage(response);
  }
};
