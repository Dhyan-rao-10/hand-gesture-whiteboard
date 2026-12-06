import { DEFAULT_PIPELINE, type PipelineConfig } from './config';
import { pinchRatio, pointerPoint, primaryHand } from './geometry';
import {
  GestureMachine,
  type GestureEvent,
  type GesturePhase,
  type GestureStateKind,
} from './gestureMachine';
import { cameraToBoard, clampToBoard } from './mapping';
import { OneEuroFilter2D } from './oneEuro';
import type { HandFrame, HandObservation, Vec2 } from './types';

export interface PipelineOutput {
  t: number;
  present: boolean;
  phase: GesturePhase;
  state: GestureStateKind;
  /** Filtered pointer in board units, clamped to the board. Null when no hand is visible. */
  pointer: Vec2 | null;
  /** Unfiltered pointer in board units (for the debug overlay and benchmarks). */
  rawPointer: Vec2 | null;
  pinch: number | null;
  hand: HandObservation | null;
  events: GestureEvent[];
}

/**
 * The whole input pipeline for one frame:
 * hand selection → pointer point → camera-to-board mapping → 1€ filter → pinch ratio →
 * gesture state machine. It is stateful (filter and machine) but pure with respect to its
 * inputs, so a recorded or synthetic frame sequence always produces the same events.
 */
export class GesturePipeline {
  private config: PipelineConfig;
  private readonly filter: OneEuroFilter2D;
  private readonly machine: GestureMachine;
  private lastPointer: Vec2 | null = null;

  constructor(config: PipelineConfig = DEFAULT_PIPELINE) {
    this.config = config;
    this.filter = new OneEuroFilter2D(config.filter);
    this.machine = new GestureMachine(config.gesture);
  }

  get settings(): PipelineConfig {
    return this.config;
  }

  configure(patch: Partial<PipelineConfig>): void {
    this.config = { ...this.config, ...patch };
    if (patch.filter) this.filter.setParams(patch.filter);
    if (patch.gesture) this.machine.setConfig(patch.gesture);
    if (patch.roi || patch.board) this.filter.reset();
  }

  /** Ends any active stroke and clears filter state. */
  reset(t: number): GestureEvent[] {
    this.filter.reset();
    this.lastPointer = null;
    return this.machine.reset(t);
  }

  process(frame: HandFrame): PipelineOutput {
    const { t } = frame;
    const hand = primaryHand(frame.hands);

    if (!hand) {
      const events = this.machine.update({
        t,
        present: false,
        pinch: Number.POSITIVE_INFINITY,
        point: this.lastPointer ?? { x: 0, y: 0 },
      });
      return {
        t,
        present: false,
        phase: this.machine.phase,
        state: this.machine.stateKind,
        pointer: null,
        rawPointer: null,
        pinch: null,
        hand: null,
        events,
      };
    }

    const { board, roi } = this.config;
    const frameAspect = frame.width / frame.height;
    const raw = cameraToBoard(pointerPoint(hand), { frameAspect, board, roi });
    // Filter before clamping, so motion near the edges is still filtered linearly.
    const filtered = this.filter.filter(raw.x, raw.y, t);
    const pointer = clampToBoard(filtered, board);
    const pinch = pinchRatio(hand, frameAspect);
    this.lastPointer = pointer;

    const events = this.machine.update({ t, present: true, pinch, point: pointer });
    return {
      t,
      present: true,
      phase: this.machine.phase,
      state: this.machine.stateKind,
      pointer,
      rawPointer: raw,
      pinch,
      hand,
      events,
    };
  }
}
