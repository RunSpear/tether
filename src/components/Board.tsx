import { getPhase, isCellLocked } from '../engine/rules';
import type { GameState } from '../engine/types';

interface BoardProps {
  gameState: GameState;
  selectedCell: number | null;
  validSlideTargets: number[];
  validSwapTargets: number[];
  oldestXCell: number | null;
  oldestOCell: number | null;
  highlightSelectablePieces: boolean;
  isSwapArmed: boolean;
  isInteractive: boolean;
  compact?: boolean;
  onCellClick: (index: number) => void;
}

export function Board({
  gameState,
  selectedCell,
  validSlideTargets,
  validSwapTargets,
  oldestXCell,
  oldestOCell,
  highlightSelectablePieces,
  isSwapArmed,
  isInteractive,
  compact = false,
  onCellClick,
}: BoardProps) {
  const phase = getPhase(gameState);
  const { board, gridSize, currentTurn, movementMode, status, lastMove } = gameState;
  const winningLine = status.state === 'won' ? status.winningLine : null;
  const activeColor = currentTurn === 'X' ? 'var(--accent-x)' : 'var(--accent-o)';
  const isFour = gridSize === 4;

  return (
    <div
      className={`w-full ${
        compact
          ? 'max-w-[min(82vw,316px,34dvh)] sm:max-w-[min(80vw,360px,39dvh)]'
          : 'max-w-[min(86vw,340px,38dvh)] sm:max-w-[min(80vw,380px,43dvh)]'
      } aspect-square shrink-0 rounded-2xl bg-[#ECEAE2] dark:bg-[#22211E] border border-[#D6D3C9] dark:border-[#36342F] p-2.5 sm:p-3.5 transition-colors duration-150 ease-out`}
    >
      <div
        className={`grid w-full h-full ${
          isFour ? 'grid-cols-4 grid-rows-4 gap-1.5 sm:gap-2' : 'grid-cols-3 grid-rows-3 gap-2 sm:gap-2.5'
        }`}
      >
        {board.map((cell, index) => {
          const isTurn1Locked = isCellLocked(gameState, index);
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
            status.state === 'playing' &&
            (movementMode === 'free' || isSwapArmed);
          const isOldestCell =
            movementMode === 'fifo' &&
            phase === 'movement' &&
            ((cell === 'X' && index === oldestXCell) || (cell === 'O' && index === oldestOCell));
          const isSelectableCue =
            highlightSelectablePieces &&
            cell === currentTurn &&
            !isSelected &&
            winningLine === null;
          const isWinningCell = winningLine !== null && winningLine.includes(index);
          const isDimmedByWin = winningLine !== null && cell !== null && !isWinningCell;
          const isLastDestination = lastMove !== null && lastMove.to === index;

          const isClickable =
            isInteractive &&
            status.state === 'playing' &&
            (isPlacementTarget || isOwnPieceSelectable || isMoveTarget || isSwapTarget);

          const row = Math.floor(index / gridSize) + 1;
          const col = (index % gridSize) + 1;
          const stateDesc = isTurn1Locked
            ? 'locked for round 1'
            : cell === 'X'
              ? isOldestCell
                ? 'Player X oldest piece'
                : 'Player X piece'
              : cell === 'O'
                ? isOldestCell
                  ? 'Player O oldest piece'
                  : 'Player O piece'
                : 'empty';

          let ringClass = '';
          if (isWinningCell || isSelected) {
            ringClass =
              'ring-3 ring-[#1C1B18] dark:ring-[#F2F0EA] ring-offset-2 ring-offset-[#F7F6F2] dark:ring-offset-[#161614] scale-105';
          } else if (isSwapTarget) {
            ringClass =
              'ring-2 ring-dashed ring-[#1C1B18] dark:ring-[#F2F0EA] ring-offset-2 ring-offset-[#F7F6F2] dark:ring-offset-[#161614] scale-105';
          } else if (isOldestCell) {
            ringClass =
              'ring-2 ring-dashed ring-[#5C5A54]/75 dark:ring-[#A3A096]/75 ring-offset-2 ring-offset-[#F7F6F2] dark:ring-offset-[#161614]';
          } else if (isSelectableCue) {
            ringClass =
              'ring-2 ring-[#1C1B18]/30 dark:ring-[#F2F0EA]/30 ring-offset-2 ring-offset-[#F7F6F2] dark:ring-offset-[#161614]';
          }

          let opacityClass = 'opacity-100';
          if (isDimmedByWin) {
            opacityClass = 'opacity-40';
          } else if (isOldestCell && !isWinningCell && !isSwapTarget) {
            opacityClass = isSelected ? 'opacity-85' : 'opacity-75';
          }

          return (
            <button
              key={index}
              type="button"
              disabled={!isClickable}
              onClick={() => onCellClick(index)}
              aria-label={`Row ${row}, Column ${col}, ${stateDesc}`}
              className={`group relative flex items-center justify-center w-full h-full min-w-[48px] min-h-[48px] transition-all duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1B18] dark:focus-visible:ring-[#F2F0EA] ${
                isFour ? 'rounded-lg p-1.5 sm:p-2' : 'rounded-xl p-2 sm:p-2.5'
              } ${
                isTurn1Locked
                  ? 'bg-[#E3E0D6] dark:bg-[#1C1B18] border border-dashed border-[#5C5A54]/45 dark:border-[#A3A096]/40'
                  : isMoveTarget
                    ? 'bg-[#F7F6F2] dark:bg-[#161614] border-2 border-dashed border-[#1C1B18]/45 dark:border-[#F2F0EA]/40'
                    : isPlacementTarget
                      ? 'bg-[#F7F6F2] dark:bg-[#161614] border border-[#D6D3C9] dark:border-[#36342F] hover:border-[#1C1B18]/40 dark:hover:border-[#F2F0EA]/45'
                      : 'bg-[#F7F6F2] dark:bg-[#161614] border border-[#D6D3C9] dark:border-[#36342F]'
              } ${isClickable ? 'cursor-pointer' : 'cursor-default'}`}
            >
              {/* Round 1 center lock indicator */}
              {isTurn1Locked && (
                <svg
                  className={`${isFour ? 'w-4 h-4 sm:w-5 sm:h-5' : 'w-5 h-5 sm:w-6 sm:h-6'} text-[#5C5A54] dark:text-[#A3A096]`}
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
                  className={`${isFour ? 'w-2 h-2' : 'w-2.5 h-2.5'} rounded-full transition-transform duration-150 ease-out group-hover:scale-125`}
                  style={{ backgroundColor: activeColor, opacity: 0.5 }}
                />
              )}
              {isPlacementTarget && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#1C1B18]/15 dark:bg-[#F2F0EA]/18 group-hover:bg-[#1C1B18]/35 dark:group-hover:bg-[#F2F0EA]/40 transition-colors duration-150 ease-out" />
              )}

              {/* Placed Piece */}
              {cell !== null && (
                <span
                  className={`animate-piece-in relative flex items-center justify-center w-full h-full rounded-full transition-all duration-150 ease-out ${
                    cell === 'X'
                      ? 'bg-[#B8432E] dark:bg-[#E67663]'
                      : 'bg-[#1F5E6B] dark:bg-[#5AB2C2]'
                  } ${ringClass} ${opacityClass}`}
                >
                  {cell === 'X' ? (
                    <svg
                      className="w-[46%] h-[46%] text-[#F7F6F2] dark:text-[#161614]"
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
                      className="w-[48%] h-[48%] text-[#F7F6F2] dark:text-[#161614]"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="6.5" />
                    </svg>
                  )}

                  {isOldestCell && status.state === 'playing' && (
                    <span
                      title="Oldest piece (moves next)"
                      className={`absolute -top-0.5 -right-0.5 ${
                        isFour ? 'w-2 h-2' : 'w-2.5 h-2.5'
                      } rounded-full bg-[#F7F6F2] dark:bg-[#161614] border border-[#5C5A54] dark:border-[#A3A096]`}
                      aria-hidden="true"
                    />
                  )}

                  {isLastDestination && !isSelected && status.state === 'playing' && (
                    <span
                      className="absolute -bottom-1 w-1.5 h-1.5 rounded-full bg-[#1C1B18]/50 dark:bg-[#F2F0EA]/65"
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
