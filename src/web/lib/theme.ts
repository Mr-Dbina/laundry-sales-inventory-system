import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'dark' | 'light' | 'system';
const KEY = 'lt-theme';
const listeners = new Set<() => void>();

const stored = (): ThemeChoice => {
  const v = localStorage.getItem(KEY);
  return v === 'dark' || v === 'light' ? v : 'system';
};
const resolve = (c: ThemeChoice) =>
  c === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : c;

let choice: ThemeChoice = stored();

export function setTheme(c: ThemeChoice) {
  if (c === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, c);
  document.documentElement.setAttribute('data-theme', resolve(c));
  choice = c;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Shared theme state: the sidebar toggle and Settings → Appearance stay in step. */
export function useTheme() {
  const c = useSyncExternalStore(subscribe, () => choice);
  const current = resolve(c);
  return {
    choice: c,
    current,
    set: setTheme,
    toggle: () => setTheme(current === 'dark' ? 'light' : 'dark'),
  };
}
