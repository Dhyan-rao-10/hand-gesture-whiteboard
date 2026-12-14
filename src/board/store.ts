import type { Vec2 } from '../input/types';
import { History } from './history';
import { eraserHitsStroke, makeStroke, type Stroke } from './stroke';
import { PALETTE, SIZES, type ToolbarItemId } from './toolbarLayout';

export type Tool = 'pen' | 'eraser';

/** The slow-changing state React renders from (document + tool settings). */
export interface BoardSnapshot {
  readonly strokes: readonly Stroke[];
  readonly tool: Tool;
  readonly color: string;
  readonly sizeIndex: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Increments on every change; handy for tests and memoisation. */
  readonly version: number;
}

/** Eraser radius in board units. */
export const ERASER_RADIUS = 26;
/** Input points closer than this (board units) to the previous one are dropped. */
const MIN_POINT_SPACING = 1.5;

export interface BoardStoreOptions {
  onSave?: () => void;
  /** Called after Clear removes strokes (so the UI can offer an Undo). */
  onCleared?: (removed: number) => void;
}

/**
 * Owns the drawing document and tool state. All input (mouse, pen, touch, air) arrives
 * through the same begin/extend/end calls, so every input method behaves the same.
 *
 * Two channels are deliberately separate. `subscribe` / `getSnapshot` carry the slow state
 * React needs (strokes committed, tool changed). The live stroke and the pending-erase set
 * change 30–60 times a second and are read directly by the renderer, so React never
 * re-renders per frame.
 */
export class BoardStore {
  private readonly history = new History<readonly Stroke[]>([]);
  private listeners = new Set<() => void>();
  private snapshot: BoardSnapshot;
  private nextId = 1;
  private tool: Tool = 'pen';
  private color: string = PALETTE[0].value;
  private sizeIndex = 1;

  /** Points of the stroke being drawn (flat array), or null. */
  private livePoints: number[] | null = null;
  private lastEraserPoint: Vec2 | null = null;
  private pendingErase = new Set<string>();
  /** Increments whenever live state changes, so the renderer can skip idle frames. */
  liveVersion = 0;

  constructor(private readonly options: BoardStoreOptions = {}) {
    this.snapshot = this.makeSnapshot(0);
  }

  // ---- subscription (useSyncExternalStore-compatible) ---------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): BoardSnapshot => this.snapshot;

  private makeSnapshot(version: number): BoardSnapshot {
    return {
      strokes: this.history.present,
      tool: this.tool,
      color: this.color,
      sizeIndex: this.sizeIndex,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      version,
    };
  }

  private changed(): void {
    this.snapshot = this.makeSnapshot(this.snapshot.version + 1);
    this.liveVersion++;
    for (const l of this.listeners) l();
  }

  // ---- live state for the renderer ----------------------------------------------------------

  get liveStroke(): { points: readonly number[]; color: string; width: number } | null {
    return this.livePoints
      ? { points: this.livePoints, color: this.color, width: this.penWidth }
      : null;
  }

  get hiddenStrokes(): ReadonlySet<string> {
    return this.pendingErase;
  }

  get isActive(): boolean {
    return this.livePoints !== null || this.lastEraserPoint !== null;
  }

  get penWidth(): number {
    return SIZES[this.sizeIndex] ?? SIZES[1];
  }

  // ---- tools --------------------------------------------------------------------------------

  setTool(tool: Tool): void {
    if (this.tool === tool) return;
    this.cancel();
    this.tool = tool;
    this.changed();
  }

  setColor(color: string): void {
    this.color = color;
    this.tool = 'pen';
    this.changed();
  }

  setSizeIndex(i: number): void {
    this.sizeIndex = Math.max(0, Math.min(SIZES.length - 1, i));
    this.changed();
  }

  cycleSize(): void {
    this.setSizeIndex((this.sizeIndex + 1) % SIZES.length);
  }

  /** Applies a toolbar button (shared by mouse clicks and air clicks). */
  activate(id: ToolbarItemId): void {
    if (id === 'pen' || id === 'eraser') this.setTool(id);
    else if (id === 'size') this.cycleSize();
    else if (id === 'undo') this.undo();
    else if (id === 'redo') this.redo();
    else if (id === 'clear') this.clear();
    else if (id === 'save') this.options.onSave?.();
    else if (id.startsWith('color:')) this.setColor(id.slice('color:'.length));
  }

  // ---- input --------------------------------------------------------------------------------

  begin(p: Vec2): void {
    this.cancel();
    if (this.tool === 'pen') {
      this.livePoints = [p.x, p.y];
    } else {
      this.lastEraserPoint = p;
      this.eraseSegment(p, p);
    }
    this.liveVersion++;
  }

  extend(p: Vec2): void {
    if (this.livePoints) {
      const n = this.livePoints.length;
      const dx = p.x - this.livePoints[n - 2]!;
      const dy = p.y - this.livePoints[n - 1]!;
      if (dx * dx + dy * dy < MIN_POINT_SPACING * MIN_POINT_SPACING) return;
      this.livePoints.push(p.x, p.y);
      this.liveVersion++;
    } else if (this.lastEraserPoint) {
      this.eraseSegment(this.lastEraserPoint, p);
      this.lastEraserPoint = p;
      this.liveVersion++;
    }
  }

  /** Ends the current stroke or erase gesture, committing it as one undoable step. */
  end(p?: Vec2): void {
    if (p) this.extend(p);
    if (this.livePoints) {
      const stroke = makeStroke(`s${this.nextId++}`, this.color, this.penWidth, this.livePoints);
      this.livePoints = null;
      this.history.push([...this.history.present, stroke]);
      this.changed();
    } else if (this.lastEraserPoint) {
      this.lastEraserPoint = null;
      if (this.pendingErase.size > 0) {
        const erased = this.pendingErase;
        this.pendingErase = new Set();
        this.history.push(this.history.present.filter((s) => !erased.has(s.id)));
        this.changed();
      } else {
        this.liveVersion++;
      }
    }
  }

  /** Abandons the current gesture without committing anything. */
  cancel(): void {
    if (!this.isActive && this.pendingErase.size === 0) return;
    this.livePoints = null;
    this.lastEraserPoint = null;
    this.pendingErase = new Set();
    this.liveVersion++;
  }

  private eraseSegment(a: Vec2, b: Vec2): void {
    for (const s of this.history.present) {
      if (!this.pendingErase.has(s.id) && eraserHitsStroke(a, b, ERASER_RADIUS, s)) {
        this.pendingErase.add(s.id);
      }
    }
  }

  // ---- history ------------------------------------------------------------------------------

  undo(): void {
    this.cancel();
    if (this.history.undo()) this.changed();
  }

  redo(): void {
    this.cancel();
    if (this.history.redo()) this.changed();
  }

  /** Clears the board as a single undoable step. */
  clear(): void {
    this.cancel();
    const removed = this.history.present.length;
    if (removed === 0) return;
    this.history.push([]);
    this.changed();
    this.options.onCleared?.(removed);
  }
}
