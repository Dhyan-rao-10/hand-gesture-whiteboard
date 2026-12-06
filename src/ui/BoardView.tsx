import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { WhiteboardEngine } from '../app/engine';
import type { BoardSnapshot } from '../board/store';
import { TOOLBAR_BOUNDS, type ToolbarItemId } from '../board/toolbarLayout';
import { BOARD } from '../input/config';
import type { Vec2 } from '../input/types';
import { Toolbar } from './Toolbar';

interface Props {
  engine: WhiteboardEngine;
  snapshot: BoardSnapshot;
  hovered: ToolbarItemId | null;
  pressed: ToolbarItemId | null;
  showPreview: boolean;
  children?: ReactNode;
}

const ASPECT = BOARD.width / BOARD.height;
const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/**
 * The board: a fixed-aspect (16:9) surface, letterboxed into the available space. Resizing
 * rescales the vector drawing instead of wiping it.
 */
export function BoardView({ engine, snapshot, hovered, pressed, showPreview, children }: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const ink = inkRef.current;
    const live = liveRef.current;
    if (!ink || !live) return;
    return engine.attachCanvases(ink, live);
  }, [engine]);

  useEffect(() => {
    engine.attachPreview(showPreview ? previewRef.current : null);
    return () => engine.attachPreview(null);
  }, [engine, showPreview]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const fit = () => {
      const w = frame.clientWidth;
      const h = frame.clientHeight;
      if (!w || !h) return;
      const width = Math.floor(Math.min(w, h * ASPECT));
      const height = Math.floor(width / ASPECT);
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
    };
    fit();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', fit);
      return () => window.removeEventListener('resize', fit);
    }
    const ro = new ResizeObserver(fit);
    ro.observe(frame);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (size.width > 0) engine.resize(size.width, size.height, window.devicePixelRatio || 1);
  }, [engine, size]);

  const toBoard = (e: React.PointerEvent): Vec2 => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * BOARD.width,
      y: ((e.clientY - r.top) / r.height) * BOARD.height,
    };
  };

  return (
    <div className="board-frame" ref={frameRef}>
      <div
        className={`board tool-${snapshot.tool}`}
        style={{ width: size.width, height: size.height }}
        data-testid="board"
      >
        <canvas ref={inkRef} className="layer" aria-hidden="true" />
        <canvas
          ref={liveRef}
          className="layer layer-input"
          aria-label="Drawing surface. Draw with the mouse, a pen, touch, or a hand pinch."
          data-testid="board-surface"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            engine.pointerDown(toBoard(e));
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) engine.pointerMove(toBoard(e));
          }}
          onPointerUp={(e) => engine.pointerUp(toBoard(e))}
          onPointerCancel={() => engine.pointerCancel()}
        />
        <div
          className="toolbar-backdrop"
          style={{
            left: pct(TOOLBAR_BOUNDS.x - 18, BOARD.width),
            top: pct(TOOLBAR_BOUNDS.y - 14, BOARD.height),
            width: pct(TOOLBAR_BOUNDS.w + 36, BOARD.width),
            height: pct(TOOLBAR_BOUNDS.h + 28, BOARD.height),
          }}
        />
        <Toolbar
          snapshot={snapshot}
          hovered={hovered}
          pressed={pressed}
          onActivate={(id) => engine.store.activate(id)}
        />
        <canvas
          ref={previewRef}
          className={`camera-preview${showPreview ? '' : ' is-hidden'}`}
          width={240}
          height={180}
          aria-label="Camera preview with tracked hand"
        />
        {children}
      </div>
    </div>
  );
}
