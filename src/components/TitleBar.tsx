import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Minus,
  MoreHorizontal,
  PanelTop,
  Pin,
  Plus,
  Search,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { BrowserState, Tab } from '../types';
import { Favicon } from './Favicon';
import { Logo } from './Logo';
import { IconButton } from './ui';
import { Tooltip } from './Tooltip';
import { invoke, onEvent } from '../lib/api';
import { showOverlay, hideOverlay } from '../lib/overlay';
import { hostFromUrl } from '../lib/format';

export type TabBarPosition = 'top' | 'bottom' | 'left' | 'right';

type Props = {
  state: BrowserState;
  onNewTab: () => void;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onMove: (tabId: string, index: number) => void;
  onTileDragStart?: (tabId: string) => void;
  onTileDragEnd?: (tabId: string, x: number, y: number, armed?: boolean) => boolean;
  onTabMenu: (event: React.MouseEvent, tab: Tab) => void;
  onTabSearch: () => void;
  onWorkspaceMenu: (event: React.MouseEvent) => void;
  onMinimize: () => void;
  onMaximize: () => void;
  onWindowClose: () => void;
  position?: TabBarPosition;
  /** Side the name cards open toward. 'bottom' is the default for a
   *  top bar. A bottom bar opens names upward. A side bar opens
   *  toward the page. */
  tooltipSide?: 'bottom' | 'top' | 'left' | 'right';
};

export function TitleBar({
  state,
  onNewTab,
  onActivate,
  onClose,
  onMove,
  onTileDragStart,
  onTileDragEnd,
  onTabMenu,
  onTabSearch,
  onWorkspaceMenu,
  onMinimize,
  onMaximize,
  onWindowClose,
  position = 'top',
  tooltipSide = 'bottom',
}: Props) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const [dragOriginalIndex, setDragOriginalIndex] = useState<number | null>(null);
  const [dragSize, setDragSize] = useState<number | null>(null);
  const [dragShift, setDragShift] = useState<number | null>(null);
  const dragShiftRef = useRef<number | null>(null);
  const dropIndexRef = useRef<number | null>(null);
  const detachArmedRef = useRef(false);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [detachArmed, setDetachArmed] = useState(false);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    grabOffset: number;
    width: number;
    pinned: boolean;
    active: boolean;
    lastX: number;
    lastY: number;
    cleanup: () => void;
  } | null>(null);
  const tabRefs = useRef<Map<string, HTMLElement>>(new Map());
  const setTabRef = (id: string) => (el: HTMLElement | null) => {
    if (el) tabRefs.current.set(id, el);
    else tabRefs.current.delete(id);
  };
  const [closingIds, setClosingIds] = useState<Set<string>>(() => new Set());
  const [enteringIds, setEnteringIds] = useState<Set<string>>(() => new Set());
  const closingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const knownTabIdsRef = useRef<Set<string> | null>(null);
  const reducedMotion = () => Boolean(
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    || document.documentElement.dataset.reducedMotion === 'true'
  );
  const requestCloseTab = (tabId: string) => {
    if (reducedMotion()) { onClose(tabId); return; }
    setClosingIds((prev) => { const next = new Set(prev); next.add(tabId); return next; });
    if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
    closingTimerRef.current = setTimeout(() => { onClose(tabId); }, 210);
  };
  useEffect(() => () => { if (closingTimerRef.current) clearTimeout(closingTimerRef.current); }, []);
  // New tabs grow in. Mark ids that were not in the previous render.
  const tabIdsKey = state.tabs.map((tab) => tab.id).join(',');
  useEffect(() => {
    const ids = tabIdsKey ? tabIdsKey.split(',') : [];
    const known = knownTabIdsRef.current;
    if (!known) { knownTabIdsRef.current = new Set(ids); return; }
    const fresh = ids.filter((id) => !known.has(id));
    knownTabIdsRef.current = new Set(ids);
    if (!fresh.length || reducedMotion()) return;
    setEnteringIds((prev) => { const next = new Set(prev); fresh.forEach((id) => next.add(id)); return next; });
    const timer = setTimeout(() => {
      setEnteringIds((prev) => { const next = new Set(prev); fresh.forEach((id) => next.delete(id)); return next; });
    }, 230);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabIdsKey]);
  const hoveredTabIdRef = useRef<string | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewShownForRef = useRef<string | null>(null);
  const workspace = state.workspaces.find((item) => item.id === state.activeWorkspaceId);
  const tabStripRef = useRef<HTMLDivElement>(null);
  const [isDragTarget, setIsDragTarget] = useState(false);

  const groupFor = useMemo(
    () => (tab: Tab) => state.groups.find((group) => group.id === tab.groupId),
    [state.groups],
  );

  // Insert index for a pointer x. Pinned tabs stay first and cannot
  // be a landing spot: the lowest landable index is after the last
  // pinned tab.
  // Tab bar may sit on any side. Top and bottom use a horizontal
  // strip. Left and right use a vertical strip, so the insert point
  // follows the pointer Y there and the pointer X here.
  const vertical = position === 'left' || position === 'right';

  const insertIndexAt = (clientX: number, clientY = 0) => {
    const tabs = tabsRef.current;
    let lastPinnedEnd = 0;
    for (let i = 0; i < tabs.length; i++) if (tabs[i].pinned) lastPinnedEnd = i + 1;
    const draggingPinned = Boolean(tabs.find((t) => t.id === draggingIdRef.current)?.pinned);
    const strip = tabStripRef.current;
    if (!strip) return draggingPinned ? 0 : lastPinnedEnd;
    const children = Array.from(strip.querySelectorAll<HTMLElement>('.tab'));
    const draggingEl = draggingIdRef.current ? tabRefs.current.get(draggingIdRef.current) : null;
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      if (draggingEl && el === draggingEl) continue;
      const tab = tabs[i];
      if (!tab) continue;
      if (draggingPinned) {
        if (!tab.pinned) continue;
      } else {
        if (tab.pinned) continue;
      }
      const r = el.getBoundingClientRect();
      if (vertical) {
        if (clientY < r.top + r.height / 2) return i;
      } else if (clientX < r.left + r.width / 2) {
        return i;
      }
    }
    return draggingPinned ? lastPinnedEnd : tabs.length;
  };

  const startTabDrag = (event: React.PointerEvent, tab: Tab) => {
    if (event.button !== 0) return;
    const target = event.currentTarget as HTMLElement;
    // Do not start a drag from a button inside the tab.
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    if (dragRef.current) dragRef.current.cleanup();
    hidePreview();
    if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null; }
    const grabOffset = event.clientX - rect.left;
    const dragId = tab.id;
    const strip = tabStripRef.current;
    const cleanup = () => {
      window.removeEventListener('pointermove', onDragMove);
      window.removeEventListener('pointerup', onDragUp);
      window.removeEventListener('pointercancel', onDragUp);
      window.removeEventListener('blur', onDragUp);
      dragRef.current = null;
    };
    const onDragMove = (moveEvent: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = moveEvent.clientX - drag.startX;
      const dy = moveEvent.clientY - drag.startY;
      if (!drag.active) {
        if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
        drag.active = true;
        drag.lastX = moveEvent.clientX;
        drag.lastY = moveEvent.clientY;
        setDraggingId(drag.id);
        draggingIdRef.current = drag.id;
    document.body.classList.add('tab-dragging');
        setDragOriginalIndex(tabsRef.current.findIndex((t) => t.id === drag.id));
        setDragSize(vertical ? rect.height : rect.width);
        target.focus();
        // try { target.setPointerCapture(moveEvent.pointerId); } catch {}
        onTileDragStart?.(drag.id);
        invoke('tabs:drag-begin', { tabId: drag.id }).catch(() => {});
      }
      // Detach: pulled out of the strip. For a horizontal bar that
      // is down or far to a side. For a vertical bar it is right or
      // far up/down away from the strip.
      const stripRect = strip?.getBoundingClientRect();
      let armed = false;
      if (stripRect) {
        if (vertical) {
          const outsideX = moveEvent.clientX > stripRect.right + 24 || moveEvent.clientX < stripRect.left - 24;
          const outsideY = moveEvent.clientY < stripRect.top - 120 || moveEvent.clientY > stripRect.bottom + 120;
          armed = outsideX || outsideY;
        } else {
          const outsideY = moveEvent.clientY > stripRect.bottom + 24 || moveEvent.clientY < stripRect.top - 24;
          const outsideX = moveEvent.clientX < stripRect.left - 120 || moveEvent.clientX > stripRect.right + 120;
          armed = outsideY || outsideX;
        }
      }
      // Clear detach state the moment the pointer re-enters the bar.
      if (stripRect) {
        const insideBar = moveEvent.clientX >= stripRect.left && moveEvent.clientX <= stripRect.right &&
          moveEvent.clientY >= stripRect.top && moveEvent.clientY <= stripRect.bottom;
        if (insideBar) armed = false;
      }
      detachArmedRef.current = armed;
      setDetachArmed(armed);
      drag.lastX = moveEvent.clientX;
      drag.lastY = moveEvent.clientY;
      dragShiftRef.current = vertical ? dy : dx;
      setDragShift(vertical ? dy : dx);
      if (armed) {
        dropIndexRef.current = null;
        setDropIndex(null);
        return;
      }
      const at = insertIndexAt(moveEvent.clientX, moveEvent.clientY);
      dropIndexRef.current = at;
      setDropIndex(at);
    };
    const onDragUp = () => {
      const drag = dragRef.current;
      const wasActive = Boolean(drag?.active);
      const stripRectNow = strip?.getBoundingClientRect();
      const lastX = drag?.lastX ?? drag?.startX ?? 0;
      const lastY = drag?.lastY ?? drag?.startY ?? 0;
      const insideBar = Boolean(stripRectNow && lastX >= stripRectNow.left && lastX <= stripRectNow.right &&
        lastY >= stripRectNow.top && lastY <= stripRectNow.bottom);
      const armed = insideBar ? false : detachArmedRef.current;
      const targetIndex = dropIndexRef.current;
      cleanup();
      setDraggingId(null);
      draggingIdRef.current = null;
      document.body.classList.remove('tab-dragging');
      setDragOriginalIndex(null);
      setDragSize(null);
      dragShiftRef.current = null;
      dropIndexRef.current = null;
      detachArmedRef.current = false;
      setDragShift(null);
      setDropIndex(null);
      setDetachArmed(false);
      if (!wasActive || !drag) return;
      if (armed) {
        onTileDragEnd?.(drag.id, drag.lastX ?? drag.startX, drag.lastY ?? drag.startY, true);
        invoke('tabs:transfer', { tabId: drag.id }).then((moved) => {
          if (!moved) {
            invoke('tabs:detach', { tabId: drag.id }).catch(() => {});
          }
        }).catch(() => {
          invoke('tabs:detach', { tabId: drag.id }).catch(() => {});
        }).finally(() => {
          invoke('tabs:drag-end', {}).catch(() => {});
        });
        return;
      }
      const tiled = onTileDragEnd?.(drag.id, drag.lastX ?? drag.startX, drag.lastY ?? drag.startY, false);
      if (tiled) { invoke('tabs:drag-end', {}).catch(() => {}); return; }
      invoke('tabs:drag-end', {}).catch(() => {});
      if (targetIndex !== null && targetIndex !== undefined) {
        onMove(drag.id, targetIndex);
      }
    };
    dragRef.current = {
      id: dragId,
      startX: event.clientX,
      startY: event.clientY,
      grabOffset,
      width: rect.width,
      pinned: Boolean(tab.pinned),
      active: false,
      lastX: event.clientX,
      lastY: event.clientY,
      cleanup,
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragUp);
    window.addEventListener('blur', onDragUp);
    // Keep the grab point: the tab follows by this offset, so the
    // cursor stays at the same point of the tab.
    void grabOffset;
  };

  // Tab hover name: shown only after the cursor stays on one tab for
  // 1 second. This is the same rule as every toolbar button name
  // (see Tooltip.tsx): wait 1 second steady, then show. Moving to
  // another tab resets the wait, and leaving hides the name at once.
  // A fast sweep across tabs therefore shows nothing, and no wrong
  // or stuck name can be left behind: the timer always checks that
  // the same tab is still hovered when it fires.
  const hidePreview = (tabId?: string) => {
    if (tabId && hoveredTabIdRef.current !== tabId) return;
    if (!tabId) hoveredTabIdRef.current = null;
    if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null; }
    if (previewShownForRef.current) {
      previewShownForRef.current = null;
      hideOverlay();
    }
  };

  const showPreview = (tab: Tab) => {
    hoveredTabIdRef.current = tab.id;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = null;
      if (hoveredTabIdRef.current !== tab.id) return;
      const el = tabStripRef.current?.querySelector<HTMLElement>(`[data-tab-id="${tab.id}"]`);
      if (!el || !el.isConnected) return;
      const rect = el.getBoundingClientRect();
      previewShownForRef.current = tab.id;
      showOverlay({
        kind: 'preview',
        // Top bar: card below the tab. Bottom bar: card above.
        // Side bars: card beside the tab, toward the page.
        left: position === 'right' ? rect.left - 8 : position === 'left' ? rect.right + 8 : rect.left,
        top: position === 'bottom' ? rect.top - 8 : vertical ? rect.top : rect.bottom + 8,
        above: position === 'bottom',
        anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        tabId: tab.id,
        title: tab.title || hostFromUrl(tab.url) || 'New tab',
        subtitle: tab.url === 'dusk://newtab' ? 'Dusk start' : hostFromUrl(tab.url),
      });
      invoke('tabs:capture', { tabId: tab.id }).catch(() => null);
    }, 1000);
  };

  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      if (previewShownForRef.current) hideOverlay();
    };
  }, []);

  useEffect(() => {
    const active = tabStripRef.current?.querySelector<HTMLElement>('.tab.is-active');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [state.activeTabId]);

  // Mouse wheel over the tab bar switches tabs. Scroll down goes to
  // the next tab. Scroll up goes to the previous tab. The ends wrap
  // around. A short lock stops one wheel spin from skipping many tabs.
  // The page never scrolls: the handler always stops the default.
  const wheelLockRef = useRef(0);
  const activeTabIdRef = useRef(state.activeTabId);
  activeTabIdRef.current = state.activeTabId;
  const tabsRef = useRef(state.tabs);
  tabsRef.current = state.tabs;
  useEffect(() => {
    const strip = tabStripRef.current;
    if (!strip) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const now = Date.now();
      if (now - wheelLockRef.current < 180) return;
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      if (!delta) return;
      const tabs = tabsRef.current;
      if (!tabs || tabs.length < 2) return;
      const current = tabs.findIndex((tab) => tab.id === activeTabIdRef.current);
      if (current < 0) return;
      wheelLockRef.current = now;
      const next = delta > 0
        ? tabs[(current + 1) % tabs.length]
        : tabs[(current - 1 + tabs.length) % tabs.length];
      if (next) onActivate(next.id);
    };
    strip.addEventListener('wheel', onWheel, { passive: false });
    return () => strip.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const off = onEvent((event: any) => {
      if (event.type === 'tab-drag-over') {
        const payload = event.payload || {};
        const clientX = Number(payload.screenX || 0) - window.screenX;
        const clientY = Number(payload.screenY || 0) - window.screenY;
        const strip = tabStripRef.current;
        const rect = strip?.getBoundingClientRect();
        let dropIndex = state.tabs.length;
        let dropOnPage = true;
        let over = false;
        if (rect && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
          dropIndex = insertIndexAt(clientX, clientY);
          dropOnPage = false;
          over = true;
        } else if (clientX >= 0 && clientX <= window.innerWidth && clientY >= 0 && clientY <= window.innerHeight) {
          dropOnPage = true;
          dropIndex = state.tabs.length;
          over = true;
        }
        setIsDragTarget(over);
        if (over) invoke('tabs:drag-hover', { dropIndex, dropOnPage }).catch(() => {});
      } else if (event.type === 'tab-drag-leave') {
        setIsDragTarget(false);
      }
    });
    return off;
  }, [state.tabs.length]);

  return (
    <header className={`titlebar titlebar-${position} ${state.isPrivate ? 'is-private' : ''}`}>
      <div className="titlebar-drag">
        <div className="brand-area">
          <Logo size={23} />
          <Tooltip text="Switch workspace"><button className="workspace-pill" onClick={onWorkspaceMenu} aria-label="Switch workspace">
            <span className="workspace-dot" style={{ background: workspace?.color || 'var(--accent)' }} />
            <span className="workspace-name">{workspace?.name || 'Workspace'}</span>
            <ChevronDown size={12} />
          </button></Tooltip>
          {state.isPrivate && <span className="private-tag">Private</span>}
        </div>

        <div className={`tab-strip ${isDragTarget ? 'is-drag-target' : ''}`} ref={tabStripRef} role="tablist">
          {state.tabs.map((tab, index) => {
            const group = groupFor(tab);
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={tab.id === state.activeTabId}
                ref={setTabRef(tab.id)}
                className={`tab ${tab.id === state.activeTabId ? 'is-active' : ''} ${tab.pinned ? 'is-pinned' : ''} ${draggingId === tab.id ? 'is-dragging' : ''} ${closingIds.has(tab.id) ? 'is-closing' : ''} ${enteringIds.has(tab.id) ? 'is-entering' : ''}`}
                data-tab-id={tab.id}
                style={(() => {
                  if (draggingId === tab.id && dragShift !== null) {
                    return { transform: vertical ? `translateY(${dragShift}px)` : `translateX(${dragShift}px)`, zIndex: 5 };
                  }
                  if (draggingId && dragOriginalIndex !== null && dragSize !== null && dragShift !== null) {
                    const drop = dropIndex ?? dragOriginalIndex;
                    if (dragOriginalIndex < index && drop >= index) {
                      return { transform: vertical ? `translateY(-${dragSize}px)` : `translateX(-${dragSize}px)` };
                    }
                    if (dragOriginalIndex > index && drop <= index) {
                      return { transform: vertical ? `translateY(${dragSize}px)` : `translateX(${dragSize}px)` };
                    }
                  }
                  return undefined;
                })()}
                onPointerDown={(event) => startTabDrag(event, tab)}
                onClick={() => onActivate(tab.id)}
                onAuxClick={(event) => event.button === 1 && requestCloseTab(tab.id)}
                onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); onTabMenu(event, tab); }}
                onMouseEnter={() => showPreview(tab)}
                onMouseLeave={() => hidePreview(tab.id)}
              >
                {group && <span className="tab-group-mark" style={{ background: group.color }} />}
                {tab.pinned ? (
                  <Pin size={13} className="tab-pinned-icon" />
                ) : tab.loading ? (
                  <span className="tab-spinner" />
                ) : (
                  <Favicon url={tab.url} favicon={tab.favicon} internal={tab.isInternal} size={15} />
                )}
                <span className="tab-title">{tab.title || hostFromUrl(tab.url) || 'New tab'}</span>
                {tab.audible && (
                  <Tooltip text={tab.muted ? 'Unmute tab' : 'Mute tab'}><button
                    className={`tab-audio ${tab.muted ? 'is-muted' : ''}`}
                    aria-label={tab.muted ? 'Unmute tab' : 'Mute tab'}
                    onClick={(event) => {
                      event.stopPropagation();
                      invoke('tabs:mute', { tabId: tab.id });
                    }}
                  >
                    {tab.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                  </button></Tooltip>
                )}
                {!tab.pinned && (
                  <Tooltip text="Close tab"><button
                    className="tab-close"
                    aria-label="Close tab"
                    onClick={(event) => {
                      event.stopPropagation();
                      requestCloseTab(tab.id);
                    }}
                  >
                    <X size={12} />
                  </button></Tooltip>
                )}
                {tab.suspended && <span className="tab-suspended" />}
              </div>
            );
          })}
          <Tooltip text="New tab (Ctrl+T)"><button className="new-tab-button" onClick={onNewTab} aria-label="New tab">
            <Plus size={16} />
          </button></Tooltip>
        </div>

        <div className="titlebar-actions">
          <IconButton label="Search tabs" onClick={onTabSearch} className="tab-search-button">
            <Search size={16} />
          </IconButton>
          <Tooltip text="All tabs"><button className="tab-overflow-button" aria-label="All tabs" onClick={onTabSearch}>
            <MoreHorizontal size={16} />
          </button></Tooltip>
          <div className="window-controls">
            <Tooltip text="Minimize"><button className="window-control" aria-label="Minimize" onClick={onMinimize}>
              <Minus size={14} />
            </button></Tooltip>
            <Tooltip text={state.window.maximized ? 'Restore' : 'Maximize'}><button className="window-control" aria-label={state.window.maximized ? 'Restore' : 'Maximize'} onClick={onMaximize}>
              {state.window.maximized ? <PanelTop size={13} /> : <Square size={12} />}
            </button></Tooltip>
            <Tooltip text="Close"><button className="window-control window-close" aria-label="Close" onClick={onWindowClose}>
              <X size={15} />
            </button></Tooltip>
          </div>
        </div>
      </div>

    </header>
  );
}
