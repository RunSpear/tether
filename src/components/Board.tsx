import { getPhase } from '../engine/rules';
import type { GameState } from '../engine/types';

interface BoardProps {
  gameState: GameState;
  selectedCell: number | null;
  validSlideTargets: number[];
  validSwapTargets: number[];
  isSwapArmed: boolean;
  isInteractive: boolean;
  onCellClick: (index: number) => void;
}

const NODE_COORDS: Record<number, { x: number; y: number }> = {
  0: { x: 50, y: 50 },
  1: { x: 150, y: 50 },
  2: { x: 250, y: 50 },
  3: { x: 50, y: 150 },
  4: { x: 150, y: 150 },
  5: { x: 250, y: 150 },
  6: { x: 50, y: 250 },
  7: { x: 150, y: 250 },
  8: { x: 250, y: 250 },
};

const TOPOLOGY_EDGES: readonly [number, number][] = [
  // Horizontal rows
  [0, 1],
  [1, 2],
  [3, 4],
  [4, 5],
  [6, 7],
  [7, 8],
  // Vertical columns
  [0, 3],
  [3, 6],
  [1, 4],
  [4, 7],
  [2, 5],
  [5, 8],
  // Main center diagonals (0-4-8 and 2-4-6)
  [0, 4],
  [4, 8],
  [2, 4],
  [4, 6],
];

export function Board({
  gameState,
  selectedCell,
  validSlideTargets,
  validSwapTargets,
  isSwapArmed,
  isInteractive,
  onCellClick,
}: BoardProps) {
  const phase = getPhase(gameState);
  const { board, currentTurn, moveCount, status, lastMove } = gameState;
  const winningLine = status.state === 'won' ? status.winningLine : null;
  const activeColor = currentTurn === 'X' ? '#B8432E' : '#1F5E6B';
  const activeTargets = isSwapArmed ? validSwapTargets : validSlideTargets;

  return (
    <div className="w-full max-w-[min(86vw,348px,42dvh)] sm:max-w-[min(80vw,390px,46dvh)] aspect-square shrink-0 rounded-2xl bg-[#ECEAE2] border border-[#D6D3C9] p-3 sm:p-4">
      <div className="relative w-full h-full">
        {/* Tapatan topology lines connecting node centers (50, 150, 250 in 300x300 viewBox) */}
        <svg
          viewBox="0 0 300 300"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {/* Base orthogonal & main diagonal paths */}
          <g stroke="#B8B3A6" strokeWidth={2.5} strokeLinecap="round">
            <line x1={50} y1={50} x2={250} y2={50} />
            <line x1={50} y1={150} x2={250} y2={150} />
            <line x1={50} y1={250} x2={250} y2={250} />
            <line x1={50} y1={50} x2={50} y2={250} />
            <line x1={150} y1={50} x2={150} y2={250} />
            <line x1={250} y1={50} x2={250} y2={250} />
            <line x1={50} y1={50} x2={250} y2={250} />
            <line x1={250} y1={50} x2={50} y2={250} />
          </g>

          {/* Highlighted legal connection paths from selected piece */}
          {TOPOLOGY_EDGES.map(([a, b]) => {
            const isHighlighted =
              selectedCell !== null &&
              ((selectedCell === a && activeTargets.includes(b)) ||
                (selectedCell === b && activeTargets.includes(a)));
            if (!isHighlighted) return null;

            const p1 = NODE_COORDS[a];
            const p2 = NODE_COORDS[b];
            return (
              <line
                key={`${a}-${b}`}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={activeColor}
                strokeWidth={3.5}
                strokeOpacity={0.75}
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        <div className="relative z-10 grid grid-cols-3 grid-rows-3 w-full h-full">
          {board.map((cell, index) => {
            const isTurn1Locked = phase === 'placement' && moveCount === 0 && index === 4;
            const isSelected = selectedCell === index;
            const isSlideTarget = !isSwapArmed && validSlideTargets.includes(index);
            const isSwapTarget = isSwapArmed && validSwapTargets.includes(index);
            const isPlacementTarget =
              isInteractive &&
              phase === 'placement' &&
              cell === null &&
              !isTurn1Locked &&
              status.state === 'playing';
            const isOwnPieceSelectable =
              isInteractive &&
              phase === 'movement' &&
              cell === currentTurn &&
              status.state === 'playing';
            const isWinningCell = winningLine !== null && winningLine.includes(index);
            const isDimmedByWin = winningLine !== null && cell !== null && !isWinningCell;
            const isLastDestination = lastMove !== null && lastMove.to === index;

            const isClickable =
              isInteractive &&
              status.state === 'playing' &&
              (isPlacementTarget || isOwnPieceSelectable || isSlideTarget || isSwapTarget);

            const row = Math.floor(index / 3) + 1;
            const col = (index % 3) + 1;
            const stateDesc = isTurn1Locked
              ? 'locked on turn 1'
              : cell === 'X'
                ? 'Player X piece'
                : cell === 'O'
                  ? 'Player O piece'
                  : 'empty';

            return (
              <button
                key={index}
                type="button"
                disabled={!isClickable}
                onClick={() => onCellClick(index)}
                aria-label={`Row ${row}, Column ${col}, ${stateDesc}`}
                className={`group relative flex items-center justify-center w-full h-full min-w-[48px] min-h-[48px] rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1B18] ${
                  isClickable ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                {/* Node well */}
                <span
                  className={`relative flex items-center justify-center w-[64%] h-[64%] rounded-full transition-all duration-150 ease-out ${
                    isTurn1Locked
                      ? 'bg-[#E3E0D6] border border-dashed border-[#5C5A54]/45'
                      : isSlideTarget
                        ? 'bg-[#F7F6F2] border-2 border-dashed border-[#1C1B18]/45 scale-100'
                        : isPlacementTarget
                          ? 'bg-[#F7F6F2] border border-[#D6D3C9] group-hover:border-[#1C1B18]/40'
                          : cell === null
                            ? 'bg-[#F7F6F2] border border-[#D6D3C9]'
                            : ''
                  }`}
                >
                  {/* Turn 1 center lock indicator */}
                  {isTurn1Locked && (
                    <svg
                      className="w-4 h-4 sm:w-5 sm:h-5 text-[#5C5A54]"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="4.5" y="9" width="11" height="8" rx="2" />
                      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
                    </svg>
                  )}

                  {/* Subtle center dot for valid Phase 2 slide targets or Phase 1 hover */}
                  {isSlideTarget && (
                    <span
                      className="w-2.5 h-2.5 rounded-full transition-transform duration-150 ease-out group-hover:scale-125"
                      style={{ backgroundColor: activeColor, opacity: 0.45 }}
                    />
                  )}
                  {isPlacementTarget && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1C1B18]/15 group-hover:bg-[#1C1B18]/35 transition-colors duration-150 ease-out" />
                  )}

                  {/* Placed Piece */}
                  {cell !== null && (
                    <span
                      className={`animate-piece-in relative flex items-center justify-center w-full h-full rounded-full transition-all duration-150 ease-out ${
                        cell === 'X' ? 'bg-[#B8432E]' : 'bg-[#1F5E6B]'
                      } ${isSelected ? 'ring-3 ring-[#1C1B18] ring-offset-2 ring-offset-[#ECEAE2] scale-105' : ''} ${
                        isSwapTarget
                          ? 'ring-2 ring-dashed ring-[#1C1B18] ring-offset-2 ring-offset-[#ECEAE2] scale-105'
                          : ''
                      } ${isWinningCell ? 'ring-3 ring-[#1C1B18] ring-offset-2 ring-offset-[#ECEAE2] scale-105' : ''} ${
                        isDimmedByWin ? 'opacity-45' : 'opacity-100'
                      }`}
                    >
                      {cell === 'X' ? (
                        <svg
                          className="w-[46%] h-[46%] text-[#F7F6F2]"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3.2"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M6 6L18 18M18 6L6 18" />
                        </svg>
                      ) : (
                        <svg
                          className="w-[48%] h-[48%] text-[#F7F6F2]"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3.2"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="12" r="6.5" />
                        </svg>
                      )}

                      {isLastDestination && !isSelected && status.state === 'playing' && (
                        <span
                          className="absolute -bottom-1 w-1.5 h-1.5 rounded-full bg-[#1C1B18]/50"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
