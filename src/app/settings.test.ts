import { describe, expect, test } from 'vitest';
import { DEFAULT_PIPELINE } from '../input/config';
import { DEFAULT_ROI } from '../input/mapping';
import {
  DEFAULT_SETTINGS,
  parseSettings,
  SETTINGS_KEY,
  settingsToPipeline,
  SettingsStore,
} from './settings';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

describe('settingsToPipeline', () => {
  test('defaults reproduce the tested pipeline defaults exactly', () => {
    expect(settingsToPipeline(DEFAULT_SETTINGS)).toEqual(DEFAULT_PIPELINE);
  });

  test('sensitivity moves both thresholds and keeps the hysteresis band', () => {
    const light = settingsToPipeline({ ...DEFAULT_SETTINGS, sensitivity: 5 }).gesture;
    const firm = settingsToPipeline({ ...DEFAULT_SETTINGS, sensitivity: 1 }).gesture;
    expect(light.pinchEnter).toBeGreaterThan(DEFAULT_PIPELINE.gesture.pinchEnter);
    expect(firm.pinchEnter).toBeLessThan(DEFAULT_PIPELINE.gesture.pinchEnter);
    for (const g of [light, firm]) expect(g.pinchExit - g.pinchEnter).toBeCloseTo(0.15);
  });

  test('more smoothing = lower 1€ cutoff', () => {
    const cut = (smoothing: number) =>
      settingsToPipeline({ ...DEFAULT_SETTINGS, smoothing }).filter.minCutoff;
    expect(cut(1)).toBeGreaterThan(cut(3));
    expect(cut(5)).toBeLessThan(cut(3));
  });

  test('a calibrated region replaces the default', () => {
    const roi = { cx: 0.4, cy: 0.55, w: 0.5 };
    expect(settingsToPipeline({ ...DEFAULT_SETTINGS, roi }).roi).toEqual(roi);
    expect(settingsToPipeline(DEFAULT_SETTINGS).roi).toEqual(DEFAULT_ROI);
  });
});

describe('parseSettings', () => {
  test('fills in defaults and clamps out-of-range values', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('junk')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ sensitivity: 99, smoothing: -3, worker: 'yes' })).toEqual({
      ...DEFAULT_SETTINGS,
      sensitivity: 5,
      smoothing: 1,
    });
  });

  test('rejects implausible regions', () => {
    expect(parseSettings({ roi: { cx: 2, cy: 0.5, w: 0.5 } }).roi).toBeNull();
    expect(parseSettings({ roi: { cx: 0.5, cy: 0.5, w: 0.01 } }).roi).toBeNull();
    expect(parseSettings({ roi: { cx: 0.5, cy: 0.5 } }).roi).toBeNull();
  });
});

describe('SettingsStore', () => {
  test('persists updates and survives a reload', () => {
    const storage = memoryStorage();
    const a = new SettingsStore(storage);
    a.update({ sensitivity: 4, worker: true });
    const b = new SettingsStore(storage);
    expect(b.get()).toMatchObject({ sensitivity: 4, worker: true });
  });

  test('ignores corrupt storage and notifies subscribers', () => {
    const storage = memoryStorage({ [SETTINGS_KEY]: '{not json' });
    const s = new SettingsStore(storage);
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    let calls = 0;
    s.subscribe(() => calls++);
    s.update({ smoothing: 5 });
    s.reset();
    expect(calls).toBe(2);
    expect(storage.data.has(SETTINGS_KEY)).toBe(false);
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
  });

  test('works without storage', () => {
    const s = new SettingsStore(null);
    s.update({ smoothing: 2 });
    expect(s.get().smoothing).toBe(2);
  });
});
