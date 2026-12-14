import type { GestureEvent, GesturePhase } from '../input/gestureMachine';
import type { Vec2 } from '../input/types';
import type { BoardStore } from './store';
import { hitTestToolbar, type ToolbarItemId } from './toolbarLayout';

export interface AirState {
  pointer: Vec2 | null;
  phase: GesturePhase;
  /** Button under the air cursor (when not drawing). */
  hovered: ToolbarItemId | null;
  /** Button currently held by a pinch. */
  pressed: ToolbarItemId | null;
}

/**
 * Routes gesture events either to a toolbar button ("air click") or to the board (drawing).
 *
 * A pinch that *starts* over a button presses it. Releasing over the same button activates it,
 * like a mouse click; sliding off cancels. A pinch that starts anywhere else draws, even if the
 * stroke later passes over the toolbar, so a long stroke can't trigger buttons by accident.
 */
export class AirController {
  private mode: 'idle' | 'drawing' | 'button' = 'idle';
  private state: AirState = { pointer: null, phase: 'absent', hovered: null, pressed: null };

  constructor(private readonly store: BoardStore) {}

  get air(): AirState {
    return this.state;
  }

  handle(pointer: Vec2 | null, phase: GesturePhase, events: readonly GestureEvent[]): void {
    let pressed = this.state.pressed;
    for (const e of events) {
      if (e.type === 'down') {
        const hit = hitTestToolbar(e.point);
        if (hit) {
          this.mode = 'button';
          pressed = hit.id;
        } else {
          this.mode = 'drawing';
          this.store.begin(e.point);
        }
      } else if (e.type === 'move') {
        if (this.mode === 'drawing') this.store.extend(e.point);
      } else {
        if (this.mode === 'drawing') {
          this.store.end();
        } else if (this.mode === 'button' && pressed && e.reason === 'release') {
          if (hitTestToolbar(e.point)?.id === pressed) this.store.activate(pressed);
        }
        this.mode = 'idle';
        pressed = null;
      }
    }
    const hovered =
      pointer && this.mode !== 'drawing' ? (hitTestToolbar(pointer)?.id ?? null) : null;
    this.state = { pointer, phase, hovered, pressed: this.mode === 'button' ? pressed : null };
  }

  /** Abandons any air interaction (e.g. when the camera stops). */
  reset(): void {
    if (this.mode === 'drawing') this.store.end();
    this.mode = 'idle';
    this.state = { pointer: null, phase: 'absent', hovered: null, pressed: null };
  }
}
