/** localStorage/sessionStorage that never throws (private mode, quota, blocked cookies). */
const PREFIX = 'knothole:';

function area(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function load<T>(key: string, fallback: T, kind: 'local' | 'session' = 'local'): T {
  try {
    const raw = area(kind)?.getItem(PREFIX + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown, kind: 'local' | 'session' = 'local'): boolean {
  try {
    area(kind)?.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn(`[knothole] could not save "${key}"`, err);
    return false;
  }
}

export function clearAll(): void {
  for (const kind of ['local', 'session'] as const) {
    const s = area(kind);
    if (!s) continue;
    for (const key of Object.keys(s)) if (key.startsWith(PREFIX)) s.removeItem(key);
  }
}
