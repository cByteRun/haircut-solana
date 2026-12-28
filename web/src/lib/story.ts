import { useEffect, useState, type RefObject } from 'react';

/**
 * Which chapter the reader is in and how far through it, 0 to 1. Chapters are the direct children of `list`. Scrolling
 * stays native: this only reads positions, once per frame, and only while the list is on screen.
 */
export function useStory(list: RefObject<HTMLElement | null>) {
  const [at, setAt] = useState({ chapter: 0, t: 0 });
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    const read = () => {
      frame = 0;
      // On a phone the figure is pinned above the text, so the reading line sits lower.
      const line = window.innerHeight * (window.innerWidth < 1024 ? 0.95 : 0.6);
      const boxes = [...element.children].map((child) => child.getBoundingClientRect());
      const found = boxes.findLastIndex((box) => box.top <= line);
      const chapter = Math.max(0, found);
      const raw = found < 0 ? 0 : (line - boxes[chapter].top) / Math.max(1, boxes[chapter].height);
      // Reduced motion: each chapter shows its final figure, nothing scrubs.
      const t = still.matches ? 1 : Math.round(Math.max(0, Math.min(1, raw)) * 200) / 200;
      setAt((last) => (last.chapter === chapter && last.t === t ? last : { chapter, t }));
    };
    const request = () => { frame ||= requestAnimationFrame(read); };
    const visible = new IntersectionObserver(([entry]) => {
      window.removeEventListener('scroll', request);
      if (entry.isIntersecting) window.addEventListener('scroll', request, { passive: true });
      request();
    });
    visible.observe(element);
    window.addEventListener('resize', request);
    return () => {
      visible.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', request);
      window.removeEventListener('resize', request);
    };
  }, [list]);
  return at;
}
