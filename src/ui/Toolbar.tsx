import type { ReactElement } from 'react';
import type { BoardSnapshot } from '../board/store';
import { SIZES, TOOLBAR_ITEMS, type ToolbarItem, type ToolbarItemId } from '../board/toolbarLayout';
import { BOARD } from '../input/config';
import { DownloadIcon, EraserIcon, PenIcon, RedoIcon, TrashIcon, UndoIcon } from './icons';

interface Props {
  snapshot: BoardSnapshot;
  hovered: ToolbarItemId | null;
  pressed: ToolbarItemId | null;
  onActivate: (id: ToolbarItemId) => void;
}

const ICONS: Partial<Record<ToolbarItemId, () => ReactElement>> = {
  pen: PenIcon,
  eraser: EraserIcon,
  undo: UndoIcon,
  redo: RedoIcon,
  clear: TrashIcon,
  save: DownloadIcon,
};

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

function isActive(item: ToolbarItem, s: BoardSnapshot): boolean {
  if (item.id === 'pen' || item.id === 'eraser') return s.tool === item.id;
  if (item.group === 'color') return s.tool === 'pen' && s.color === item.color;
  return false;
}

/**
 * The in-board toolbar. Buttons are positioned from the same board-space layout the air
 * cursor hit-tests against, so the mouse and the hand always agree on where a button is.
 */
export function Toolbar({ snapshot, hovered, pressed, onActivate }: Props) {
  return (
    <div className="toolbar" role="toolbar" aria-label="Drawing tools">
      {TOOLBAR_ITEMS.map((item) => {
        const Icon = ICONS[item.id];
        const disabled =
          (item.id === 'undo' && !snapshot.canUndo) ||
          (item.id === 'redo' && !snapshot.canRedo) ||
          (item.id === 'clear' && snapshot.strokes.length === 0);
        const classes = [
          'tool-button',
          `tool-${item.group}`,
          isActive(item, snapshot) && 'is-active',
          hovered === item.id && 'is-air-hover',
          pressed === item.id && 'is-air-pressed',
        ]
          .filter(Boolean)
          .join(' ');
        const label =
          item.id === 'size'
            ? `Pen size: ${SIZES[snapshot.sizeIndex]} (click to change)`
            : item.label;
        return (
          <button
            key={item.id}
            type="button"
            className={classes}
            title={label}
            aria-label={label}
            aria-pressed={
              item.group === 'tool' || item.group === 'color' ? isActive(item, snapshot) : undefined
            }
            disabled={disabled}
            data-tool={item.id}
            style={{
              left: pct(item.rect.x, BOARD.width),
              top: pct(item.rect.y, BOARD.height),
              width: pct(item.rect.w, BOARD.width),
              height: pct(item.rect.h, BOARD.height),
            }}
            onClick={() => onActivate(item.id)}
          >
            {item.group === 'color' ? (
              <span className="swatch" style={{ background: item.color }} />
            ) : item.id === 'size' ? (
              <span
                className="size-dot"
                style={{
                  width: `${8 + snapshot.sizeIndex * 7}px`,
                  height: `${8 + snapshot.sizeIndex * 7}px`,
                }}
              />
            ) : Icon ? (
              <Icon />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
