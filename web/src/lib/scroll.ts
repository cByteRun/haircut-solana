/**
 * Scrolls to the card a link names and keeps it there while the screen settles: Token Case draws its cards as their
 * data arrives, so content above the target grows after the first jump. The target is re-aligned on each change for
 * `settleMs`, the wait for a target that is not drawn yet ends after `waitMs`, and any scroll, key or touch by the reader
 * ends both. The card reached is marked for a moment.
 */
export function scrollToHash(id: string, samePage: boolean) {
  const waitMs = 20000;
  const settleMs = 2500;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let foundAt = 0;
  let marked: Element | null = null;
  let frame = 0;
  const align = () => {
    // Radix holds the page scroll lock until the drawer finishes closing.
    if (document.body.hasAttribute('data-scroll-locked')) return false;
    const target = document.getElementById(decodeURIComponent(id));
    if (!target) return false;
    // Clear the sticky top bar and status strip: the page's scroll padding, or the card's own margin when larger.
    const margin = Math.max(parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0, parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
    const offset = target.getBoundingClientRect().top - margin;
    if (Math.abs(offset) > 4) {
      // The first jump within a page glides; after a page change and while re-aligning, it is instant so it cannot overshoot.
      window.scrollTo({ top: window.scrollY + offset, behavior: !foundAt && samePage && !reduced ? 'smooth' : 'instant' });
    }
    if (!foundAt) {
      foundAt = performance.now();
      marked = target;
      target.classList.add('hash-target');
      window.setTimeout(() => target.classList.remove('hash-target'), 1800);
    }
    return true;
  };
  const check = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      align();
      if (foundAt && performance.now() - foundAt > settleMs) stop();
    });
  };
  const main = document.querySelector('main');
  const observer = new MutationObserver(check);
  if (main) observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-scroll-locked'] });
  const resize = new ResizeObserver(check);
  if (main) resize.observe(main);
  const giveUp = window.setTimeout(() => stop(), waitMs);
  const settle = window.setTimeout(() => { if (foundAt) stop(); }, settleMs + 200);
  const byReader = () => stop();
  const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
  events.forEach((name) => window.addEventListener(name, byReader, { passive: true, once: true }));
  function stop() {
    observer.disconnect();
    resize.disconnect();
    cancelAnimationFrame(frame);
    window.clearTimeout(giveUp);
    window.clearTimeout(settle);
    events.forEach((name) => window.removeEventListener(name, byReader));
  }
  align();
  return () => {
    stop();
    marked?.classList.remove('hash-target');
  };
}
