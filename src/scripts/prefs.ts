// User preferences stored on the device (no accounts in the MVP).

export interface Prefs {
  /** Show national news with regional impact. On by default. */
  nacional: boolean;
  /** Also notify Alto events (Crítico is always on). Off by default. */
  alto: boolean;
}

const KEY = 'zs:prefs';
const DEFAULTS: Prefs = { nacional: true, alto: false };

export function getPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setPrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...getPrefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode): the choice lasts only for this page.
  }
  return next;
}
