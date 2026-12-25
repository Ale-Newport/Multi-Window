import { load, save } from '../core/store';

export interface Settings {
  volume: number;
  muted: boolean;
  motion: 'auto' | 'reduce' | 'full';
  quality: 'auto' | 'low' | 'high';
  relaxed: boolean;
  /** Drag windows around on a map instead of trusting the browser's reported positions. */
  manual: boolean;
}

export const DEFAULTS: Settings = { volume: 0.7, muted: false, motion: 'auto', quality: 'auto', relaxed: false, manual: false };

export function loadSettings(): Settings {
  const s = { ...DEFAULTS, ...load<Partial<Settings>>('settings', {}) };
  if (!Number.isFinite(s.volume)) s.volume = DEFAULTS.volume;
  return s;
}
export const saveSettings = (s: Settings) => save('settings', s);

const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = (s: Settings) => s.motion === 'reduce' || (s.motion === 'auto' && !!query?.matches);
