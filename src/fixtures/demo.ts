import { rectCentre, toolbarItem, type ToolbarItemId } from '../board/toolbarLayout';
import type { Vec2 } from '../input/types';
import { ScenarioBuilder, type Scenario } from './scenario';

/**
 * The scripted demo shown to visitors without a webcam (`?demo`).
 *
 * It is SYNTHETIC: a parametric hand driven along authored paths with realistic noise, timing
 * and pinch transitions. It goes through the real pipeline (mapping → 1€ filter → state
 * machine → air clicks), but it isn't a recording of a person, and the UI says so. Replace it
 * with a real recording made with the in-app recorder (see README).
 */

function circle(c: Vec2, r: number, n = 28, start = -Math.PI / 2): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (i / n) * Math.PI * 2;
    pts.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return pts;
}

function wave(x0: number, x1: number, y: number, amp: number, periods: number, n = 40): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push({ x: x0 + (x1 - x0) * t, y: y + Math.sin(t * periods * Math.PI * 2) * amp });
  }
  return pts;
}

function clickButton(b: ScenarioBuilder, id: ToolbarItemId): ScenarioBuilder {
  const c = rectCentre(toolbarItem(id).rect);
  return b.moveTo(c, 550).hold(150).pinchTo(1, 120).hold(120).pinchTo(0, 120).hold(120);
}

export function buildDemoScenario(seed = 42): Scenario {
  const b = new ScenarioBuilder({ seed });
  b.at({ x: 1200, y: 700 }).setPinch(0).hold(300).wander(900, 30);

  // A house, in the default ink colour.
  b.stroke(
    [
      { x: 760, y: 470 },
      { x: 760, y: 760 },
      { x: 1100, y: 760 },
      { x: 1100, y: 470 },
      { x: 760, y: 470 },
    ],
    { speed: 650 },
  );
  b.stroke(
    [
      { x: 720, y: 490 },
      { x: 930, y: 320 },
      { x: 1140, y: 490 },
    ],
    { speed: 600 },
  );
  b.stroke(
    [
      { x: 890, y: 760 },
      { x: 890, y: 630 },
      { x: 970, y: 630 },
      { x: 970, y: 760 },
    ],
    { speed: 500 },
  );

  // A sun: air-click orange, then draw. (Kept clear of the camera preview, top right.)
  clickButton(b, 'color:#ea580c');
  b.stroke(circle({ x: 1290, y: 280 }, 85), { speed: 700 });
  for (const a of [0.15, 0.55, 0.95, 1.35]) {
    const dir = { x: Math.cos(a * Math.PI - 0.3), y: -Math.sin(a * Math.PI - 0.3) };
    b.stroke(
      [
        { x: 1290 + dir.x * 120, y: 280 + dir.y * 120 },
        { x: 1290 + dir.x * 175, y: 280 + dir.y * 175 },
      ],
      { speed: 500 },
    );
  }

  // Grass: air-click green, then a wavy line.
  clickButton(b, 'color:#16a34a');
  b.stroke(wave(520, 1380, 810, 14, 5), { speed: 900 });

  // A greeting in blue.
  clickButton(b, 'color:#2563eb');
  b.stroke([
    { x: 300, y: 300 },
    { x: 300, y: 480 },
  ]);
  b.stroke([
    { x: 300, y: 400 },
    { x: 330, y: 365 },
    { x: 370, y: 365 },
    { x: 395, y: 400 },
    { x: 395, y: 480 },
  ]);
  b.stroke([
    { x: 460, y: 380 },
    { x: 460, y: 480 },
  ]);
  b.stroke([{ x: 460, y: 330 }], { speed: 400 });

  b.moveTo({ x: 1200, y: 620 }, 700).wander(800, 25);
  return b.build();
}
