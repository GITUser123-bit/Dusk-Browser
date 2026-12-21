import { useEffect, useMemo, useRef, useState } from 'react';
import type { BrowserState } from '../types';
import { hostFromUrl } from '../lib/format';
import { showOverlay, hideOverlay, registerOverlayHandlers } from '../lib/overlay';

export function TabSearch({
  state,
  onClose,
  onActivate,
  onCloseTab,
}: {
  state: BrowserState;
  onClose: () => void;
  onActivate: (id: string) => void;
  onCloseTab: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const done = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const requestClose = () => {
    if (done.current) return;
    done.current = true;
    hideOverlay();
    closeRef.current();
  };

  const results = useMemo(
    () =>
      state.tabs.filter((tab) =>
        (tab.title + tab.url).toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [state.tabs, query],
  );

  useEffect(() => setSelected(0), [query]);

  useEffect(() => {
    showOverlay({
      kind: 'tabsearch',
      query,
      rows: results.map((tab) => ({
        title: tab.title || 'New tab',
        subtitle: tab.url === 'dusk://newtab' ? 'Dusk start' : hostFromUrl(tab.url),
        icon: tab.isInternal ? 'info' : 'globe',
      })),
      selected,
    });
    registerOverlayHandlers({
      onTabSearchAction: (action: string) => {
        const m = /^(\d+)$/.exec(action);
        if (action === '__close') { requestClose(); return; }
        if (m) {
          const tab = results[Number(m[1])];
          if (tab) {
            onActivate(tab.id);
            requestClose();
          }
        }
      },
      onOverlayFieldChange: (kind: string, field: string, value: string) => {
        if (kind === 'tabsearch' && field === 'query') setQuery(value);
      },
      onOverlayAddressKey: (kind: string, key: string) => {
        if (kind !== 'tabsearch') return;
        if (key === 'ArrowDown') setSelected((i) => Math.min(results.length - 1, i + 1));
        else if (key === 'ArrowUp') setSelected((i) => Math.max(0, i - 1));
        else if (key === 'Enter') {
          const tab = results[selected];
          if (tab) { onActivate(tab.id); requestClose(); }
        }
      },
      onOverlayDismiss: () => requestClose(),
    });
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && requestClose();
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      if (!done.current) { hideOverlay(); done.current = true; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, results, selected]);

  return null;
}
