import { useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Bookmark, BookOpen, Clock3, Copy, Download, ExternalLink, History, Layers, Link2, LockKeyhole, LogOut, Pencil, Pin, Plus, Puzzle, Settings2, ShieldCheck, SquareTerminal, Trash2, Volume2, VolumeX, X,
} from 'lucide-react';
import { showOverlay, hideOverlay, registerOverlayHandlers, type OverlayItem } from '../lib/overlay';

export type DropdownItem = {
  label: string;
  icon?: LucideIcon | React.ElementType;
  hint?: string;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  color?: string;
  submenu?: DropdownItem[];
};

const ICON_NAMES = new Map<object, string>();
registerDropdownIcon(Plus, 'plus');
registerDropdownIcon(LockKeyhole, 'lock');
registerDropdownIcon(Layers, 'layers');
registerDropdownIcon(Bookmark, 'bookmark');
registerDropdownIcon(History, 'clock');
registerDropdownIcon(Clock3, 'clock');
registerDropdownIcon(Download, 'download');
registerDropdownIcon(Puzzle, 'puzzle');
registerDropdownIcon(BookOpen, 'book');
registerDropdownIcon(SquareTerminal, 'terminal');
registerDropdownIcon(Settings2, 'settings');
registerDropdownIcon(ShieldCheck, 'shield');
registerDropdownIcon(Pin, 'pin');
registerDropdownIcon(Copy, 'copy');
registerDropdownIcon(Volume2, 'volume');
registerDropdownIcon(VolumeX, 'volumex');
registerDropdownIcon(Link2, 'link');
registerDropdownIcon(X, 'x');
registerDropdownIcon(ExternalLink, 'external');
registerDropdownIcon(Pencil, 'pencil');
registerDropdownIcon(Trash2, 'trash');
registerDropdownIcon(LogOut, 'logout');


function iconName(icon: unknown): string | undefined {
  if (!icon || typeof icon !== 'object') return undefined;
  const name = ICON_NAMES.get(icon as object);
  return name;
}

export function registerDropdownIcon(icon: object, name: string) {
  ICON_NAMES.set(icon, name);
}

export function DropdownMenu({
  x,
  y,
  items,
  onClose,
  minWidth = 210,
}: {
  x: number;
  y: number;
  items: DropdownItem[];
  onClose: () => void;
  minWidth?: number;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const done = useRef(false);
  const hideTimer = useRef<number | null>(null);

  const requestClose = () => {
    if (done.current) return;
    done.current = true;
    closeRef.current();
  };

  useEffect(() => {
    if (hideTimer.current) { window.clearTimeout(hideTimer.current); hideTimer.current = null; }
    done.current = false;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.max(minWidth, 210);
    const left = Math.max(8, Math.min(x, vw - width - 12));
    const top = Math.max(8, Math.min(y, vh - 380));
    const overlayItems: OverlayItem[] = itemsRef.current.map((item, index) => {
      if (item.separator) return { separator: true, label: '', action: `__sep-${index}` };
      return {
        label: item.label,
        icon: item.icon ? iconName(item.icon) : undefined,
        hint: item.hint,
        danger: item.danger,
        disabled: item.disabled,
        checked: item.checked,
        color: item.color,
        action: `item-${index}`,
      };
    });
    showOverlay({ kind: 'dropdown', left, top, minWidth: width, items: overlayItems });
    registerOverlayHandlers({
      onDropdownItem: (action: string) => {
        const m = /^item-(\d+)$/.exec(action);
        if (!m) return;
        const item = itemsRef.current[Number(m[1])];
        if (item && !item.disabled) item.onClick?.();
      },
      onOverlayDismiss: () => requestClose(),
    });
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      if (done.current) return;
      // Defer hiding so React StrictMode's immediate unmount/remount
      // in development does not flash the menu closed. A real unmount
      // leaves the timer running and hides the overlay.
      hideTimer.current = window.setTimeout(() => {
        hideTimer.current = null;
        if (done.current) return;
        hideOverlay();
        done.current = true;
      }, 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
