import type { BoardSize, Vec2 } from '../input/types';
import { strokePath, tracePath } from './path';
import { ERASER_RADIUS, type Tool } from './store';
import type { Stroke } from './stroke';

export interface CursorView {
  point: Vec2;
  /** 'pressing' = pinch held (drawing / pressing a button). */
  phase: 'hover' | 'pressing';
  tool: Tool;
  color: string;
  width: number;
}

export interface LiveStrokeView {
  points: readonly number[];
  color: string;
  width: number;
}

type Ctx = CanvasRenderingContext2D;

function drawStroke(ctx: Ctx, s: { points: readonly number[]; color: string; width: number }) {
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  tracePath(ctx, strokePath(s.points));
  ctx.stroke();
}

/**
 * Canvas 2D renderer with two layers:
 * - **ink**: committed strokes. Redrawn in full only when the document changes non-additively
 *   (undo, erase, clear, resize); a newly appended stroke is drawn incrementally.
 * - **live**: the stroke in progress plus the cursor, cleared and redrawn each frame.
 *
 * Everything is drawn in board units through one transform, so a window resize just changes
 * the scale and re-renders from the vector model. Nothing is lost (the original app wiped the
 * drawing on resize).
 */
export class BoardRenderer {
  private readonly ink: Ctx | null;
  private readonly live: Ctx | null;
  private scale = 1;
  private dpr = 1;
  private drawn: readonly Stroke[] | null = null;
  private drawnHidden: ReadonlySet<string> | null = null;

  constructor(
    private readonly inkCanvas: HTMLCanvasElement,
    private readonly liveCanvas: HTMLCanvasElement,
    private readonly board: BoardSize,
  ) {
    this.ink = inkCanvas.getContext('2d');
    this.live = liveCanvas.getContext('2d');
  }

  /** Sets the on-screen size (CSS pixels) and device pixel ratio, then forces a full redraw. */
  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.dpr = dpr;
    this.scale = (cssWidth / this.board.width) * dpr;
    for (const c of [this.inkCanvas, this.liveCanvas]) {
      c.width = Math.max(1, Math.round(cssWidth * dpr));
      c.height = Math.max(1, Math.round(cssHeight * dpr));
    }
    this.drawn = null;
  }

  private prepare(ctx: Ctx, canvas: HTMLCanvasElement): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  /** Draws committed strokes, incrementally when possible. */
  renderInk(strokes: readonly Stroke[], hidden: ReadonlySet<string>): void {
    const ctx = this.ink;
    if (!ctx) return;
    const prev = this.drawn;
    const sameHidden = setsEqual(this.drawnHidden, hidden);
    if (prev === strokes && sameHidden) return;
    const appendedOne =
      prev !== null &&
      sameHidden &&
      hidden.size === 0 &&
      strokes.length === prev.length + 1 &&
      (prev.length === 0 || strokes[prev.length - 1] === prev[prev.length - 1]);

    if (appendedOne) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawStroke(ctx, strokes[strokes.length - 1]!);
    } else {
      this.prepare(ctx, this.inkCanvas);
      for (const s of strokes) {
        if (!hidden.has(s.id)) drawStroke(ctx, s);
      }
    }
    this.drawn = strokes;
    this.drawnHidden = hidden.size === 0 ? EMPTY : new Set(hidden);
  }

  /** Forces the next renderInk call to redraw (e.g. the pending-erase set changed in place). */
  invalidateInk(): void {
    this.drawn = null;
  }

  renderLive(stroke: LiveStrokeView | null, cursor: CursorView | null): void {
    const ctx = this.live;
    if (!ctx) return;
    this.prepare(ctx, this.liveCanvas);
    if (stroke) drawStroke(ctx, stroke);
    if (cursor) this.drawCursor(ctx, cursor);
  }

  private drawCursor(ctx: Ctx, c: CursorView): void {
    const { x, y } = c.point;
    const px = 1 / (this.scale / this.dpr); // one CSS pixel in board units
    if (c.tool === 'eraser') {
      ctx.beginPath();
      ctx.arc(x, y, ERASER_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle =
        c.phase === 'pressing' ? 'rgba(239, 68, 68, 0.18)' : 'rgba(100, 116, 139, 0.12)';
      ctx.fill();
      ctx.lineWidth = 2 * px;
      ctx.strokeStyle = c.phase === 'pressing' ? '#ef4444' : '#64748b';
      ctx.stroke();
      return;
    }
    // Pen: an outer ring that tightens while pinching, plus a dot showing the nib size.
    const ring = c.phase === 'pressing' ? Math.max(c.width, 10) : 22;
    ctx.beginPath();
    ctx.arc(x, y, ring, 0, Math.PI * 2);
    ctx.lineWidth = 2.5 * px;
    ctx.strokeStyle = c.phase === 'pressing' ? c.color : 'rgba(15, 23, 42, 0.55)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, Math.max(c.width / 2, 2.5 * px), 0, Math.PI * 2);
    ctx.fillStyle = c.color;
    ctx.fill();
  }
}

const EMPTY: ReadonlySet<string> = new Set();

function setsEqual(a: ReadonlySet<string> | null, b: ReadonlySet<string>): boolean {
  if (!a || a.size !== b.size) return false;
  for (const v of b) if (!a.has(v)) return false;
  return true;
}
