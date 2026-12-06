import { DEFAULT_PIPELINE, type PipelineConfig } from '../input/config';
import { DEFAULT_ROI, type Roi } from '../input/mapping';

/**
 * User settings, persisted in localStorage. Only a few, deliberately: each maps onto one
 * well-understood pipeline parameter, so a setting can't put the gesture engine into a state
 * the tests don't cover.
 */
export interface Settings {
  /** 1 = needs a firm pinch … 5 = a light pinch is enough. 3 is the tested default. */
  sensitivity: number;
  /** 1 = most responsive … 5 = steadiest line. 3 is the benchmarked default. */
  smoothing: number;
  /** Run hand tracking in a Web Worker (experimental; takes effect on the next camera start). */
  worker: boolean;
  /** A calibrated region of interest, or null for the default. */
  roi: Roi | null;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 3,
  smoothing: 3,
  worker: false,
  roi: null,
};

export const LEVELS = [1, 2, 3, 4, 5] as const;

/** Pinch thresholds per sensitivity level. The hysteresis band (exit − enter) stays 0.15. */
const PINCH_ENTER = [0.22, 0.26, 0.3, 0.34, 0.38] as const;
const PINCH_EXIT = [0.37, 0.41, 0.45, 0.49, 0.53] as const;
/** 1€ minCutoff (Hz) per smoothing level; level 3 is the benchmarked default (0.5). */
const MIN_CUTOFF = [1.5, 0.9, 0.5, 0.3, 0.18] as const;

const level = (v: number) => Math.min(5, Math.max(1, Math.round(v)));

/** Applies settings on top of a base pipeline config. Pure; unit-tested. */
export function settingsToPipeline(
  s: Settings,
  base: PipelineConfig = DEFAULT_PIPELINE,
): PipelineConfig {
  const i = level(s.sensitivity) - 1;
  return {
    ...base,
    gesture: { ...base.gesture, pinchEnter: PINCH_ENTER[i]!, pinchExit: PINCH_EXIT[i]! },
    filter: { ...base.filter, minCutoff: MIN_CUTOFF[level(s.smoothing) - 1]! },
    roi: s.roi ?? DEFAULT_ROI,
  };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseRoi(v: unknown): Roi | null {
  const r = v as Partial<Roi> | null;
  if (!r || !isNum(r.cx) || !isNum(r.cy) || !isNum(r.w)) return null;
  if (r.cx < 0 || r.cx > 1 || r.cy < 0 || r.cy > 1 || r.w < 0.1 || r.w > 1) return null;
  return { cx: r.cx, cy: r.cy, w: r.w };
}

/** Reads settings defensively: anything malformed falls back to its default. */
export function parseSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    sensitivity: isNum(r.sensitivity) ? level(r.sensitivity) : DEFAULT_SETTINGS.sensitivity,
    smoothing: isNum(r.smoothing) ? level(r.smoothing) : DEFAULT_SETTINGS.smoothing,
    worker: typeof r.worker === 'boolean' ? r.worker : DEFAULT_SETTINGS.worker,
    roi: parseRoi(r.roi),
  };
}

export const SETTINGS_KEY = 'hand-gesture-whiteboard:settings:v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // e.g. blocked third-party storage
  }
}

function readJson(storage: StorageLike | null): unknown {
  try {
    const text = storage?.getItem(SETTINGS_KEY);
    return text ? JSON.parse(text) : null;
  } catch {
    return null; // corrupt or unreadable: fall back to defaults
  }
}

export class SettingsStore {
  private value: Settings;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: StorageLike | null = defaultStorage()) {
    this.value = parseSettings(readJson(storage));
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  get = (): Settings => this.value;

  update(patch: Partial<Settings>): void {
    this.value = parseSettings({ ...this.value, ...patch });
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      // Storage full or blocked: settings still apply for this session.
    }
    for (const l of this.listeners) l();
  }

  reset(): void {
    try {
      this.storage?.removeItem(SETTINGS_KEY);
    } catch {
      // ignore
    }
    this.value = DEFAULT_SETTINGS;
    for (const l of this.listeners) l();
  }
}
