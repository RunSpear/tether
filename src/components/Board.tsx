import { getPhase, isCenterLocked } from '../engine/rules';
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
  const { board, currentTurn, status, lastMove } = gameState;
  const winningLine = status.state === 'won' ? status.winningLine : null;
  const activeColor = currentTurn === 'X' ? '#B8432E' : '#1F5E6B';
  const centerLocked = isCenterLocked(gameState);

  return (
    <div className="w-full max-w-[min(86vw,348px,42dvh)] sm:max-w-[min(80vw,390px,46dvh)] aspect-square shrink-0 rounded-2xl bg-[#ECEAE2] border border-[#D6D3C9] p-2.5 sm:p-3.5">
      <div className="grid grid-cols-3 grid-rows-3 gap-2 sm:gap-2.5 w-full h-full">
        {board.map((cell, index) => {
          const isTurn1Locked = centerLocked && index === 4;
          const isSelected = selectedCell === index;
          const isMoveTarget = !isSwapArmed && validSlideTargets.includes(index);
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
            (isPlacementTarget || isOwnPieceSelectable || isMoveTarget || isSwapTarget);

          const row = Math.floor(index / 3) + 1;
          const col = (index % 3) + 1;
          const stateDesc = isTurn1Locked
            ? 'locked for round 1'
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
              className={`group relative flex items-center justify-center w-full h-full min-w-[48px] min-h-[48px] rounded-xl p-2 sm:p-2.5 transition-all duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1B18] ${
                isTurn1Locked
                  ? 'bg-[#E3E0D6] border border-dashed border-[#5C5A54]/45'
                  : isMoveTarget
                    ? 'bg-[#F7F6F2] border-2 border-dashed border-[#1C1B18]/45'
                    : isPlacementTarget
                      ? 'bg-[#F7F6F2] border border-[#D6D3C9] hover:border-[#1C1B18]/40'
                      : 'bg-[#F7F6F2] border border-[#D6D3C9]'
              } ${isClickable ? 'cursor-pointer' : 'cursor-default'}`}
            >
              {/* Round 1 center lock indicator */}
              {isTurn1Locked && (
                <svg
                  className="w-5 h-5 sm:w-6 sm:h-6 text-[#5C5A54]"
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

              {/* Subtle center dot for valid Phase 2 empty destinations or Phase 1 placement */}
              {isMoveTarget && (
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
                  } ${isSelected ? 'ring-3 ring-[#1C1B18] ring-offset-2 ring-offset-[#F7F6F2] scale-105' : ''} ${
                    isSwapTarget
                      ? 'ring-2 ring-dashed ring-[#1C1B18] ring-offset-2 ring-offset-[#F7F6F2] scale-105'
                      : ''
                  } ${isWinningCell ? 'ring-3 ring-[#1C1B18] ring-offset-2 ring-offset-[#F7F6F2] scale-105' : ''} ${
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
            </button>
          );
        })}
      </div>
    </div>
  );
}
