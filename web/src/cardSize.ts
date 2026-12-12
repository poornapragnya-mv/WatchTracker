// Poster card size, shared by every grid. Changed with the − / + buttons or a two-finger
// pinch on the page (pinch out = bigger cards, fewer per row; pinch in = smaller, more per row).
import { useSyncExternalStore } from 'react';

export const SIZES = [64, 78, 92, 105, 125, 150, 180, 220];
const KEY = 'wt.cardSize';
const listeners = new Set<() => void>();

function read(): number | null {
  try {
    const v = localStorage.getItem(KEY);
    return v == null ? null : Math.max(0, Math.min(SIZES.length - 1, Number(v)));
  } catch {
    return null;
  }
}

let current: number | null = read();

function apply() {
  const root = document.documentElement.style;
  if (current == null) root.removeProperty('--card-min');
  else root.setProperty('--card-min', `${SIZES[current]}px`);
}
apply();

// Default size when nothing is saved: matches the CSS defaults (105px phone, 150px desktop).
const fallback = () => SIZES.indexOf(window.matchMedia('(max-width: 760px)').matches ? 105 : 150);

export function stepCardSize(delta: number) {
  const base = current ?? fallback();
  const next = Math.max(0, Math.min(SIZES.length - 1, base + delta));
  if (next === current) return;
  current = next;
  try {
    localStorage.setItem(KEY, String(next));
  } catch {
    /* private mode: size just isn't remembered */
  }
  apply();
  listeners.forEach((l) => l());
}

export function useCardSize() {
  const idx = useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => current ?? fallback(),
  );
  return { idx, smallest: idx === 0, largest: idx === SIZES.length - 1 };
}

/** Two-finger pinch anywhere on `el` changes the card size instead of zooming the page. */
export function attachPinch(el: HTMLElement) {
  let start = 0;
  const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  const onStart = (e: TouchEvent) => {
    if (e.touches.length === 2) start = dist(e);
  };
  const onMove = (e: TouchEvent) => {
    if (e.touches.length !== 2 || !start) return;
    e.preventDefault();
    const ratio = dist(e) / start;
    if (ratio > 1.25) {
      stepCardSize(1);
      start = dist(e);
    } else if (ratio < 0.8) {
      stepCardSize(-1);
      start = dist(e);
    }
  };
  const onEnd = (e: TouchEvent) => {
    if (e.touches.length < 2) start = 0;
  };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd, { passive: true });
  return () => {
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
  };
}
