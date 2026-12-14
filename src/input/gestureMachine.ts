import type { GestureConfig } from './config';
import type { Vec2 } from './types';

/**
 * Pinch gesture state machine.
 *
 * It turns a noisy per-frame signal (hand present? pinch ratio, pointer position) into clean
 * pointer events (`down` / `move` / `up`). Each defence against false triggers is explicit:
 *
 * - **Hysteresis:** a pinch starts below `pinchEnter` but only ends above `pinchExit`, so a ratio
 *   hovering near one threshold can't flicker the pen on and off.
 * - **Press debounce:** the pinch must persist for `pressConfirmMs` before a stroke begins, so a
 *   single misdetected frame can't draw a dot. The stroke is anchored where the pinch began.
 * - **Release debounce:** the fingers must stay apart for `releaseConfirmMs` before the stroke
 *   ends, which bridges one or two dropped frames (the original app broke strokes on any dropout).
 * - **Tail trimming:** points seen while a release is pending are buffered. If the release is
 *   confirmed they are discarded, removing the "hook" drawn while the fingers open. If the pinch
 *   resumes, they are flushed as normal moves.
 * - **Loss grace:** if tracking drops mid-stroke, the stroke is held open for `lostGraceMs`.
 *
 *   absent ──hand──▶ hover ──ratio<enter──▶ pressPending ──held──▶ pressed ◀──┐
 *     ▲                ▲  ◀──ratio≥enter───┘                        │  ▲      │ ratio≤exit
 *     │                │                                  ratio>exit│  │      │
 *     │                └────────────confirmed release──── releasePending ─────┘
 *     └──────────grace expired─────── lost ◀──no hand── pressed
 */

export type GesturePhase = 'absent' | 'hover' | 'pressing';

export type GestureEvent =
  | { type: 'down'; t: number; point: Vec2 }
  | { type: 'move'; t: number; point: Vec2 }
  | { type: 'up'; t: number; point: Vec2; reason: 'release' | 'lost' | 'reset' };

export interface GestureInput {
  t: number;
  present: boolean;
  /** Pinch ratio (ignored when `present` is false). */
  pinch: number;
  /** Pointer position in board units (ignored when `present` is false). */
  point: Vec2;
}

type State =
  | { kind: 'absent' }
  | { kind: 'hover' }
  | { kind: 'pressPending'; since: number; anchor: Vec2 }
  | { kind: 'pressed'; last: Vec2 }
  | { kind: 'releasePending'; since: number; last: Vec2; buffered: { t: number; point: Vec2 }[] }
  | { kind: 'lost'; since: number; last: Vec2 };

export type GestureStateKind = State['kind'];

export class GestureMachine {
  private state: State = { kind: 'absent' };
  private config: GestureConfig;

  constructor(config: GestureConfig) {
    this.config = { ...config };
  }

  setConfig(config: GestureConfig): void {
    this.config = { ...config };
  }

  get stateKind(): GestureStateKind {
    return this.state.kind;
  }

  get phase(): GesturePhase {
    switch (this.state.kind) {
      case 'absent':
        return 'absent';
      case 'hover':
      case 'pressPending':
        return 'hover';
      default:
        return 'pressing';
    }
  }

  /** Ends any stroke in progress (e.g. when the input source stops). */
  reset(t: number): GestureEvent[] {
    const s = this.state;
    this.state = { kind: 'absent' };
    if (s.kind === 'pressed' || s.kind === 'releasePending' || s.kind === 'lost') {
      return [{ type: 'up', t, point: s.last, reason: 'reset' }];
    }
    return [];
  }

  update(input: GestureInput): GestureEvent[] {
    const events: GestureEvent[] = [];
    this.step(input, events);
    return events;
  }

  private step(input: GestureInput, out: GestureEvent[]): void {
    const { t, present, pinch, point } = input;
    const c = this.config;
    const s = this.state;

    if (!present) {
      switch (s.kind) {
        case 'pressed':
          this.state = { kind: 'lost', since: t, last: s.last };
          return;
        case 'releasePending':
          // The fingers were already opening when the hand vanished: end the stroke cleanly.
          out.push({ type: 'up', t, point: s.last, reason: 'release' });
          this.state = { kind: 'absent' };
          return;
        case 'lost':
          if (t - s.since >= c.lostGraceMs) {
            out.push({ type: 'up', t, point: s.last, reason: 'lost' });
            this.state = { kind: 'absent' };
          }
          return;
        default:
          this.state = { kind: 'absent' };
          return;
      }
    }

    switch (s.kind) {
      case 'absent':
        this.state = { kind: 'hover' };
        this.step(input, out); // evaluate the new hand immediately
        return;

      case 'hover':
        if (pinch < c.pinchEnter) {
          this.state = { kind: 'pressPending', since: t, anchor: point };
          // A zero confirmation time means "press immediately".
          if (c.pressConfirmMs <= 0) this.step(input, out);
        }
        return;

      case 'pressPending':
        if (pinch >= c.pinchEnter) {
          this.state = { kind: 'hover' };
        } else if (t - s.since >= c.pressConfirmMs) {
          out.push({ type: 'down', t, point: s.anchor });
          if (point.x !== s.anchor.x || point.y !== s.anchor.y) {
            out.push({ type: 'move', t, point });
          }
          this.state = { kind: 'pressed', last: point };
        }
        return;

      case 'pressed':
        if (pinch > c.pinchExit) {
          this.state = { kind: 'releasePending', since: t, last: s.last, buffered: [{ t, point }] };
        } else {
          out.push({ type: 'move', t, point });
          this.state = { kind: 'pressed', last: point };
        }
        return;

      case 'releasePending':
        if (pinch <= c.pinchExit) {
          // False alarm: the pinch resumed. Replay what we held back, then continue.
          for (const b of s.buffered) out.push({ type: 'move', t: b.t, point: b.point });
          out.push({ type: 'move', t, point });
          this.state = { kind: 'pressed', last: point };
        } else if (t - s.since >= c.releaseConfirmMs) {
          // Confirmed release: drop the buffered tail and end where the pinch last held.
          out.push({ type: 'up', t, point: s.last, reason: 'release' });
          this.state = { kind: 'hover' };
        } else {
          s.buffered.push({ t, point });
        }
        return;

      case 'lost':
        if (t - s.since > c.lostGraceMs) {
          out.push({ type: 'up', t, point: s.last, reason: 'lost' });
          this.state = { kind: 'hover' };
          this.step(input, out);
        } else if (pinch <= c.pinchExit) {
          out.push({ type: 'move', t, point });
          this.state = { kind: 'pressed', last: point };
        } else {
          out.push({ type: 'up', t, point: s.last, reason: 'release' });
          this.state = { kind: 'hover' };
        }
        return;
    }
  }
}
