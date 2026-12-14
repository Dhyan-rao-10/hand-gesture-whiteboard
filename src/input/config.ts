import { DEFAULT_ONE_EURO, type OneEuroParams } from './oneEuro';
import { DEFAULT_ROI, type Roi } from './mapping';
import type { BoardSize } from './types';

/**
 * Tunable thresholds of the gesture state machine.
 *
 * NOTE: the defaults come from hand geometry and synthetic fixtures, not real recordings
 * (no webcam was available when they were chosen). Re-tune them on recorded sessions; see
 * PLAN.md › Decisions for me.
 */
export interface GestureConfig {
  /** A pinch *starts* when the pinch ratio drops below this. */
  pinchEnter: number;
  /** A pinch *ends* only when the ratio rises above this (hysteresis band = enter..exit). */
  pinchExit: number;
  /** The ratio must stay below `pinchEnter` this long before a stroke starts (rejects blips). */
  pressConfirmMs: number;
  /** The ratio must stay above `pinchExit` this long before a stroke ends (bridges dropouts). */
  releaseConfirmMs: number;
  /** If tracking is lost mid-stroke, wait this long for the hand to come back before ending it. */
  lostGraceMs: number;
}

export const DEFAULT_GESTURE: GestureConfig = {
  pinchEnter: 0.3,
  pinchExit: 0.45,
  pressConfirmMs: 30,
  releaseConfirmMs: 80,
  lostGraceMs: 200,
};

/** The logical board: a fixed 16:9 space that is letterboxed into the window. */
export const BOARD: BoardSize = { width: 1920, height: 1080 };

export interface PipelineConfig {
  gesture: GestureConfig;
  filter: OneEuroParams;
  roi: Roi;
  board: BoardSize;
}

export const DEFAULT_PIPELINE: PipelineConfig = {
  gesture: DEFAULT_GESTURE,
  filter: DEFAULT_ONE_EURO,
  roi: DEFAULT_ROI,
  board: BOARD,
};
