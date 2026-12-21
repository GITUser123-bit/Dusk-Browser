import { useEffect, useRef } from 'react';
import { showOverlay, hideOverlay, registerOverlayHandlers, type OverlayItem } from '../lib/overlay';
import {
  Bookmark,
  BookOpen,
  Clock3,
  Download,
  History,
  Info,
  Keyboard,
  Layers,
  LockKeyhole,
  LogOut,
  PanelTop,
  Plus,
  Puzzle,
  Settings2,
  ShieldCheck,
  SquareTerminal,
  X,
} from 'lucide-react';

type Action = {
  label: string;
  icon?: React.ElementType;
  hint?: string;
  onClick: () => void;
  danger?: boolean;
  separator?: boolean;
  disabled?: boolean;
};

type Props = {
  x: number;
  y: number;
  onClose: () => void;
  onNewTab: () => void;
  onNewPrivate: () => void;
  onNewWorkspace: () => void;
  onPanel: (panel: string) => void;
  onReader: () => void;
  onDevTools: () => void;
  onBookmarkPage: () => void;
  onQuit: () => void;
};

export function MainMenu({
  x,
  y,
  onClose,
  onNewTab,
  onNewPrivate,
  onNewWorkspace,
  onPanel,
  onReader,
  onDevTools,
  onBookmarkPage,
  onQuit,
}: Props) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const done = useRef(false);
  const requestClose = () => {
    if (done.current) return;
    done.current = true;
    hideOverlay(true);
    closeRef.current();
  };

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && requestClose();
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      if (!done.current) { hideOverlay(true); done.current = true; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups: Action[][] = [
    [
      { label: 'New tab', icon: Plus, hint: 'Ctrl+T', onClick: onNewTab },
      { label: 'New private window', icon: LockKeyhole, hint: 'Ctrl+Shift+N', onClick: onNewPrivate },
      { label: 'New workspace', icon: Layers, onClick: onNewWorkspace },
    ],
    [
      { label: 'Bookmark this page', icon: Bookmark, hint: 'Ctrl+D', onClick: onBookmarkPage },
      { label: 'Bookmarks', icon: Bookmark, onClick: () => onPanel('bookmarks') },
      { label: 'History', icon: History, hint: 'Ctrl+H', onClick: () => onPanel('history') },
      { label: 'Downloads', icon: Download, hint: 'Ctrl+J', onClick: () => onPanel('downloads') },
      { label: 'Extensions', icon: Puzzle, onClick: () => onPanel('extensions') },
    ],
    [
      { label: 'Reading mode', icon: BookOpen, onClick: onReader },
      { label: 'Developer tools', icon: SquareTerminal, hint: 'F12', onClick: onDevTools },
    ],
    [
      { label: 'Settings', icon: Settings2, onClick: () => onPanel('settings') },
      { label: 'Privacy dashboard', icon: ShieldCheck, onClick: () => onPanel('privacy') },
      { label: 'Keyboard shortcuts', icon: Keyboard, onClick: () => onPanel('shortcuts') },
      { label: 'About Dusk', icon: Info, onClick: () => onPanel('about') },
    ],
    [{ label: 'Quit Dusk', icon: LogOut, onClick: onQuit, danger: true }],
  ];

  const iconFor = (icon?: React.ElementType) => {
    if (!icon) return undefined;
    const name = (icon as unknown as { displayName?: string }).displayName || (icon as unknown as { name?: string }).name || '';
    const map: Record<string, string> = {
      Plus: 'plus', LockKeyhole: 'lock', Layers: 'layers', Bookmark: 'bookmark',
      History: 'clock', Clock3: 'clock', Download: 'download', Puzzle: 'puzzle',
      BookOpen: 'book', SquareTerminal: 'terminal', Settings2: 'settings',
      ShieldCheck: 'shield', Keyboard: 'keyboard', Info: 'info', LogOut: 'logout',
    };
    return map[name];
  };
  const flatActions = groups.flat();
  const overlayGroups = groups.map((group) =>
    group.map((action) => ({
      label: action.label,
      icon: iconFor(action.icon),
      hint: action.hint,
      danger: action.danger,
      disabled: action.disabled,
      action: `item-${flatActions.indexOf(action)}`,
    } as OverlayItem)),
  );
  useEffect(() => {
    showOverlay({
      kind: 'menu',
      right: Math.max(12, window.innerWidth - x + 4),
      top: Math.max(8, y),
      width: 300,
      groups: overlayGroups.map((items) => ({ items })),
    });
    registerOverlayHandlers({
      onMenuItem: (action: string) => {
        if (action === '__close') { requestClose(); return; }
        const m = /^item-(\d+)$/.exec(action);
        const item = m ? flatActions[Number(m[1])] : undefined;
        if (item && !item.disabled) item.onClick();
        requestClose();
      },
      onOverlayDismiss: () => { hideOverlay(true); requestClose(); },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
