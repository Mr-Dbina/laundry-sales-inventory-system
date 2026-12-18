import { useSyncExternalStore } from 'react';

// Online when the browser says so and the last request reached the server.
let online = typeof navigator === 'undefined' ? true : navigator.onLine;
const listeners = new Set<() => void>();

export function setOnline(value: boolean) {
  if (value === online) return;
  online = value;
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => setOnline(true));
  window.addEventListener('offline', () => setOnline(false));
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useOnline = () => useSyncExternalStore(subscribe, () => online);
