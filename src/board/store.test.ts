import { describe, expect, test, vi } from 'vitest';
import { History } from './history';
import { BoardStore, ERASER_RADIUS } from './store';
import { PALETTE, SIZES } from './toolbarLayout';

function draw(store: BoardStore, pts: [number, number][]) {
  const [first, ...rest] = pts;
  store.begin({ x: first![0], y: first![1] });
  for (const [x, y] of rest) store.extend({ x, y });
  store.end();
}

describe('History', () => {
  test('push / undo / redo', () => {
    const h = new History(0);
    h.push(1);
    h.push(2);
    expect(h.present).toBe(2);
    expect(h.undo()).toBe(true);
    expect(h.present).toBe(1);
    expect(h.redo()).toBe(true);
    expect(h.present).toBe(2);
    expect(h.redo()).toBe(false);
  });

  test('a new push clears the redo stack', () => {
    const h = new History('a');
    h.push('b');
    h.undo();
    h.push('c');
    expect(h.canRedo).toBe(false);
    expect(h.present).toBe('c');
  });

  test('keeps at most `limit` undo steps', () => {
    const h = new History(0, 3);
    for (let i = 1; i <= 10; i++) h.push(i);
    let undos = 0;
    while (h.undo()) undos++;
    expect(undos).toBe(3);
    expect(h.present).toBe(7);
  });
});

describe('BoardStore drawing', () => {
  test('begin/extend/end commits one stroke with the current colour and width', () => {
    const s = new BoardStore();
    s.setColor(PALETTE[2].value);
    draw(s, [
      [0, 0],
      [10, 0],
      [20, 5],
    ]);
    const snap = s.getSnapshot();
    expect(snap.strokes).toHaveLength(1);
    expect(snap.strokes[0]).toMatchObject({ color: PALETTE[2].value, width: SIZES[1] });
    expect(snap.strokes[0]!.points).toEqual([0, 0, 10, 0, 20, 5]);
    expect(snap.canUndo).toBe(true);
  });

  test('drops points closer than the minimum spacing', () => {
    const s = new BoardStore();
    draw(s, [
      [0, 0],
      [0.5, 0],
      [1, 0.2],
      [10, 0],
    ]);
    expect(s.getSnapshot().strokes[0]!.points).toEqual([0, 0, 10, 0]);
  });

  test('the live stroke is visible before it is committed and notifies nobody', () => {
    const s = new BoardStore();
    const listener = vi.fn();
    s.subscribe(listener);
    s.begin({ x: 1, y: 1 });
    s.extend({ x: 50, y: 50 });
    expect(s.liveStroke?.points).toEqual([1, 1, 50, 50]);
    expect(listener).not.toHaveBeenCalled();
    s.end();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(s.liveStroke).toBeNull();
  });

  test('cancel abandons the gesture without a history entry', () => {
    const s = new BoardStore();
    s.begin({ x: 1, y: 1 });
    s.extend({ x: 50, y: 50 });
    s.cancel();
    s.end();
    expect(s.getSnapshot().strokes).toHaveLength(0);
    expect(s.getSnapshot().canUndo).toBe(false);
  });

  test('snapshots are immutable and change identity on every change', () => {
    const s = new BoardStore();
    const a = s.getSnapshot();
    draw(s, [
      [0, 0],
      [10, 10],
    ]);
    const b = s.getSnapshot();
    expect(b).not.toBe(a);
    expect(a.strokes).toHaveLength(0);
    expect(b.version).toBeGreaterThan(a.version);
  });
});

describe('BoardStore eraser', () => {
  function threeStrokes() {
    const s = new BoardStore();
    draw(s, [
      [100, 100],
      [300, 100],
    ]);
    draw(s, [
      [100, 300],
      [300, 300],
    ]);
    draw(s, [
      [100, 500],
      [300, 500],
    ]);
    return s;
  }

  test('removes every stroke the eraser path touches, as one undoable step', () => {
    const s = threeStrokes();
    s.setTool('eraser');
    draw(s, [
      [200, 50],
      [200, 350],
    ]);
    expect(s.getSnapshot().strokes.map((x) => x.points[1])).toEqual([500]);
    s.undo();
    expect(s.getSnapshot().strokes).toHaveLength(3);
  });

  test('hides touched strokes while erasing, before committing', () => {
    const s = threeStrokes();
    s.setTool('eraser');
    s.begin({ x: 200, y: 90 });
    expect(s.hiddenStrokes.size).toBe(1);
    expect(s.getSnapshot().strokes).toHaveLength(3);
    s.end();
    expect(s.getSnapshot().strokes).toHaveLength(2);
    expect(s.hiddenStrokes.size).toBe(0);
  });

  test('accounts for the eraser radius and the stroke width', () => {
    const s = new BoardStore();
    s.setSizeIndex(2); // widest pen
    draw(s, [
      [0, 0],
      [100, 0],
    ]);
    s.setTool('eraser');
    const reach = ERASER_RADIUS + SIZES[2] / 2;
    draw(s, [[50, reach + 1]]);
    expect(s.getSnapshot().strokes).toHaveLength(1);
    draw(s, [[50, reach - 1]]);
    expect(s.getSnapshot().strokes).toHaveLength(0);
  });

  test('an eraser pass that touches nothing adds no history entry', () => {
    const s = threeStrokes();
    s.setTool('eraser');
    draw(s, [
      [800, 800],
      [900, 900],
    ]);
    s.undo();
    expect(s.getSnapshot().strokes).toHaveLength(2);
  });
});

describe('BoardStore history and tools', () => {
  test('clear is undoable and a no-op on an empty board', () => {
    const s = new BoardStore();
    s.clear();
    expect(s.getSnapshot().canUndo).toBe(false);
    draw(s, [
      [0, 0],
      [10, 10],
    ]);
    s.clear();
    expect(s.getSnapshot().strokes).toHaveLength(0);
    s.undo();
    expect(s.getSnapshot().strokes).toHaveLength(1);
  });

  test('toolbar activation routes to the right action', () => {
    const onSave = vi.fn();
    const s = new BoardStore({ onSave });
    s.activate('eraser');
    expect(s.getSnapshot().tool).toBe('eraser');
    s.activate(`color:${PALETTE[1].value}`);
    expect(s.getSnapshot()).toMatchObject({ tool: 'pen', color: PALETTE[1].value });
    s.activate('size');
    expect(s.getSnapshot().sizeIndex).toBe(2);
    s.activate('size');
    expect(s.getSnapshot().sizeIndex).toBe(0);
    s.activate('save');
    expect(onSave).toHaveBeenCalledTimes(1);
    draw(s, [
      [0, 0],
      [10, 10],
    ]);
    s.activate('undo');
    expect(s.getSnapshot().strokes).toHaveLength(0);
    s.activate('redo');
    expect(s.getSnapshot().strokes).toHaveLength(1);
    s.activate('clear');
    expect(s.getSnapshot().strokes).toHaveLength(0);
  });

  test('switching tools mid-stroke abandons the stroke', () => {
    const s = new BoardStore();
    s.begin({ x: 0, y: 0 });
    s.extend({ x: 40, y: 40 });
    s.setTool('eraser');
    s.end();
    expect(s.getSnapshot().strokes).toHaveLength(0);
  });

  test('size index is clamped', () => {
    const s = new BoardStore();
    s.setSizeIndex(-4);
    expect(s.getSnapshot().sizeIndex).toBe(0);
    s.setSizeIndex(99);
    expect(s.getSnapshot().sizeIndex).toBe(SIZES.length - 1);
  });
});
