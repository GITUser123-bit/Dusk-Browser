import { showOverlay, hideOverlay } from './overlay';

/**
 * Safety net for tooltips: any element that still carries a native `title`
 * is given the app tooltip instead, and the title is removed so Windows
 * never draws the black system box. Elements already wrapped in <Tooltip>
 * have no title, so they are untouched. The tooltip itself is drawn in
 * the native top-layer window, above any web page.
 */
export function installGlobalTooltip(): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let shown = false;

  const hide = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (shown) {
      shown = false;
      hideOverlay();
    }
  };

  const show = (el: HTMLElement) => {
    const text = el.getAttribute('title');
    if (!text) return;
    el.removeAttribute('title');
    el.setAttribute('data-tooltip', text);
    timer = setTimeout(() => {
      if (!el.isConnected) return;
      const rect = el.getBoundingClientRect();
      shown = true;
      showOverlay({
        kind: 'tooltip',
        x: rect.left + rect.width / 2,
        y: rect.bottom + 8,
        anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        text,
      });
    }, 200);
  };

  document.addEventListener(
    'mouseover',
    (event) => {
      const target = event.target as HTMLElement | null;
      const el = (target?.closest?.('[title]') ?? target?.closest?.('[data-tooltip]')) as HTMLElement | null;
      if (!el) return;
      hide();
      show(el);
    },
    true,
  );
  document.addEventListener('mouseout', hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
}
