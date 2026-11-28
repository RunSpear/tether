import type { CSSProperties } from 'react';
import { getPhase, isCellLocked } from '../engine/rules';
import type { EngineStats, GameState, LastMoveInfo, Player } from '../engine/types';

interface BoardProps {
  gameState: GameState;
  lastMove: LastMoveInfo | null;
  engineStats?: EngineStats | null;
  showEvalBar?: boolean;
  selectedCell: number | null;
  validSlideTargets: number[];
  validSwapTargets: number[];
  oldestXCell: number | null;
  oldestOCell: number | null;
  highlightSelectablePieces: boolean;
  isSwapArmed: boolean;
  isInteractive: boolean;
  compact?: boolean;
  fastAnimations?: boolean;
  onCellClick: (index: number) => void;
}

function PieceGlyph({ player }: { player: Player }) {
  if (player === 'X') {
    return (
      <svg
        className="w-[46%] h-[46%]"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M6 6L18 18M18 6L6 18" />
      </svg>
    );
  }
  return (
    <svg
      className="w-[48%] h-[48%]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.2"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="6.5" />
    </svg>
  );
}

function getLastMoveCellAccent(player: Player): string {
  return player === 'X'
    ? 'border-[#B8432E]/45 dark:border-[#E67663]/50 shadow-[inset_0_0_0_1px_rgba(184,67,46,0.22),0_0_10px_rgba(184,67,46,0.14)] dark:shadow-[inset_0_0_0_1px_rgba(230,118,99,0.26),0_0_12px_rgba(230,118,99,0.16)]'
    : 'border-[#1F5E6B]/45 dark:border-[#5AB2C2]/50 shadow-[inset_0_0_0_1px_rgba(31,94,107,0.22),0_0_10px_rgba(31,94,107,0.14)] dark:shadow-[inset_0_0_0_1px_rgba(90,178,194,0.26),0_0_12px_rgba(90,178,194,0.16)]';
}

export function Board({
  gameState,
  lastMove,
  engineStats = null,
  showEvalBar = false,
  selectedCell,
  validSlideTargets,
  validSwapTargets,
  oldestXCell,
  oldestOCell,
  highlightSelectablePieces,
  isSwapArmed,
  isInteractive,
  compact = false,
  fastAnimations = false,
  onCellClick,
}: BoardProps) {
  const phase = getPhase(gameState);
  const { board, gridSize, currentTurn, movementMode, status, moveCount } = gameState;
  const winningLine = status.state === 'won' ? status.winningLine : null;
  const activeColor = currentTurn === 'X' ? 'var(--accent-x)' : 'var(--accent-o)';
  const isFour = gridSize === 4;

  let xEvalPercent = 50;
  if (status.state === 'won') {
    xEvalPercent = status.winner === 'X' ? 98 : 2;
  } else if (status.state === 'playing' && engineStats) {
    if (engineStats.mateIn !== undefined || Math.abs(engineStats.score) >= 5000) {
      xEvalPercent = engineStats.score >= 0 ? 98 : 2;
    } else {
      xEvalPercent = Math.max(2, Math.min(98, 50 + 50 * Math.tanh(engineStats.score / 180)));
    }
  }

  const boardMotionStyle = fastAnimations
    ? ({
        '--piece-glide-ms': '60ms',
        '--piece-pop-ms': '60ms',
      } as CSSProperties)
    : undefined;

  return (
    <div
      style={boardMotionStyle}
      className={`relative w-full ${
        compact
          ? 'max-w-[min(82vw,316px,34dvh)] sm:max-w-[min(80vw,360px,39dvh)]'
          : 'max-w-[min(86vw,340px,38dvh)] sm:max-w-[min(80vw,380px,43dvh)]'
      } aspect-square shrink-0 rounded-2xl bg-[#ECEAE2] dark:bg-[#22211E] border border-[#D6D3C9] dark:border-[#36342F] p-2.5 sm:p-3.5 transition-colors duration-150 ease-out`}
    >
      {showEvalBar && (
        <div
          role="meter"
          aria-label="Engine evaluation"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(xEvalPercent)}
          className="pointer-events-none absolute top-0 left-3.5 right-3.5 h-[4px] rounded-b-full overflow-hidden bg-[#1F5E6B] dark:bg-[#5AB2C2]"
        >
          <div
            className="h-full bg-[#B8432E] dark:bg-[#E67663]"
            style={{
              width: `${xEvalPercent}%`,
              transition: 'width 320ms cubic-bezier(0.2, 0.8, 0.2, 1)',
            }}
          />
          <span
            aria-hidden="true"
            className="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-[#F7F6F2]/75 dark:bg-[#161614]/75"
          />
        </div>
      )}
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

          const showGhostImprint =
            lastMove !== null &&
            lastMove.from !== undefined &&
            !lastMove.isSwap &&
            lastMove.from === index &&
            cell === null;

          const isLastDestination = lastMove !== null && lastMove.to === index;
          const isLastSwapOrigin =
            lastMove !== null && Boolean(lastMove.isSwap) && lastMove.from === index;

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

          // Separate outer motion animation from inner disc ring/scale so transforms never collide.
          let motionClass = '';
          let motionKey = 'static';
          let motionStyle: CSSProperties | undefined;
          let isGliding = false;

          if (cell !== null && lastMove !== null) {
            if (lastMove.from === undefined && lastMove.to === index) {
              motionClass = 'animate-piece-pop';
              motionKey = `pop-${moveCount}`;
            } else if (lastMove.from !== undefined && !lastMove.isSwap && lastMove.to === index) {
              const fromRow = Math.floor(lastMove.from / gridSize);
              const fromCol = lastMove.from % gridSize;
              const deltaX = (fromCol - (index % gridSize)) * 100;
              const deltaY = (fromRow - Math.floor(index / gridSize)) * 100;
              motionClass = 'animate-piece-glide';
              motionKey = `glide-${moveCount}`;
              motionStyle = {
                '--glide-x': `${deltaX}%`,
                '--glide-y': `${deltaY}%`,
              } as CSSProperties;
              isGliding = true;
            } else if (lastMove.from !== undefined && lastMove.isSwap) {
              if (index === lastMove.to) {
                const fromRow = Math.floor(lastMove.from / gridSize);
                const fromCol = lastMove.from % gridSize;
                const deltaX = (fromCol - (index % gridSize)) * 100;
                const deltaY = (fromRow - Math.floor(index / gridSize)) * 100;
                motionClass = 'animate-piece-glide';
                motionKey = `swap-to-${moveCount}`;
                motionStyle = {
                  '--glide-x': `${deltaX}%`,
                  '--glide-y': `${deltaY}%`,
                } as CSSProperties;
                isGliding = true;
              } else if (index === lastMove.from) {
                const toRow = Math.floor(lastMove.to / gridSize);
                const toCol = lastMove.to % gridSize;
                const deltaX = (toCol - (index % gridSize)) * 100;
                const deltaY = (toRow - Math.floor(index / gridSize)) * 100;
                motionClass = 'animate-piece-glide';
                motionKey = `swap-from-${moveCount}`;
                motionStyle = {
                  '--glide-x': `${deltaX}%`,
                  '--glide-y': `${deltaY}%`,
                } as CSSProperties;
                isGliding = true;
              }
            }
          }

          let ringClass = '';
          if (isWinningCell) {
            ringClass =
              'ring-3 ring-[#1C1B18] dark:ring-[#F2F0EA] ring-offset-2 ring-offset-[#F7F6F2] dark:ring-offset-[#161614] animate-win-pulse';
          } else if (isSelected) {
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

          let cellBorderClass =
            'bg-[#F7F6F2] dark:bg-[#161614] border border-[#D6D3C9] dark:border-[#36342F]';
          if (isTurn1Locked) {
            cellBorderClass =
              'bg-[#E3E0D6] dark:bg-[#1C1B18] border border-dashed border-[#5C5A54]/45 dark:border-[#A3A096]/40';
          } else if (isMoveTarget) {
            cellBorderClass =
              'bg-[#F7F6F2] dark:bg-[#161614] border-2 border-dashed border-[#1C1B18]/45 dark:border-[#F2F0EA]/40';
          } else if (!isWinningCell && isLastDestination && lastMove) {
            cellBorderClass = `bg-[#F7F6F2] dark:bg-[#161614] border ${getLastMoveCellAccent(lastMove.player)}`;
          } else if (!isWinningCell && isLastSwapOrigin && lastMove) {
            const swappedInPlayer: Player = lastMove.player === 'X' ? 'O' : 'X';
            cellBorderClass = `bg-[#F7F6F2] dark:bg-[#161614] border ${getLastMoveCellAccent(swappedInPlayer)}`;
          } else if (isPlacementTarget) {
            cellBorderClass =
              'bg-[#F7F6F2] dark:bg-[#161614] border border-[#D6D3C9] dark:border-[#36342F] hover:border-[#1C1B18]/40 dark:hover:border-[#F2F0EA]/45';
          }

          return (
            <button
              key={index}
              type="button"
              disabled={!isClickable}
              onClick={() => onCellClick(index)}
              aria-label={`Row ${row}, Column ${col}, ${stateDesc}`}
              className={`group relative flex items-center justify-center w-full h-full min-w-[48px] min-h-[48px] transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1B18] dark:focus-visible:ring-[#F2F0EA] ${
                isFour ? 'rounded-lg p-1.5 sm:p-2' : 'rounded-xl p-2 sm:p-2.5'
              } ${cellBorderClass} ${isGliding ? 'z-20' : ''} ${
                isClickable ? 'cursor-pointer' : 'cursor-default'
              }`}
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

              {/* Last-position ghost imprint when the previous move vacated this square */}
              {showGhostImprint && lastMove && (
                <span
                  key={`ghost-${moveCount}`}
                  aria-hidden="true"
                  className={`animate-ghost-in pointer-events-none absolute ${
                    isFour ? 'inset-1.5 sm:inset-2' : 'inset-2 sm:inset-2.5'
                  } rounded-full flex items-center justify-center border-2 border-dashed ${
                    lastMove.player === 'X'
                      ? 'border-[#B8432E]/25 dark:border-[#E67663]/30 bg-[#B8432E]/[0.07] dark:bg-[#E67663]/[0.09] text-[#B8432E]/25 dark:text-[#E67663]/30'
                      : 'border-[#1F5E6B]/25 dark:border-[#5AB2C2]/30 bg-[#1F5E6B]/[0.07] dark:bg-[#5AB2C2]/[0.09] text-[#1F5E6B]/25 dark:text-[#5AB2C2]/30'
                  }`}
                >
                  <PieceGlyph player={lastMove.player} />
                </span>
              )}

              {/* Subtle center dot for valid Phase 2 empty destinations or Phase 1 placement */}
              {isMoveTarget && (
                <span
                  className={`relative z-10 ${isFour ? 'w-2 h-2' : 'w-2.5 h-2.5'} rounded-full transition-transform duration-150 ease-out group-hover:scale-125`}
                  style={{ backgroundColor: activeColor, opacity: 0.5 }}
                />
              )}
              {isPlacementTarget && (
                <span className="relative z-10 w-1.5 h-1.5 rounded-full bg-[#1C1B18]/15 dark:bg-[#F2F0EA]/18 group-hover:bg-[#1C1B18]/35 dark:group-hover:bg-[#F2F0EA]/40 transition-colors duration-150 ease-out" />
              )}

              {/* Winning cell halo */}
              {isWinningCell && cell !== null && (
                <span
                  aria-hidden="true"
                  className={`animate-win-halo pointer-events-none absolute ${
                    isFour ? 'inset-1 sm:inset-1.5' : 'inset-1.5 sm:inset-2'
                  } rounded-full ${
                    cell === 'X'
                      ? 'bg-[#B8432E]/35 dark:bg-[#E67663]/35'
                      : 'bg-[#1F5E6B]/35 dark:bg-[#5AB2C2]/35'
                  }`}
                />
              )}

              {/* Placed Piece with GPU-composited motion wrapper */}
              {cell !== null && (
                <span
                  key={motionKey}
                  style={motionStyle}
                  className={`w-full h-full flex items-center justify-center ${motionClass}`}
                >
                  <span
                    className={`relative flex items-center justify-center w-full h-full rounded-full transition-[transform,opacity] duration-150 ease-out text-[#F7F6F2] dark:text-[#161614] ${
                      cell === 'X'
                        ? 'bg-[#B8432E] dark:bg-[#E67663]'
                        : 'bg-[#1F5E6B] dark:bg-[#5AB2C2]'
                    } ${ringClass} ${opacityClass}`}
                  >
                    <PieceGlyph player={cell} />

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
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
