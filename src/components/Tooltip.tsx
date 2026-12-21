import {
  cloneElement,
  useCallback,
  useEffect,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { showOverlay, hideTooltipOverlay, registerOverlayHandlers } from '../lib/overlay';

/**
 * One app tooltip for toolbar buttons, tab buttons and menu items.
 * The text is drawn in the native top-layer window (see lib/overlay.ts)
 * because a web page view is above this renderer's z-index. It waits
 * 1 second of steady hover, then shows under (or above) the trigger.
 * This is the one hover rule for the whole browser: tabs (TitleBar)
 * and toolbar buttons (here) both wait 1 second. Moving away hides
 * the name at once. A fast sweep leaves nothing behind.
 */
export function Tooltip({
  text,
  children,
  side = 'bottom',
}: {
  text?: string;
  children: ReactElement;
  side?: 'bottom' | 'top';
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const active = useRef(false);

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (active.current) {
      active.current = false;
      // Only ever hide a tooltip. A mouse leave from the star button
      // while the bookmark box is open must never close the box.
      hideTooltipOverlay();
    }
  }, []);

  const show = useCallback(() => {
    if (!text) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const anchor = anchorRef.current;
      if (!anchor || !anchor.isConnected) return;
      const rect = anchor.getBoundingClientRect();
      if (!textRef.current) return;
      active.current = true;
      showOverlay({
        kind: 'tooltip',
        x: rect.left + rect.width / 2,
        y: side === 'bottom' ? rect.bottom + 8 : rect.top - 8,
        anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        text: textRef.current,
        above: side === 'top',
      });
    }, 1000);
  }, [side, text]);

  useEffect(() => {
    registerOverlayHandlers({ onOverlayDismiss: () => clear() });
    return () => clear();
  }, [clear]);

  // The wait uses the text from when the pointer arrived. If this
  // button's name changes while the pointer rests on it (for example
  // the star changing to "Edit bookmark"), the old name must not be
  // shown. Re-check the live text when the timer fires.
  const textRef = useRef(text);
  textRef.current = text;

  if (!text) return children;

  const child = children as ReactElement<Record<string, unknown>>;
  const childProps = child.props ?? {};
  const existingRef = childProps.ref as never;

  return cloneElement(child, {
    ...childProps,
    title: undefined,
    'data-tooltip': text,
    ref: (node: HTMLElement | null) => {
      anchorRef.current = node;
      if (typeof existingRef === 'function') (existingRef as (n: HTMLElement | null) => void)(node);
      else if (existingRef && typeof existingRef === 'object') {
        (existingRef as { current?: HTMLElement | null }).current = node;
      }
    },
    onMouseEnter: show,
    onMouseLeave: clear,
    onFocus: show,
    onBlur: clear,
  } as Record<string, unknown>);
}

export function withTooltipText(children: ReactNode): ReactNode {
  return children;
}
