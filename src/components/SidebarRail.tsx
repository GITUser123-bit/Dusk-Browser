import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Globe, ListMusic, ListVideo, Pause, Play, Plus, SkipForward, Trash2, X } from 'lucide-react';
import type { MusicApp, Settings, SidebarPosition, SidebarSite, Tab, VideoPlaylist } from '../types';
import { Favicon } from './Favicon';
import { Tooltip } from './Tooltip';
import { Modal, TextInput } from './ui';
import { hostFromUrl } from '../lib/format';
import { showOverlay, hideOverlay, registerOverlayHandlers } from '../lib/overlay';

type Props = {
  settings: Settings;
  /** Actual side after the free-side rule is applied in App. */
  position: SidebarPosition;
  /** Active tab, for the video button (part 2). */
  activeTab?: Tab | null;
  /** Playlist now open in its small window, if any. */
  openPlaylistId?: string | null;
  /** Installed music apps from the one start-up check (part 3). */
  musicApps?: MusicApp[];
  onOpenMusic?: (id: string, anchor: { left: number; top: number; right: number; bottom: number }) => void;
  onOpenMusicWeb?: (id: string, anchor: { left: number; top: number; right: number; bottom: number }) => void;
  onMediaToggle?: () => void;
  onMediaNext?: () => void;
  onOpenSite: (site: SidebarSite) => void;
  onUpdate: (patch: Record<string, unknown>) => void;
  onTogglePlaylist?: (id: string, anchor: { left: number; top: number; right: number; bottom: number }) => void;
  /** Panel pencil asks (via App) for the rename dialog to open. */
  renameRequest?: number;
  renameTargetId?: string | null;
};

type LastAdded = { playlistId: string; playlistName: string; videoId: string; video: { title: string; url: string; site: string } };

function normalizeAddress(input: string): string {
  const value = input.trim();
  if (!value) return '';
  if (/^(https?:\/\/|dusk:\/\/)/i.test(value)) return value;
  if (/^[^\s]+\.[^\s]+$/.test(value) && !/\s/.test(value)) return `https://${value}`;
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`;
}

const newId = () => `sb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Thin icon rail (~48px). Sites, order and position are saved per
 * profile in settings.appearance.sidebar. Click opens the site in
 * the current tab (left click) or a new tab (middle click, Ctrl
 * click, or the Open-in-new-tab button in the editor). Drag a site
 * to reorder it. Names show after a 1 second hover, like every
 * other name in Dusk (see Tooltip.tsx).
 */
export function SidebarRail({ settings, position, activeTab, openPlaylistId, musicApps, onOpenMusic, onOpenMusicWeb, onMediaToggle, onMediaNext, onOpenSite, onUpdate, onTogglePlaylist, renameRequest, renameTargetId }: Props) {
  const sites: SidebarSite[] = settings.appearance.sidebar.sites || [];
  const vertical = position === 'left' || position === 'right';
  const [editing, setEditing] = useState<SidebarSite | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const dragRef = useRef<{ id: string; cleanup: () => void } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [renameTarget, setRenameTarget] = useState<VideoPlaylist | null>(null);
  const [renameName, setRenameName] = useState('');
  const [lastAdded, setLastAdded] = useState<LastAdded | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const videoBtnRef = useRef<HTMLButtonElement>(null);
  const [musicWebOpenId, setMusicWebOpenId] = useState<string | null>(null);
  const musicLongPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const musicLongFiredRef = useRef(false);
  useEffect(() => () => {
    if (musicLongPressRef.current) clearTimeout(musicLongPressRef.current);
  }, []);
  const clearMusicLongPress = () => {
    if (musicLongPressRef.current) clearTimeout(musicLongPressRef.current);
    musicLongPressRef.current = null;
  };
  const armMusicLongPress = (app: MusicApp) => {
    musicLongFiredRef.current = false;
    clearMusicLongPress();
    if (!app.webUrl) return;
    musicLongPressRef.current = setTimeout(() => {
      musicLongFiredRef.current = true;
      setMusicWebOpenId(app.id);
    }, 550);
  };
  const lastAddedRef = useRef<LastAdded | null>(null);
  lastAddedRef.current = lastAdded;
  const playlistsRef = useRef<VideoPlaylist[]>([]);
  playlistsRef.current = settings.appearance.sidebar.playlists || [];
  // Latest active tab for overlay handlers. The effect that registers
  // handlers runs once per position, so it must never read a stale
  // closure copy of the tab.
  const activeTabRef = useRef<Tab | null>(null);
  activeTabRef.current = activeTab || null;
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    dragRef.current?.cleanup();
    dragRef.current = null;
  }, []);

  const saveSites = (next: SidebarSite[]) => {
    onUpdate({ sidebar: { sites: next } });
  };

  const commitOrder = (fromId: string, toIndex: number) => {
    const from = sites.findIndex((site) => site.id === fromId);
    if (from < 0) return;
    const next = [...sites];
    const [item] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, item);
    saveSites(next);
  };

  const insertIndexAt = (clientX: number, clientY: number) => {
    const list = listRef.current;
    if (!list) return sites.length;
    const children = Array.from(list.querySelectorAll<HTMLElement>('[data-site-id]'));
    const draggingId = dragIdRef.current;
    sites.forEach((site) => { void site; });
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      const site = sites[i];
      if (!site || site.id === draggingId) continue;
      const r = el.getBoundingClientRect();
      if (vertical ? clientY < r.top + r.height / 2 : clientX < r.left + r.width / 2) return i;
    }
    void draggingId;
    return sites.length;
  };

  const startDrag = (event: React.PointerEvent, site: SidebarSite) => {
    if (event.button !== 0) return;
    if (dragRef.current) dragRef.current.cleanup();
    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onBlur);
      dragRef.current = null;
    };
    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!active) {
        if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
        active = true;
        dragIdRef.current = site.id;
        setDragId(site.id);
      }
      setDragOverId(site.id);
    };
    const onBlur = () => {
      cleanup();
      dragIdRef.current = null;
      setDragId(null);
      setDragOverId(null);
    };
    const onUp = (upEvent: PointerEvent) => {
      const wasActive = active;
      let target: number | null = null;
      if (wasActive) {
        dragIdRef.current = site.id;
        target = insertIndexAt(upEvent.clientX, upEvent.clientY);
      }
      cleanup();
      dragIdRef.current = null;
      setDragId(null);
      setDragOverId(null);
      if (wasActive && target !== null && target !== undefined) commitOrder(site.id, target);
    };
    dragIdRef.current = site.id;
    dragRef.current = { id: site.id, cleanup };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onBlur);
  };

  const moveSite = (id: string, delta: number) => {
    const from = sites.findIndex((site) => site.id === id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(sites.length - 1, from + delta));
    commitOrder(id, to);
  };

  const addSite = () => {
    setEditing({ id: newId(), title: '', url: '' });
  };

  const saveEditing = () => {
    if (!editing) return;
    const url = normalizeAddress(editing.url);
    if (!url) return;
    const title = editing.title.trim() || hostFromUrl(url) || 'Site';
    const next = sites.some((site) => site.id === editing.id)
      ? sites.map((site) => (site.id === editing.id ? { ...site, title, url } : site))
      : [...sites, { id: editing.id, title, url }];
    saveSites(next);
    setEditing(null);
  };

  // ----- video playlists (part 2) -----
  const playlists: VideoPlaylist[] = settings.appearance.sidebar.playlists || [];
  const showVideoButton = Boolean(activeTab && !activeTab.isInternal && activeTab.hasVideo);

  const savePlaylists = (next: VideoPlaylist[]) => {
    onUpdate({ sidebar: { playlists: next } });
  };

  const currentVideo = () => {
    const tab = activeTabRef.current;
    if (!tab || tab.isInternal) return null;
    const url = tab.url || '';
    if (!url || url.startsWith('dusk://')) return null;
    return {
      title: tab.title || hostFromUrl(url) || 'Video',
      url,
      site: hostFromUrl(url),
    };
  };

  const clearAddMenu = () => {
    setAddMenuOpen(false);
    hideOverlay();
  };

  const showAddedToast = (added: LastAdded) => {
    setAddMenuOpen(false);
    setLastAdded(added);
    const btn = videoBtnRef.current;
    const r = btn ? btn.getBoundingClientRect() : null;
    showOverlay({
      kind: 'addedtoast',
      left: r ? (position === 'left' ? r.right + 8 : position === 'right' ? r.left - 8 : r.left) : 56,
      top: r ? (position === 'top' ? r.bottom + 8 : position === 'bottom' ? r.top - 8 : r.top) : 120,
      message: `Added video to ${added.playlistName}`,
      anchor: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : undefined,
    });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setLastAdded(null);
      hideOverlay();
      toastTimerRef.current = null;
    }, 4500);
  };

  const addVideoToPlaylist = (playlistId: string, video: { title: string; url: string; site: string }) => {
    const id = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const current = playlistsRef.current;
    const target = current.find((pl) => pl.id === playlistId);
    if (!target) return;
    const next = current.map((pl) => (pl.id === playlistId
      ? { ...pl, videos: [...pl.videos, { id, title: video.title, url: video.url, site: video.site, addedAt: Date.now() }] }
      : pl));
    savePlaylists(next);
    showAddedToast({ playlistId, playlistName: target.name, videoId: id, video });
  };

  const moveVideoToPlaylist = (fromId: string, video: { id: string; title: string; url: string; site: string; addedAt: number }, toId: string) => {
    const current = playlistsRef.current;
    const next = current.map((pl) => {
      if (pl.id === fromId) return { ...pl, videos: pl.videos.filter((v) => v.id !== video.id) };
      if (pl.id === toId) return { ...pl, videos: [...pl.videos, video] };
      return pl;
    });
    savePlaylists(next);
    const target = current.find((pl) => pl.id === toId);
    showAddedToast({
      playlistId: toId,
      playlistName: target ? target.name : 'playlist',
      videoId: video.id,
      video: { title: video.title, url: video.url, site: video.site },
    });
  };

  const openAddMenu = () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = null;
    setLastAdded(null);
    const btn = videoBtnRef.current;
    const r = btn ? btn.getBoundingClientRect() : null;
    const items = playlists.map((pl) => ({
      label: pl.name,
      icon: pl.id === 'pl-likes' ? 'heart' : pl.id === 'pl-music' ? 'music' : 'list',
      hint: pl.videos.length ? `${pl.videos.length}` : undefined,
      action: `pl:${pl.id}`,
    }));
    items.push({ label: '', icon: '', hint: undefined, action: '', separator: true } as never);
    items.push({ label: 'New playlist', icon: 'plus', hint: undefined, action: '__new' });
    setAddMenuOpen(true);
    showOverlay({
      kind: 'addmenu',
      left: r ? (position === 'left' ? r.right + 8 : position === 'right' ? r.left - 8 : r.left) : 56,
      top: r ? (position === 'top' ? r.bottom + 8 : position === 'bottom' ? r.top - 8 : r.top) : 120,
      items,
      anchor: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : undefined,
    }, true);
  };

  useEffect(() => {
    registerOverlayHandlers({
      onAddMenuItem: (action: string) => {
        if (action === '__new') {
          clearAddMenu();
          setNewPlaylistName('');
          setNewPlaylistOpen(true);
          return;
        }
        if (action.startsWith('pl:')) {
          const video = currentVideo();
          if (!video) { clearAddMenu(); return; }
          addVideoToPlaylist(action.slice(3), video);
          return;
        }
        if (action.startsWith('move:')) {
          const added = lastAddedRef.current;
          if (!added) { clearAddMenu(); return; }
          const toId = action.slice(5);
          const video = playlistsRef.current
            .find((pl) => pl.id === added.playlistId)?.videos
            .find((v) => v.id === added.videoId);
          if (!video || toId === added.playlistId) { clearAddMenu(); return; }
          moveVideoToPlaylist(added.playlistId, video, toId);
          return;
        }
        clearAddMenu();
      },
      onAddedToastAction: (action: string) => {
        if (action !== '__change') return;
        const added = lastAddedRef.current;
        if (!added) return;
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
        const btn = videoBtnRef.current;
        const r = btn ? btn.getBoundingClientRect() : null;
        const items = playlistsRef.current.map((pl) => ({
          label: pl.name,
          icon: pl.id === 'pl-likes' ? 'heart' : pl.id === 'pl-music' ? 'music' : 'list',
          hint: pl.id === added.playlistId ? 'current' : undefined,
          action: `move:${pl.id}`,
        }));
        items.push({ label: '', icon: '', hint: undefined, action: '', separator: true } as never);
        items.push({ label: 'New playlist', icon: 'plus', hint: undefined, action: '__new' });
        setAddMenuOpen(true);
        showOverlay({
          kind: 'addmenu',
          left: r ? (position === 'left' ? r.right + 8 : position === 'right' ? r.left - 8 : r.left) : 56,
          top: r ? (position === 'top' ? r.bottom + 8 : position === 'bottom' ? r.top - 8 : r.top) : 120,
          items,
          anchor: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : undefined,
        }, true);
      },
      onOverlayDismiss: () => {
        setAddMenuOpen(false);
        setLastAdded(null);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      },
    });
  }, [position]);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = null;
  }, []);

  const renameSeenRef = useRef(0);
  useEffect(() => {
    if (!renameRequest || renameRequest === renameSeenRef.current) return;
    renameSeenRef.current = renameRequest;
    const target = (renameTargetId
      ? playlistsRef.current.find((pl) => pl.id === renameTargetId)
      : null) || null;
    if (target) {
      setRenameTarget(target);
      setRenameName(target.name);
    }
  }, [renameRequest, renameTargetId]);

  const createPlaylist = () => {
    const name = newPlaylistName.trim();
    if (!name) return;
    const pl: VideoPlaylist = { id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, videos: [] };
    const added = lastAddedRef.current;
    setNewPlaylistOpen(false);
    setNewPlaylistName('');
    if (added) {
      const video = playlistsRef.current
        .find((item) => item.id === added.playlistId)?.videos
        .find((v) => v.id === added.videoId);
      if (video) {
        const next = playlistsRef.current.map((item) => {
          if (item.id === added.playlistId) return { ...item, videos: item.videos.filter((v) => v.id !== video.id) };
          return item;
        });
        next.push({ ...pl, videos: [{ ...video }] });
        savePlaylists(next);
        showAddedToast({ playlistId: pl.id, playlistName: pl.name, videoId: video.id, video: { title: video.title, url: video.url, site: video.site } });
        return;
      }
    }
    const current = currentVideo();
    if (current) {
      const id = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const next = [...playlistsRef.current, { ...pl, videos: [{ id, title: current.title, url: current.url, site: current.site, addedAt: Date.now() }] }];
      savePlaylists(next);
      showAddedToast({ playlistId: pl.id, playlistName: pl.name, videoId: id, video: current });
      return;
    }
    savePlaylists([...playlistsRef.current, pl]);
  };

  const saveRename = () => {
    if (!renameTarget) return;
    const name = renameName.trim();
    if (!name) return;
    savePlaylists(playlistsRef.current.map((pl) => (pl.id === renameTarget.id ? { ...pl, name } : pl)));
    setRenameTarget(null);
    setRenameName('');
  };

  const openRename = (pl: VideoPlaylist) => {
    setRenameTarget(pl);
    setRenameName(pl.name);
  };

  const removeEditing = () => {
    if (!editing) return;
    saveSites(sites.filter((site) => site.id !== editing.id));
    setEditing(null);
  };

  return (
    <>
      <div
        ref={listRef}
        className={`sidebar-rail ${vertical ? 'vertical' : 'horizontal'} sidebar-rail-pos-${position}`}
        aria-label="Sidebar sites"
      >
        {sites.map((site) => (
          <Tooltip
            key={site.id}
            text={site.title}
            side={position === 'left' ? 'bottom' : position === 'right' ? 'bottom' : position === 'top' ? 'bottom' : 'top'}
          >
            <button
              type="button"
              className={`sidebar-rail-site ${dragId === site.id ? 'is-dragging' : ''} ${dragOverId === site.id && dragId !== site.id ? 'is-over' : ''}`}
              data-site-id={site.id}
              aria-label={site.title}
              onPointerDown={(event) => startDrag(event, site)}
              onClick={(event) => {
                if (dragIdRef.current && dragIdRef.current !== site.id) return;
                if (dragId) return;
                onOpenSite(site);
                void event;
              }}
              onAuxClick={(event) => {
                if (event.button === 1) onOpenSite({ ...site });
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setEditing(site);
              }}
            >
              <Favicon url={site.url} size={20} />
            </button>
          </Tooltip>
        ))}
        <Tooltip text="Add site" side={position === 'bottom' ? 'top' : 'bottom'}>
          <button type="button" className="sidebar-rail-add" aria-label="Add site" onClick={addSite}>
            <Plus size={17} />
          </button>
        </Tooltip>
        <span className="sidebar-rail-spacer" aria-hidden="true" />
        {playlists.map((pl) => {
          const isOpen = openPlaylistId === pl.id;
          return (
            <Tooltip
              key={pl.id}
              text={pl.name}
              side={position === 'bottom' ? 'top' : 'bottom'}
            >
              <button
                type="button"
                className={`sidebar-rail-playlist ${isOpen ? 'is-active' : ''}`}
                aria-label={pl.name}
                aria-pressed={isOpen}
                onClick={(event) => {
                  const r = event.currentTarget.getBoundingClientRect();
                  onTogglePlaylist?.(pl.id, { left: r.left, top: r.top, right: r.right, bottom: r.bottom });
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  openRename(pl);
                }}
              >
                {pl.id === 'pl-likes' ? <ListVideo size={18} /> : pl.id === 'pl-music' ? <ListMusic size={18} /> : <ListVideo size={18} />}
                <span className="sidebar-rail-count">{pl.videos.length}</span>
              </button>
            </Tooltip>
          );
        })}
        <div className={`sidebar-rail-video-wrap ${showVideoButton ? 'is-visible' : ''}`} aria-hidden={!showVideoButton}>
          <Tooltip text="Add to playlist" side={position === 'bottom' ? 'top' : 'bottom'}>
            <button
              ref={videoBtnRef}
              type="button"
              className="sidebar-rail-video"
              aria-label="Add to playlist"
              tabIndex={showVideoButton ? 0 : -1}
              onClick={openAddMenu}
            >
              <ListVideo size={18} />
            </button>
          </Tooltip>
        </div>
        {(musicApps || []).map((app) => (
          <div key={app.id} className="sidebar-rail-music" data-music-id={app.id}>
            <Tooltip text={app.name} side={position === 'bottom' ? 'top' : 'bottom'}>
              <button
                type="button"
                className="sidebar-rail-music-btn"
                aria-label={app.name}
                title={app.name}
                onPointerDown={() => armMusicLongPress(app)}
                onPointerUp={clearMusicLongPress}
                onPointerLeave={clearMusicLongPress}
                onClick={(event) => {
                  if (musicLongFiredRef.current) { musicLongFiredRef.current = false; return; }
                  const r = event.currentTarget.getBoundingClientRect();
                  onOpenMusic?.(app.id, { left: r.left, top: r.top, right: r.right, bottom: r.bottom });
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  if (app.webUrl) setMusicWebOpenId(app.id);
                }}
              >
                {app.icon ? (
                  <img src={app.icon} alt="" className="sidebar-rail-music-icon" draggable={false} />
                ) : (
                  <span className="sidebar-rail-music-letter" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</span>
                )}
                {app.running && <span className="sidebar-rail-music-dot" aria-hidden="true" />}
              </button>
            </Tooltip>
            {app.webUrl && (
              <>
                <Tooltip text={`${app.name} web player`} side={position === 'bottom' ? 'top' : 'bottom'}>
                  <button
                    type="button"
                    className="sidebar-rail-music-web"
                    aria-label={`${app.name} web player`}
                    onClick={(event) => { setMusicWebOpenId(null); const r = event.currentTarget.getBoundingClientRect(); onOpenMusicWeb?.(app.id, { left: r.left, top: r.top, right: r.right, bottom: r.bottom }); }}
                  >
                    <Globe size={12} />
                  </button>
                </Tooltip>
                {musicWebOpenId === app.id && (
                  <div className="sidebar-rail-music-web-row" role="menu" aria-label={`${app.name} web player`}>
                    <button
                      type="button"
                      className="sidebar-rail-music-web-main"
                      onClick={(event) => { setMusicWebOpenId(null); const r = event.currentTarget.getBoundingClientRect(); onOpenMusicWeb?.(app.id, { left: r.left, top: r.top, right: r.right, bottom: r.bottom }); }}
                    >
                      <Globe size={13} /> Open web player
                    </button>
                    <button
                      type="button"
                      className="sidebar-rail-music-web-close"
                      aria-label="Close web player choice"
                      onClick={() => setMusicWebOpenId(null)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
              </>
            )}
            <div className="sidebar-rail-music-media" aria-label={`${app.name} play or pause`}>
              <Tooltip text={`Play or pause (${app.name})`} side={position === 'bottom' ? 'top' : 'bottom'}>
                <button
                  type="button"
                  className="sidebar-rail-music-media-btn"
                  aria-label={`Play or pause ${app.name}`}
                  onClick={() => onMediaToggle?.()}
                >
                  <Play size={11} />
                </button>
              </Tooltip>
              <Tooltip text="Next song" side={position === 'bottom' ? 'top' : 'bottom'}>
                <button
                  type="button"
                  className="sidebar-rail-music-media-btn"
                  aria-label="Next song"
                  onClick={() => onMediaNext?.()}
                >
                  <SkipForward size={11} />
                </button>
              </Tooltip>
            </div>
          </div>
        ))}
      </div>

      {newPlaylistOpen && (
        <Modal
          title="New playlist"
          onClose={() => setNewPlaylistOpen(false)}
          width={420}
          footer={(
            <>
              <span style={{ flex: 1 }} />
              <button className="button secondary" onClick={() => setNewPlaylistOpen(false)}>
                <X size={14} /> Cancel
              </button>
              <button className="button primary" disabled={!newPlaylistName.trim()} onClick={createPlaylist}>
                Create playlist
              </button>
            </>
          )}
        >
          <div className="sidebar-rail-editor">
            <label>
              Playlist name
              <TextInput
                autoFocus
                value={newPlaylistName}
                placeholder="My videos"
                onChange={(event) => setNewPlaylistName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') createPlaylist(); }}
              />
            </label>
          </div>
        </Modal>
      )}

      {renameTarget && (
        <Modal
          title="Rename playlist"
          onClose={() => setRenameTarget(null)}
          width={420}
          footer={(
            <>
              <span style={{ flex: 1 }} />
              <button className="button secondary" onClick={() => setRenameTarget(null)}>
                <X size={14} /> Cancel
              </button>
              <button className="button primary" disabled={!renameName.trim()} onClick={saveRename}>
                Save name
              </button>
            </>
          )}
        >
          <div className="sidebar-rail-editor">
            <label>
              Playlist name
              <TextInput
                autoFocus
                value={renameName}
                onChange={(event) => setRenameName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') saveRename(); }}
              />
            </label>
            <p className="fine-print">The videos stay in the playlist.</p>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal
          title={sites.some((site) => site.id === editing.id) ? 'Edit site' : 'Add site'}
          onClose={() => setEditing(null)}
          width={420}
          footer={(
            <>
              {sites.some((site) => site.id === editing.id) && (
                <button className="button danger" onClick={removeEditing}>
                  <Trash2 size={14} /> Remove
                </button>
              )}
              <span style={{ flex: 1 }} />
              <button className="button secondary" onClick={() => setEditing(null)}>
                <X size={14} /> Cancel
              </button>
              <button className="button primary" disabled={!editing.url.trim()} onClick={saveEditing}>
                Save
              </button>
            </>
          )}
        >
          <div className="sidebar-rail-editor">
            <label>
              Name
              <TextInput
                autoFocus
                value={editing.title}
                placeholder={hostFromUrl(normalizeAddress(editing.url)) || 'Name'}
                onChange={(event) => setEditing({ ...editing, title: event.target.value })}
              />
            </label>
            <label>
              Address
              <TextInput
                value={editing.url}
                placeholder="example.com"
                onChange={(event) => setEditing({ ...editing, url: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') saveEditing();
                }}
              />
            </label>
            <p className="fine-print">Dusk uses the site's own small picture. Nothing is uploaded.</p>
            {sites.some((site) => site.id === editing.id) && (
              <div className="row-actions" style={{ display: 'flex', gap: 8 }}>
                <button className="button secondary" onClick={() => moveSite(editing.id, -1)}>
                  <ArrowLeft size={14} /> Move left / up
                </button>
                <button className="button secondary" onClick={() => moveSite(editing.id, 1)}>
                  Move right / down <ArrowRight size={14} />
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
