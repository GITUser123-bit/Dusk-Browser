import { useEffect, useRef } from 'react';
import { Puzzle } from 'lucide-react';
import type { ExtensionInfo } from '../types';
import { invoke } from '../lib/api';
import { showOverlay, hideOverlay, registerOverlayHandlers, type OverlayPanelRow } from '../lib/overlay';

type Props = {
  x: number;
  y: number;
  extensions: ExtensionInfo[];
  onClose: () => void;
  onExtensions: (extensions: ExtensionInfo[]) => void;
  onOpenPage: () => void;
  notify: (message: string, tone?: 'default' | 'error' | 'success') => void;
};

export function ExtensionsPanelPopup({ x, y, extensions, onClose, onExtensions, onOpenPage, notify }: Props) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const extensionsRef = useRef(extensions);
  extensionsRef.current = extensions;
  const done = useRef(false);
  const requestClose = () => {
    if (done.current) return;
    done.current = true;
    hideOverlay(true);
    closeRef.current();
  };

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') requestClose(); };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      if (!done.current) { hideOverlay(true); done.current = true; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const vw = window.innerWidth;
    const width = 330;
    const left = Math.max(8, Math.min(x, vw - width - 12));
    const list = extensionsRef.current;
    const rows: OverlayPanelRow[] = list.length
      ? list.map((extension) => ({
          label: extension.name,
          icon: 'puzzle',
          action: `open:${extension.id}`,
          rightLabel: extension.pinned ? 'Unpin' : 'Pin',
        }))
      : [{ label: 'No extensions loaded', icon: 'puzzle', disabled: true }];
    showOverlay({
      kind: 'panel',
      left,
      top: Math.max(8, y),
      width,
      maxHeight: 460,
      title: 'Extensions',
      subtitle: list.length ? 'Pin an extension to keep it in the toolbar.' : 'Load one from the Extensions page.',
      rows,
      foot: 'A pinned icon opens the extension page in a tab. Dusk does not run extension popups yet.',
    });
    registerOverlayHandlers({
      onPanelItem: (action: string) => {
        if (action.startsWith('__right__:')) {
          // The right button sends `__right__:<row action>`; the row action
          // itself is `open:<extension id>`. Strip both prefixes.
          const inner = action.slice('__right__:'.length);
          const id = inner.startsWith('open:') ? inner.slice(5) : inner;
          const target = extensionsRef.current.find((item) => item.id === id);
          if (!target) { requestClose(); return; }
          invoke<ExtensionInfo[]>('extensions:pin', { id: target.id, pinned: !target.pinned })
            .then((next) => { onExtensions(next); notify(target.pinned ? `${target.name} unpinned.` : `${target.name} pinned to the toolbar.`, 'success'); })
            .catch((error) => notify(error instanceof Error ? error.message : 'Could not change the pin.', 'error'))
            .finally(() => requestClose());
          return;
        }
        if (action.startsWith('open:')) {
          const id = action.slice(5);
          invoke('extensions:open', { id })
            .then(() => requestClose())
            .catch((error) => { notify(error instanceof Error ? error.message : 'Could not open the extension.', 'error'); requestClose(); });
          return;
        }
        requestClose();
      },
      onOverlayDismiss: () => requestClose(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
