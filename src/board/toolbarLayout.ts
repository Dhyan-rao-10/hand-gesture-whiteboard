import { BOARD } from '../input/config';
import type { Vec2 } from '../input/types';

/**
 * The toolbar lives *inside* the board and is laid out in board units. That's what makes the
 * app hands-free: the air cursor (which is mapped onto the board) can reach every button, and
 * hit testing is a pure function of board coordinates (no DOM needed), so fixtures and tests
 * can target buttons exactly.
 *
 * It sits along the bottom edge: reaching down is less tiring than holding an arm up
 * ("gorilla arm").
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const PALETTE = [
  { name: 'Ink', value: '#1f2937' },
  { name: 'Blue', value: '#2563eb' },
  { name: 'Red', value: '#dc2626' },
  { name: 'Green', value: '#16a34a' },
  { name: 'Orange', value: '#ea580c' },
] as const;

/** Pen widths in board units, cycled by the size button. */
export const SIZES = [4, 8, 16] as const;

export type ActionId = 'undo' | 'redo' | 'clear' | 'save';
export type ToolbarItemId = 'pen' | 'eraser' | 'size' | ActionId | `color:${string}`;

export interface ToolbarItem {
  id: ToolbarItemId;
  label: string;
  group: 'tool' | 'color' | 'size' | 'action';
  rect: Rect;
  color?: string;
}

const BUTTON = 72;
const GAP = 12;
const GROUP_GAP = 36;
const BOTTOM_MARGIN = 24;

function layout(): ToolbarItem[] {
  const groups: Omit<ToolbarItem, 'rect'>[][] = [
    [
      { id: 'pen', label: 'Pen', group: 'tool' },
      { id: 'eraser', label: 'Eraser', group: 'tool' },
    ],
    PALETTE.map((c) => ({
      id: `color:${c.value}` as const,
      label: c.name,
      group: 'color' as const,
      color: c.value,
    })),
    [{ id: 'size', label: 'Pen size', group: 'size' }],
    [
      { id: 'undo', label: 'Undo', group: 'action' },
      { id: 'redo', label: 'Redo', group: 'action' },
      { id: 'clear', label: 'Clear board', group: 'action' },
      { id: 'save', label: 'Save image', group: 'action' },
    ],
  ];
  const count = groups.reduce((n, g) => n + g.length, 0);
  const width = count * BUTTON + (count - groups.length) * GAP + (groups.length - 1) * GROUP_GAP;
  let x = (BOARD.width - width) / 2;
  const y = BOARD.height - BOTTOM_MARGIN - BUTTON;
  const items: ToolbarItem[] = [];
  groups.forEach((g, gi) => {
    if (gi > 0) x += GROUP_GAP - GAP;
    for (const item of g) {
      items.push({ ...item, rect: { x, y, w: BUTTON, h: BUTTON } });
      x += BUTTON + GAP;
    }
  });
  return items;
}

export const TOOLBAR_ITEMS: readonly ToolbarItem[] = layout();

/** The toolbar's overall bounding box in board units. */
export const TOOLBAR_BOUNDS: Rect = (() => {
  const xs = TOOLBAR_ITEMS.map((i) => i.rect.x);
  const first = TOOLBAR_ITEMS[0]!.rect;
  const last = TOOLBAR_ITEMS[TOOLBAR_ITEMS.length - 1]!.rect;
  return { x: Math.min(...xs), y: first.y, w: last.x + last.w - first.x, h: first.h };
})();

export function toolbarItem(id: ToolbarItemId): ToolbarItem {
  const item = TOOLBAR_ITEMS.find((i) => i.id === id);
  if (!item) throw new Error(`Unknown toolbar item ${id}`);
  return item;
}

export function rectCentre(r: Rect): Vec2 {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/**
 * Returns the button under a board-space point. `pad` enlarges every button's hit area
 * (forgiving for a jittery air cursor). It must stay below GAP / 2 so hit areas never overlap.
 */
export function hitTestToolbar(p: Vec2, pad = 5): ToolbarItem | null {
  for (const item of TOOLBAR_ITEMS) {
    const r = item.rect;
    if (p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad) {
      return item;
    }
  }
  return null;
}
