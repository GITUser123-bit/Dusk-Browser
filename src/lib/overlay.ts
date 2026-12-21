import { invoke, onEvent } from './api';

/**
 * Bridge to the native top-layer window.
 *
 * A web page in a WebContentsView is a native layer above the renderer,
 * so no z-index inside the renderer can draw over it. Menus, tooltips,
 * hover previews, dialogs, side panels and toasts are therefore drawn in
 * a separate transparent always-on-top window (see
 * electron/lib/browser-controller.mjs `ensureOverlayWindow`), which sits
 * above the page views. This module is the only way the renderer talks
 * to it.
 *
 * Main-process state is a plain object sent with `overlay:show`. Button
 * clicks inside the overlay window come back through the handler table
 * registered with `registerOverlayHandlers`. The main process only ever
 * calls the handlers that exist; missing handlers are no-ops.
 */

export type AnchorRect = { left: number; top: number; right: number; bottom: number };

export type OverlayState =
  | { kind: 'none' }
  | {
      kind: 'menu';
      right: number;
      top: number;
      width?: number;
      groups: { items: OverlayItem[] }[];
    }
  | { kind: 'dropdown'; left: number; top: number; minWidth?: number; items: OverlayItem[] }
  | { kind: 'panel'; left: number; top: number; width?: number; maxHeight?: number; title?: string; subtitle?: string; foot?: string; header?: { name: string; sub?: string; picture?: string; color?: string; letter?: string }; rows: OverlayPanelRow[] }
  | { kind: 'select'; left: number; top: number; width: number; value: string; options: { value: string; label: string }[]; activeIndex?: number }
  | { kind: 'tooltip'; x: number; y: number; text: string; above?: boolean; anchor?: AnchorRect }
  | { kind: 'preview'; left: number; top: number; above?: boolean; tabId: string; title: string; subtitle: string; anchor?: AnchorRect }
  | {
      kind: 'address';
      left: number;
      top: number;
      width: number;
      rows: { kind: string; title: string; subtitle?: string; tag?: string; icon: string }[];
      selected: number;
      foot?: string;
    }
  | {
      kind: 'modal';
      title: string;
      subtitle?: string;
      width?: number;
      bodyText?: string;
      fields?: { key: string; label: string; value: string; type?: string; hint?: string; autofocus?: boolean }[];
      footerButtons?: { label: string; action: string; kind?: string; icon?: string; disabled?: boolean }[];
    }
  | {
      kind: 'tabsearch';
      query: string;
      rows: { title: string; subtitle: string; icon: string }[];
      selected: number;
    }
  | {
      kind: 'sidepanel';
      title: string;
      lines?: { text: string; hint?: boolean }[];
      links?: { label: string; sub?: string; icon: string; action: string }[];
    }
  | { kind: 'toast'; message: string; tone?: 'default' | 'success' | 'error' }
  | { kind: 'addmenu'; left: number; top: number; items: OverlayItem[]; anchor?: AnchorRect }
  | { kind: 'addedtoast'; left: number; top: number; message: string; anchor?: AnchorRect };

export type OverlayItem = {
  label: string;
  icon?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  color?: string;
  action?: string;
};

export type OverlayPanelRow = {
  label: string;
  icon?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  color?: string;
  picture?: string;
  letter?: string;
  rightLabel?: string;
  action?: string;
};

export type OverlayHandlers = {
  onPanelItem?: (action: string, payload: Record<string, unknown>) => void;
  onMenuItem?: (action: string) => void;
  onDropdownItem?: (action: string, payload: Record<string, unknown>) => void;
  onSelect?: (value: string) => void;
  onAddressPick?: (index: number) => void;
  onAddressKey?: (key: string) => void;
  onTabSearchAction?: (action: string, payload: Record<string, unknown>) => void;
  onModalAction?: (action: string, fields: Record<string, string>) => void;
  onSidePanelAction?: (action: string) => void;
  onAddMenuItem?: (action: string) => void;
  onAddedToastAction?: (action: string) => void;
  onOverlayFieldChange?: (kind: string, field: string, value: string) => void;
  onOverlayAddressKey?: (kind: string, key: string) => void;
  onOverlayDismiss?: () => void;
  onPanelClosed?: () => void;
  onTextInput?: (kind: string, value: string) => void;
};

let handlers: Partial<OverlayHandlers> = {};

function isDesktop() {
  return typeof window !== 'undefined' && Boolean(window.dusk);
}

let currentKind: string | null = null;

// The main menu owns the overlay while it is open. Low-priority kinds
// (tooltip, toast, tab preview) must not replace it, and their hide
// calls must not close it. Only the menu owner itself (force) or a
// user action that closes the menu can hide it.
export function showOverlay(state: OverlayState, force = false): void {
  if (!isDesktop()) return;
  if (currentKind === 'menu' && (state.kind === 'tooltip' || state.kind === 'toast' || state.kind === 'preview')) return;
  if ((currentKind === 'addmenu' || currentKind === 'addedtoast') && state.kind === 'tooltip') return;
  // A modal owns the overlay. A tooltip timer that was started before
  // the modal opened (for example the star button's own 1 s name)
  // must never replace the box or steal its first click. Block all
  // tooltip shows while the modal is open.
  if (currentKind === 'modal' && state.kind === 'tooltip' && !force) return;
  currentKind = state.kind === 'none' ? null : state.kind;
  invoke('overlay:show', { state }).catch(() => {});
}

/** Hide only a tooltip/hover card. Never a modal, menu, or toast.
 *  Tooltip cleanup (mouse leave, blur, unmount) uses this, so a
 *  stale timer can never close the bookmark box or starve it. */
export function hideTooltipOverlay(): void {
  if (!isDesktop()) return;
  if (currentKind !== 'tooltip' && currentKind !== 'preview') return;
  currentKind = null;
  invoke('overlay:hide').catch(() => {});
}

export function resetOverlayKind(): void {
  currentKind = null;
}

export function hideOverlay(force = false): void {
  if (!isDesktop()) return;
  if (currentKind === 'menu' && !force) return;
  // A modal owns the overlay while it is open. A stray hide from a
  // tooltip, toast or preview (for example the star button's own
  // tooltip clearing itself when the pointer moves) must not close
  // the bookmark box. Only the modal owner (force), Escape, a
  // backdrop click, or a button can close it.
  if (currentKind === 'modal' && !force) return;
  currentKind = null;
  invoke('overlay:hide').catch(() => {});
}

export function overlayKind(): string | null {
  return currentKind;
}

export function syncOverlay(): void {
  if (!isDesktop()) return;
  invoke('overlay:sync').catch(() => {});
}

/** True means "the pointer is inside a card": the overlay window takes the click. */
export function setOverlayHover(hovered: boolean): void {
  if (!isDesktop()) return;
  invoke('overlay:hover', { hovered }).catch(() => {});
}

/** Focusable kinds (modal/tabsearch) need keyboard focus in the overlay window. */
export function setOverlayFocusable(focusable: boolean): void {
  if (!isDesktop()) return;
  invoke('overlay:focusable', { focusable }).catch(() => {});
}

const HANDLER_NAMES: (keyof OverlayHandlers)[] = [
  'onMenuItem', 'onDropdownItem', 'onPanelItem', 'onSelect', 'onAddressPick', 'onAddressKey',
  'onTabSearchAction', 'onModalAction', 'onSidePanelAction', 'onAddMenuItem', 'onAddedToastAction',
  'onOverlayFieldChange', 'onOverlayAddressKey', 'onOverlayDismiss',
  'onPanelClosed', 'onTextInput',
];

export function registerOverlayHandlers(next: Partial<OverlayHandlers>): void {
  handlers = { ...handlers, ...next };
  if (!isDesktop()) return;
  // Functions cannot cross the IPC boundary. Send only the names of
  // registered handlers; the main process calls back into this renderer
  // over a separate event channel (see handleOverlayAction).
  const names = HANDLER_NAMES.filter((name) => typeof handlers[name] === 'function');
  invoke('overlay:handlers', { handlers: names }).catch(() => {});
}

export function getOverlayHandlers(): Partial<OverlayHandlers> {
  return handlers;
}

let dispatcherInstalled = false;

/**
 * Installs the return path once: main-process overlay events arrive
 * here (`overlay-action` events on the normal dusk:event channel) and
 * are dispatched to the handler table registered by components.
 * Safe to call many times; only the first call subscribes.
 */
export function installOverlayDispatcher(): void {
  if (dispatcherInstalled) return;
  dispatcherInstalled = true;
  onEvent((event) => {
    if (event.type !== 'overlay-action') return;
    const payload = (event as { payload?: Record<string, unknown> }).payload ?? {};
    const handlerName = payload.handler as keyof OverlayHandlers | undefined;
    const fn = handlerName ? (handlers as Record<string, unknown>)[handlerName] : undefined;
    if (typeof fn !== 'function') return;
    const fnAny = fn as (...args: unknown[]) => void;
    const args = (payload.args ?? {}) as Record<string, unknown>;
    const fields = (payload.fields ?? {}) as Record<string, string>;
    const action = payload.action as string | undefined;
    switch (handlerName) {
      case 'onMenuItem': fnAny(action ?? ''); break;
      case 'onPanelItem': fnAny(action ?? '', payload.payload ?? {}); break;
      case 'onDropdownItem': fnAny(action ?? '', payload.payload ?? {}); break;
      case 'onSelect': fnAny(action ?? ''); break;
      case 'onAddressPick': fnAny(action ?? ''); break;
      case 'onTabSearchAction': fnAny(action ?? '', payload.payload ?? {}); break;
      case 'onModalAction': fnAny(action ?? '', fields); break;
      case 'onSidePanelAction': fnAny(action ?? ''); break;
      case 'onAddMenuItem': fnAny(action ?? ''); break;
      case 'onAddedToastAction': fnAny(action ?? ''); break;
      case 'onOverlayFieldChange': fnAny(args.kind, args.field, args.value); break;
      case 'onTextInput': fnAny(args.kind, args.value); break;
      case 'onOverlayAddressKey': fnAny(args.kind, args.key); break;
      case 'onOverlayDismiss': currentKind = null; fnAny(); break;
      case 'onPanelClosed': fnAny(); break;
      default: break;
    }
  });
}
