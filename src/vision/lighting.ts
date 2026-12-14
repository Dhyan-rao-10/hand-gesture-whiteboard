/**
 * A cheap "is the room too dark?" check. Hand tracking degrades quickly in low light, and
 * the failure looks like the app being broken (no hand found), so the UI says why instead.
 *
 * The video is sampled into a tiny canvas about once a second and the mean luma (Rec. 601)
 * is compared against thresholds with hysteresis, so the hint doesn't flicker.
 */

/** Mean luma (0–255) of RGBA pixel data. */
export function meanLuma(rgba: ArrayLike<number>): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    sum += 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
    n++;
  }
  return n ? sum / n : 0;
}

export interface LowLightParams {
  /** Become "low light" below this mean luma… */
  enter: number;
  /** …and leave it above this one. */
  exit: number;
  /** Consecutive samples needed to switch state. */
  samples: number;
}

export const DEFAULT_LOW_LIGHT: LowLightParams = { enter: 45, exit: 60, samples: 2 };

export class LowLightDetector {
  private low = false;
  private streak = 0;

  constructor(private readonly params: LowLightParams = DEFAULT_LOW_LIGHT) {}

  get isLow(): boolean {
    return this.low;
  }

  /** Feeds one luma sample; returns the (possibly updated) state. */
  update(luma: number): boolean {
    const wantsSwitch = this.low ? luma > this.params.exit : luma < this.params.enter;
    this.streak = wantsSwitch ? this.streak + 1 : 0;
    if (this.streak >= this.params.samples) {
      this.low = !this.low;
      this.streak = 0;
    }
    return this.low;
  }

  reset(): void {
    this.low = false;
    this.streak = 0;
  }
}

/** Samples a video element's brightness through a 32×24 canvas. Returns null if it can't. */
export class LumaSampler {
  private ctx: CanvasRenderingContext2D | null | undefined;

  sample(video: HTMLVideoElement): number | null {
    if (!video.videoWidth) return null;
    if (this.ctx === undefined) {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 24;
      this.ctx = c.getContext('2d', { willReadFrequently: true });
    }
    if (!this.ctx) return null;
    try {
      this.ctx.drawImage(video, 0, 0, 32, 24);
      return meanLuma(this.ctx.getImageData(0, 0, 32, 24).data);
    } catch {
      return null;
    }
  }
}
