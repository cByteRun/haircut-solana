import { useSyncExternalStore } from 'react';

/** Light or dark. `public/theme.js` sets the class before the first paint; this module changes it afterwards. */
const key = 'haircut:theme';
const pageColor = { light: '#f5f6f8', dark: '#0d0f14' };
const root = () => document.documentElement;
const listeners = new Set<() => void>();
const saved = () => { try { return localStorage.getItem(key); } catch { return null; } };

function apply(dark: boolean) {
  root().classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? pageColor.dark : pageColor.light);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  // The system setting leads until the reader picks a theme.
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystem = () => { if (!saved()) apply(system.matches); };
  listeners.add(listener);
  system.addEventListener('change', onSystem);
  return () => { listeners.delete(listener); system.removeEventListener('change', onSystem); };
}

export function useTheme() {
  const dark = useSyncExternalStore(subscribe, () => root().classList.contains('dark'), () => false);
  const toggle = () => {
    try { localStorage.setItem(key, dark ? 'light' : 'dark'); } catch { /* the choice lasts until reload */ }
    apply(!dark);
  };
  return { dark, toggle };
}
