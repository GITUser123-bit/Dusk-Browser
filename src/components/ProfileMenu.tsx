import { useEffect, useRef } from 'react';
import type { Profile } from '../types';
import { showOverlay, hideOverlay, registerOverlayHandlers, type OverlayPanelRow } from '../lib/overlay';

type Props = {
  x: number;
  y: number;
  profile: Profile;
  profileId: string;
  profiles: Profile[];
  isGuest: boolean;
  onClose: () => void;
  onPasswords: () => void;
  onCustomize: () => void;
  onSwitch: (id: string) => void;
  onAdd: () => void;
  onGuest: () => void;
  onManage: () => void;
  onSignOut: () => void;
};

export function ProfileMenu({ x, y, profile, profileId, profiles, isGuest, onClose, onPasswords, onCustomize, onSwitch, onAdd, onGuest, onManage, onSignOut }: Props) {
  const done = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const requestClose = () => {
    if (done.current) return;
    done.current = true;
    hideOverlay(true);
    closeRef.current();
  };
  const handlersRef = useRef({ onPasswords, onCustomize, onSwitch, onAdd, onGuest, onManage, onSignOut });
  handlersRef.current = { onPasswords, onCustomize, onSwitch, onAdd, onGuest, onManage, onSignOut };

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
    const width = 320;
    const left = Math.max(8, Math.min(x, vw - width - 12));
    const others = profiles.filter((item) => item.id !== profileId);
    const rows: OverlayPanelRow[] = [
      { label: 'Passwords', icon: 'key', action: 'passwords' },
      { label: 'Customize profile', icon: 'pencil', action: 'customize' },
    ];
    if (!isGuest) {
      rows.push({ label: '', separator: true });
      if (others.length) {
        for (const other of others) {
          rows.push({ label: `Switch to ${other.name}`, picture: other.avatar || undefined, color: other.avatar ? undefined : other.color, letter: other.name.slice(0, 1).toUpperCase(), action: `switch:${other.id}` });
        }
      } else {
        rows.push({ label: 'Other profiles', hint: 'None yet', action: 'manage' });
      }
      rows.push({ label: 'Add profile', icon: 'plus', action: 'add' });
      rows.push({ label: 'Guest mode', icon: 'guest', action: 'guest' });
      rows.push({ label: 'Manage profiles', icon: 'users', action: 'manage' });
      if (profile.account) rows.push({ label: 'Sign out of this profile', icon: 'logout2', action: 'signout', danger: true });
    } else {
      rows.push({ label: '', separator: true });
      rows.push({ label: 'Manage profiles', icon: 'users', action: 'manage' });
    }
    showOverlay({
      kind: 'panel',
      left,
      top: Math.max(8, y),
      width,
      maxHeight: 560,
      header: {
        name: isGuest ? 'Guest' : profile.name,
        sub: isGuest ? 'Not linked · nothing is saved' : (profile.account || 'Not linked'),
        picture: isGuest ? undefined : (profile.avatar || undefined),
        color: profile.color,
        letter: (isGuest ? 'G' : profile.name.slice(0, 1).toUpperCase()),
      },
      rows,
    });
    registerOverlayHandlers({
      onPanelItem: (action: string) => {
        const h = handlersRef.current;
        if (action === 'passwords') h.onPasswords();
        else if (action === 'customize') h.onCustomize();
        else if (action === 'add') h.onAdd();
        else if (action === 'guest') h.onGuest();
        else if (action === 'manage') h.onManage();
        else if (action === 'signout') h.onSignOut();
        else if (action.startsWith('switch:')) h.onSwitch(action.slice(7));
        requestClose();
      },
      onOverlayDismiss: () => requestClose(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
