export type Player = 'X' | 'O';
export type CellValue = Player | null;
export type Board = CellValue[];
export type GridSize = 3 | 4;
export type Phase = 'placement' | 'movement';
export type GameMode = 'bot' | 'human' | 'bot-vs-bot';
export type SimSpeed = 'slow' | 'normal' | 'fast';
export type MovementMode = 'free' | 'fifo';
export type Difficulty = 'Easy' | 'Medium' | 'Tuff';

export type Move =
  | { type: 'place'; to: number }
  | { type: 'slide'; from: number; to: number }
  | { type: 'swap'; from: number; to: number };

export interface LastMoveInfo {
  from?: number;
  to: number;
  player: Player;
  isSwap?: boolean;
}

export type MoveGrade = 'Tuff' | 'Solid' | 'Sloppy' | 'Blunder';

export interface MoveEvaluation {
  player: Player;
  move: Move;
  grade: MoveGrade;
  points: number;
  chosenScore: number;
  bestScore: number;
}

export interface PlayerStats {
  points: number;
  movesEvaluated: number;
  maxPoints: number;
  grades: Record<MoveGrade, number>;
}

export type GameStatus =
  | { state: 'playing' }
  | {
      state: 'won';
      winner: Player;
      reason: 'three-in-a-row' | 'no-legal-moves';
      winningLine: number[] | null;
    }
  | { state: 'draw-repetition' };

export interface TiebreakerResult {
  winner: Player | null;
  reason: 'tiebreaker' | 'true-draw';
}

export interface EngineStats {
  depth: number;
  nodes: number;
  score: number;
  mateIn?: number;
}

export type SearchProgressCallback = (stats: EngineStats) => void;

export interface GameState {
  board: Board;
  gridSize: GridSize;
  currentTurn: Player;
  movementMode: MovementMode;
  xPiecesToPlace: number;
  oPiecesToPlace: number;
  xQueue: number[];
  oQueue: number[];
  moveCount: number;
  swapMode: boolean;
  xHasSwap: boolean;
  oHasSwap: boolean;
  repetitionCounts: Record<string, number>;
  currentStateRepetition: number;
  lastMove: Move | null;
  status: GameStatus;
}
