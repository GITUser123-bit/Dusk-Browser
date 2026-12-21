import { useExit } from './lib/useExit';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Copy,
  ExternalLink,
  Layers,
  Link2,
  PanelTop,
  Pin,
  Plus,
  RotateCcw,
  SquareTerminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  Bookmark as BookmarkType,
  Bootstrap,
  BrowserState,
  DownloadItem,
  DuskEvent,
  ExtensionInfo,
  HistoryEntry,
  MusicApp,
  PanelKind,
  Profile,
  Settings,
  Tab,
  Workspace,
} from './types';
import { invoke, onEvent } from './lib/api';
import { applyTheme, DEFAULT_DUSK_THEME } from './lib/theme';
import {
  showOverlay, hideOverlay, setOverlayFocusable, registerOverlayHandlers,
} from './lib/overlay';
import { TitleBar } from './components/TitleBar';
import { Toolbar } from './components/Toolbar';
import { ExtensionsPanelPopup } from './components/ExtensionsPanelPopup';
import { ProfileMenu } from './components/ProfileMenu';
import { SidebarRail } from './components/SidebarRail';
import { PlaylistPanel } from './components/PlaylistPanel';
import { MusicPanel } from './components/MusicPanel';
import { MainMenu } from './components/MainMenu';
import { DropdownMenu, type DropdownItem } from './components/DropdownMenu';
import { TabSearch } from './components/TabSearch';
import { Logo } from './components/Logo';
import { Modal, TextInput } from './components/ui';
import { NewTab } from './pages/NewTab';
import { Welcome } from './pages/Welcome';
import { SettingsPanel as SettingsPage } from './pages/SettingsPanel';
import { PrivacyDashboard } from './pages/PrivacyDashboard';
import { BookmarksPanel } from './pages/BookmarksPanel';
import { HistoryPanel } from './pages/HistoryPanel';
import { DownloadsPanel } from './pages/DownloadsPanel';
import { ExtensionsPanel } from './pages/ExtensionsPanel';

type MenuPosition = { x: number; y: number };
type TabMenu = MenuPosition & { tab: Tab };
type BookmarkDraft = { id?: string; title: string; url: string; folder: string };
type WorkspaceDraft = { name: string; color: string };
type GroupDraft = { tabId: string; name: string; color: string };
type Toast = { message: string; tone: 'default' | 'error' | 'success' };

const WORKSPACE_COLORS = ['#B9A3FF', '#8ADDD2', '#FFB38A', '#A8D58A', '#F29AC8', '#8CB8FF'];

function deepMerge<T>(base: T, update: unknown): T {
  if (Array.isArray(base) || Array.isArray(update)) return structuredClone(update ?? base) as T;
  if (base && typeof base === 'object' && update && typeof update === 'object') {
    const out = { ...(base as Record<string, unknown>) };
    for (const key of Object.keys(update as Record<string, unknown>)) {
      out[key] = deepMerge((base as Record<string, unknown>)[key], (update as Record<string, unknown>)[key]);
    }
    return out as T;
  }
  return (update === undefined ? base : update) as T;
}

function normalizeUrl(url: string) {
  return url.split('#')[0];
}

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState('');
  const [state, setState] = useState<BrowserState | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([]);
  const [musicApps, setMusicApps] = useState<MusicApp[]>([]);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [menu, setMenu] = useState<MenuPosition | null>(null);
  const menuAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [workspaceMenu, setWorkspaceMenu] = useState<MenuPosition | null>(null);
  const [tabMenu, setTabMenu] = useState<TabMenu | null>(null);
  const tabMenuTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tabSearchOpen, setTabSearchOpen] = useState(false);
  const [extensionsPanel, setExtensionsPanel] = useState<MenuPosition | null>(null);
  const [profileMenu, setProfileMenu] = useState<MenuPosition | null>(null);
  const [customizeProfileOpen, setCustomizeProfileOpen] = useState(false);
  const [customizeName, setCustomizeName] = useState('');
  const [customizeAccount, setCustomizeAccount] = useState('');
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [verifySecret, setVerifySecret] = useState('');
  const [verifyQr, setVerifyQr] = useState('');
  const [verifyStatus, setVerifyStatus] = useState('');
  const [addressActive, setAddressActive] = useState(false);
  const [focusAddressToken, setFocusAddressToken] = useState(0);
  const [htmlFullscreen, setHtmlFullscreen] = useState(false);
  const [bookmarkDraft, setBookmarkDraft] = useState<BookmarkDraft | null>(null);
  const [workspaceDraft, setWorkspaceDraft] = useState<WorkspaceDraft | null>(null);
  const [groupDraft, setGroupDraft] = useState<GroupDraft | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const panelExit = useExit(Boolean(panel), 170);
  // A full-page panel (settings/history/...) draws over the page area.
  // The page view is a native layer above the renderer, so hide it
  // while the panel is mounted; it returns when the panel closes.
  useEffect(() => {
    if (panelExit.mounted) {
      invoke('ui:overlay', { active: true }).catch(() => {});
    } else {
      invoke('ui:overlay', { active: false }).catch(() => {});
    }
  }, [panelExit.mounted]);
  // Video playlist window (part 2). It opens inside the page area.
  // The page view hides while it is open, so an embed can play. It
  // never uses the top overlay window.
  const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null);
  const [openPlaylistAnchor, setOpenPlaylistAnchor] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const openPlaylistIdRef = useRef<string | null>(null);
  openPlaylistIdRef.current = openPlaylistId;
  const [openMusicId, setOpenMusicId] = useState<string | null>(null);
  const [openMusicAnchor, setOpenMusicAnchor] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);
  const [musicMinimized, setMusicMinimized] = useState(false);
  const [childLoading, setChildLoading] = useState(false);
  const [tileDragId, setTileDragId] = useState<string | null>(null);
  const openMusicIdRef = useRef<string | null>(null);
  openMusicIdRef.current = openMusicId;
  useEffect(() => {
    const active = Boolean(openPlaylistId || openMusicId);
    invoke('ui:overlay', { active }).catch(() => {});
    if (!active) {
      invoke('playlist-player:hide').catch(() => {});
      invoke('music-panel:hide').catch(() => {});
      invoke('playlist-player:bounds', { rect: null }).catch(() => {});
      invoke('music-panel:bounds', { rect: null }).catch(() => {});
    }
  }, [openPlaylistId, openMusicId]);
  const [lastPanel, setLastPanel] = useState<PanelKind>(null);
  useEffect(() => { if (panel) setLastPanel(panel); }, [panel]);
  const toastExit = useExit(Boolean(toast), 160);
  const [lastToast, setLastToast] = useState<Toast | null>(null);
  useEffect(() => { if (toast) setLastToast(toast); }, [toast]);

  const areaRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef<BrowserState | null>(null);
  stateRef.current = state;

  const activeTab = state?.tabs.find((tab) => tab.id === state.activeTabId) || null;
  if (typeof window !== 'undefined') { (window as any).__state = state; (window as any).__invoke = invoke; }

  // Close the main menu when the active tab changes or the user presses
  // the pointer anywhere except the menu button itself. The menu button
  // handles its own open/close toggle (see onMenu below) — this listener
  // skips that button so one click never opens and closes at once.
  const activeTabId = state?.activeTabId;
  const firstTabRef = useRef(true);
  useEffect(() => {
    if (firstTabRef.current) { firstTabRef.current = false; return; }
    setMenu(null);
    setExtensionsPanel(null);
    setProfileMenu(null);
  }, [activeTabId]);
  useEffect(() => {
    if (!menu) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[aria-label="Main menu"]')) return;
      setMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [menu]);
  useEffect(() => {
    if (!tabMenu) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      // Clicks inside the overlay menu are handled by the overlay window.
      if (target?.closest('[data-overlay-menu]')) return;
      setTabMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [tabMenu]);

  const isPrivate = state?.isPrivate || false;
  const profileId = boot?.profileId || '';
  const fullscreen = Boolean(state?.window.fullscreen || htmlFullscreen);
  const showWelcome = Boolean(settings && !settings.onboardingComplete);
  const notify = useCallback((message: string, tone: Toast['tone'] = 'default') => {
    setToast({ message, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  }, []);

  // --- Dialogs and toast in the native top-layer window ---
  const draftRef = useRef({ bookmarkDraft, workspaceDraft, groupDraft });
  draftRef.current = { bookmarkDraft, workspaceDraft, groupDraft };

  useEffect(() => {
    registerOverlayHandlers({
      onModalAction: (action, fields) => {
        if (action === '__cancel' || action === '__close') {
          setBookmarkDraft(null); setWorkspaceDraft(null); setGroupDraft(null);
          setOverlayFocusable(false);
          hideOverlay(true);
          return;
        }
        if (action === '__backdrop') {
          // Outside click: close the box, keep nothing typed.
          setBookmarkDraft(null); setWorkspaceDraft(null); setGroupDraft(null);
          setOverlayFocusable(false);
          hideOverlay(true);
          return;
        }
        if (action === 'save-bookmark') void saveBookmark(fields);
        else if (action === 'delete-bookmark') void deleteBookmark();
        else if (action === 'create-workspace') void createWorkspace(fields);
        else if (action === 'create-group') void createGroup(fields);
        setOverlayFocusable(false);
      },
      onOverlayDismiss: () => {
        if (draftRef.current.bookmarkDraft || draftRef.current.workspaceDraft || draftRef.current.groupDraft) {
          setBookmarkDraft(null); setWorkspaceDraft(null); setGroupDraft(null);
          setOverlayFocusable(false);
          hideOverlay(true);
        }
      },
      onPanelClosed: () => setPanel(null),
    });
  }, []);

  useEffect(() => {
    if (bookmarkDraft) {
      // Order matters: modal-mode FIRST (focusable + mouse hold in
      // the main process), THEN focusable, THEN show. The old order
      // showed the box with pass-through mouse events and a
      // non-focusable window: first star click looked dead, typing
      // went nowhere, Cancel/Save could not be clicked.
      invoke('overlay:modal-mode', { active: true }).catch(() => {});
      setOverlayFocusable(true);
      showOverlay({
        kind: 'modal',
        title: bookmarkDraft.id ? 'Edit bookmark' : 'Save bookmark',
        subtitle: bookmarkDraft.url,
        width: 480,
        fields: [
          { key: 'title', label: 'Name', value: bookmarkDraft.title, autofocus: true },
          { key: 'url', label: 'Address', value: bookmarkDraft.url },
          { key: 'folder', label: 'Folder', value: bookmarkDraft.folder },
        ],
        footerButtons: [
          ...(bookmarkDraft.id ? [{ label: 'Delete', action: 'delete-bookmark', kind: 'is-danger' }] : []),
          { label: 'Cancel', action: '__cancel', kind: 'is-secondary' },
          { label: bookmarkDraft.id ? 'Save changes' : 'Save bookmark', action: 'save-bookmark', kind: 'is-primary', disabled: !bookmarkDraft.title || !bookmarkDraft.url },
        ],
      });
    } else if (workspaceDraft) {
      setOverlayFocusable(true);
      showOverlay({
        kind: 'modal', title: 'New workspace',
        subtitle: 'Each workspace keeps its own tabs and tab groups.',
        width: 450,
        fields: [
          { key: 'name', label: 'Name', value: workspaceDraft.name, autofocus: true },
          { key: 'color', label: 'Color (hex)', value: workspaceDraft.color, hint: WORKSPACE_COLORS.join('  /  ') },
        ],
        footerButtons: [
          { label: 'Cancel', action: '__cancel', kind: 'is-secondary' },
          { label: 'Create workspace', action: 'create-workspace', kind: 'is-primary', disabled: !workspaceDraft.name.trim() },
        ],
      });
    } else if (groupDraft) {
      setOverlayFocusable(true);
      showOverlay({
        kind: 'modal', title: 'New tab group',
        subtitle: 'Keep related tabs together and color-coded.',
        width: 450,
        fields: [
          { key: 'name', label: 'Group name', value: groupDraft.name, autofocus: true },
          { key: 'color', label: 'Color (hex)', value: groupDraft.color, hint: WORKSPACE_COLORS.join('  /  ') },
        ],
        footerButtons: [
          { label: 'Cancel', action: '__cancel', kind: 'is-secondary' },
          { label: 'Create group', action: 'create-group', kind: 'is-primary', disabled: !groupDraft.name.trim() },
        ],
      });
    }
  }, [bookmarkDraft, workspaceDraft, groupDraft]);

  useEffect(() => {
    if (!bookmarkDraft && !workspaceDraft && !groupDraft) {
      invoke('overlay:modal-mode', { active: false }).catch(() => {});
    }
  }, [bookmarkDraft, workspaceDraft, groupDraft]);

  useEffect(() => {
    if (toast) {
      showOverlay({ kind: 'toast', message: toast.message, tone: toast.tone });
    } else if (!bookmarkDraft && !workspaceDraft && !groupDraft) {
      hideOverlay();
    }
  }, [toast, bookmarkDraft, workspaceDraft, groupDraft]);


  const refreshHistory = useCallback(async () => {
    const items = await invoke<HistoryEntry[]>('history:list').catch(() => null);
    if (items) setHistory(items);
  }, []);

  const refreshBookmarks = useCallback(async () => {
    const items = await invoke<BookmarkType[]>('bookmarks:list').catch(() => null);
    if (items) setBookmarks(items);
  }, []);

  const refreshDownloads = useCallback(async () => {
    const items = await invoke<DownloadItem[]>('downloads:list').catch(() => null);
    if (items) setDownloads(items);
  }, []);

  const applyBootstrap = useCallback((data: Bootstrap) => {
    setBoot(data);
    setState(data.state);
    setSettings(data.settings);
    setBookmarks(data.bookmarks);
    setDownloads(data.downloads);
    setProfiles(data.profiles);
    setExtensions(data.extensionList);
    setMusicApps(data.musicApps || []);
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await invoke<Bootstrap>('bootstrap');
      applyBootstrap(data);
      await refreshHistory();
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Dusk could not start.');
    }
  }, [applyBootstrap, refreshHistory]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const off = onEvent((event: DuskEvent) => {
      switch (event.type) {
        case 'state':
          setState(event.payload);
          break;
        case 'window-state':
          setState((current) => (current ? { ...current, window: event.payload } : current));
          break;
        case 'settings-changed':
          setSettings(event.payload);
          break;
        case 'bookmarks-changed':
          setBookmarks(event.payload);
          break;
        case 'downloads-changed':
          setDownloads(event.payload);
          break;
        case 'extensions-changed':
          setExtensions(event.payload);
          break;
        case 'music-apps-changed':
          setMusicApps(event.payload);
          break;
        case 'child-loading':
          setChildLoading(Boolean(event.payload.loading));
          break;
        case 'shortcut':
          if (event.payload.action === 'focus-address') setFocusAddressToken((token) => token + 1);
          if (event.payload.action === 'open-history') {
            openPanel('history');
          }
          if (event.payload.action === 'open-downloads') openPanel('downloads');
          if (event.payload.action === 'open-privacy') invoke('tabs:open-privacy', { resetHistory: true }).catch(() => {});
          if (event.payload.action === 'open-settings') invoke('tabs:open-settings', { section: 'general' }).catch(() => {});
          if (event.payload.action === 'bookmark-page') {
            const tab = stateRef.current?.tabs.find((item) => item.id === stateRef.current?.activeTabId);
            if (tab && !tab.isInternal) {
              const existing = bookmarks.find((bookmark) => normalizeUrl(bookmark.url) === normalizeUrl(tab.url));
              setBookmarkDraft(
                existing
                  ? { id: existing.id, title: existing.title, url: existing.url, folder: existing.folder }
                  : { title: tab.title || tab.url, url: tab.url, folder: 'Favorites' },
              );
            }
          }
          if (event.payload.action === 'escape') {
            setMenu(null);
            setWorkspaceMenu(null);
            setTabMenu(null);
            setExtensionsPanel(null);
            setProfileMenu(null);
          }
          break;
        case 'page-error':
          notify(`${event.payload.description || 'Page failed to load'} — ${event.payload.code}`, 'error');
          break;
        case 'html-fullscreen':
          setHtmlFullscreen(event.payload);
          break;
        case 'download-started':
          refreshDownloads();
          break;
        case 'reload-state-requested':
          load();
          break;
        case 'close-menus':
          setMenu(null);
          setWorkspaceMenu(null);
          setTabMenu(null);
          setExtensionsPanel(null);
          setProfileMenu(null);
          break;
        default:
          break;
      }
    });
    return off;
  }, [bookmarks, load, notify, refreshDownloads]);

  useEffect(() => {
    if (!settings) return;
    applyTheme(settings);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme(settings);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [settings]);

  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => refreshHistory(), 800);
    return () => clearTimeout(timer);
  }, [state?.activeTab?.url, refreshHistory]);

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = area.getBoundingClientRect();
        invoke('content:bounds', {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        }).catch(() => {});
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(area);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [state?.window.fullscreen, htmlFullscreen, settings?.appearance.sidebar.enabled, settings?.appearance.sidebar.position, settings?.appearance.tabBarPosition]);

  const updateSettings = useCallback((patch: Record<string, unknown>) => {
    setSettings((current) => (current ? deepMerge(current, patch) : current));
    invoke<Settings>('settings:update', patch)
      .then((next) => setSettings(next))
      .catch((reason) => notify(reason instanceof Error ? reason.message : 'Could not save settings.', 'error'));
  }, [notify]);

  const navigate = useCallback((input: string) => {
    setPanel(null);
    setTabSearchOpen(false);
    setMenu(null);
    setWorkspaceMenu(null);
    setTabMenu(null);
    setExtensionsPanel(null);
    setProfileMenu(null);
    invoke('nav:go', { input }).catch((reason) =>
      notify(reason instanceof Error ? reason.message : 'Navigation failed.', 'error'),
    );
  }, [notify]);

  const openPanel = useCallback((name: string) => {
    setMenu(null);
    setWorkspaceMenu(null);
    setTabMenu(null);
    setExtensionsPanel(null);
    setProfileMenu(null);
    setAddressActive(false);
    const managerUrls: Record<string, string> = {
      history: 'dusk://history',
      bookmarks: 'dusk://bookmarks',
      downloads: 'dusk://downloads',
      extensions: 'dusk://extensions',
    };
    if (managerUrls[name]) {
      setPanel(null);
      invoke('tabs:open-manager', { url: managerUrls[name], resetHistory: true }).catch((reason) =>
        notify(reason instanceof Error ? reason.message : 'Could not open the page.', 'error'),
      );
      return;
    }
    // The Privacy dashboard is its own page in a NEW TAB at
    // dusk://privacy, like Chrome opens its settings pages. It must
    // be checked BEFORE the Settings-section list, because "privacy"
    // is also a Settings section name. Checking Settings first sent
    // this button back to Settings privacy (no visible change), so
    // the button looked dead. The old in-page overlay panel is gone.
    if (name === 'privacy') {
      invoke('tabs:open-privacy', { resetHistory: true }).catch((reason) =>
        notify(reason instanceof Error ? reason.message : 'Could not open the Privacy dashboard.', 'error'),
      );
      return;
    }
    const settingsSections = ['settings', 'general', 'security', 'appearance', 'shortcuts', 'about', 'passwords', 'profiles', 'performance', 'advanced'];
    if (settingsSections.includes(name)) {
      const section = name === 'settings' ? 'general' : name === 'about' ? 'advanced' : name;
      setPanel(null);
      invoke('tabs:open-settings', { section, resetHistory: true }).catch((reason) =>
        notify(reason instanceof Error ? reason.message : 'Could not open Settings.', 'error'),
      );
      return;
    }
    if (['bookmarks', 'history'].includes(name)) {
      // Manager pages open in their own tab; this path is kept for safety.
    }
  }, [notify]);

  const toggleBookmark = useCallback(() => {
    const tab = stateRef.current?.tabs.find((item) => item.id === stateRef.current?.activeTabId);
    if (!tab || tab.isInternal) {
      notify('Open a website before you bookmark it.', 'error');
      return;
    }
    const existing = bookmarks.find((bookmark) => normalizeUrl(bookmark.url) === normalizeUrl(tab.url));
    setBookmarkDraft(
      existing
        ? { id: existing.id, title: existing.title, url: existing.url, folder: existing.folder }
        : { title: tab.title || tab.url, url: tab.url, folder: 'Favorites' },
    );
  }, [bookmarks, notify]);

  const saveBookmark = async (fields?: Record<string, string>) => {
    // The overlay handler that calls this was registered once, so its
    // `bookmarkDraft` closure is the first empty one. Read the live
    // draft from the ref instead; the typed fields win when present.
    const base = draftRef.current.bookmarkDraft || bookmarkDraft;
    const draft = base
      ? { ...base, ...(fields?.title !== undefined ? { title: fields.title } : {}), ...(fields?.url !== undefined ? { url: fields.url } : {}), ...(fields?.folder !== undefined ? { folder: fields.folder } : {}) }
      : base;
    if (!draft?.title || !draft.url) return;
    if (draft.id) await invoke('bookmarks:update', draft);
    else await invoke('bookmarks:add', draft);
    await refreshBookmarks();
    setBookmarkDraft(null);
    hideOverlay(true);
    notify(draft.id ? 'Bookmark updated.' : 'Bookmark saved.', 'success');
  };

  const deleteBookmark = async () => {
    if (!draftRef.current.bookmarkDraft?.id) return;
    await invoke('bookmarks:remove', { id: draftRef.current.bookmarkDraft.id });
    await refreshBookmarks();
    setBookmarkDraft(null);
    hideOverlay(true);
    notify('Bookmark deleted.');
  };

  const createWorkspace = async (fields?: Record<string, string>) => {
    const base = draftRef.current.workspaceDraft || workspaceDraft;
    const draft = base
      ? { ...base, ...(fields?.name !== undefined ? { name: fields.name } : {}), ...(fields?.color !== undefined ? { color: fields.color } : {}) }
      : base;
    if (!draft?.name.trim()) return;
    const workspace = await invoke<Workspace>('workspaces:create', draft);
    await invoke('workspaces:switch', { id: workspace.id });
    setWorkspaceDraft(null);
    notify(`Workspace “${workspace.name}” created.`, 'success');
  };

  const createGroup = async (fields?: Record<string, string>) => {
    const base = draftRef.current.groupDraft || groupDraft;
    const draft = base
      ? { ...base, ...(fields?.name !== undefined ? { name: fields.name } : {}), ...(fields?.color !== undefined ? { color: fields.color } : {}) }
      : base;
    if (!draft || !draft.name.trim()) return;
    await invoke('tabs:activate', { tabId: draft.tabId });
    await invoke('groups:create', { name: draft.name, color: draft.color });
    setGroupDraft(null);
    notify('Tab group created.', 'success');
  };

  const closeOtherTabs = (tabId: string) => {
    const others = state?.tabs.filter((tab) => tab.id !== tabId) || [];
    for (const tab of others) invoke('tabs:close', { tabId: tab.id }).catch(() => {});
  };

  const currentBookmark = activeTab
    ? bookmarks.find((bookmark) => normalizeUrl(bookmark.url) === normalizeUrl(activeTab.url))
    : null;

  const folderOptions = useMemo(
    () => Array.from(new Set(['Favorites', 'Imported', ...bookmarks.map((bookmark) => bookmark.folder)])),
    [bookmarks],
  );

  // Tab bar position and sidebar side. The sidebar takes its chosen
  // side unless the tab bar already uses that side. Then it moves
  // to the free opposite side by itself (right -> left, top ->
  // bottom). The saved choice never changes; only the shown side does.
  const tabBarPosition = settings?.appearance.tabBarPosition || 'top';
  const wantedSidebarSide = settings?.appearance.sidebar.position || 'right';
  const effectiveSidebarSide = ((): 'left' | 'right' | 'top' | 'bottom' => {
    if (wantedSidebarSide === tabBarPosition) {
      if (wantedSidebarSide === 'right') return 'left';
      if (wantedSidebarSide === 'left') return 'right';
      if (wantedSidebarSide === 'top') return 'bottom';
      return 'top';
    }
    return wantedSidebarSide;
  })();
  const playlistsNow = settings?.appearance.sidebar.playlists || [];
  const openPlaylist = playlistsNow.find((pl) => pl.id === openPlaylistId) || null;
  const openMusicApp = musicApps.find((a) => a.id === openMusicId) || null;
  const togglePlaylist = (id: string, anchor: { left: number; top: number; right: number; bottom: number }) => {
    if (openPlaylistIdRef.current === id) {
      setOpenPlaylistId(null);
      setPlayingVideoId(null);
      return;
    }
    setOpenMusicId(null);
    setOpenPlaylistAnchor(anchor);
    setPlayingVideoId(null);
    setOpenPlaylistId(id);
  };
  const toggleMusic = (id: string, anchor: { left: number; top: number; right: number; bottom: number }) => {
    const prev = openMusicIdRef.current;
    if (prev && prev !== id) {
      const prevApp = musicApps.find((a) => a.id === prev);
      if (prevApp?.webUrl) {
        invoke('music-panel:hide').catch(() => {});
        invoke('music-panel:bounds', { rect: null }).catch(() => {});
      }
      setMusicMinimized(false);
    }
    if (openMusicIdRef.current === id) {
      if (musicMinimized) {
        setMusicMinimized(false);
        invoke('music-panel:restore').catch(() => {});
        return;
      }
      setMusicMinimized(true);
      invoke('music-panel:minimize').catch(() => {});
      invoke('music-panel:bounds', { rect: null }).catch(() => {});
      return;
    }
    setMusicMinimized(false);
    setOpenPlaylistId(null);
    setPlayingVideoId(null);
    setOpenMusicAnchor(anchor);
    setOpenMusicId(id);
    const app = musicApps.find((a) => a.id === id);
    if (app?.webUrl) {
      setChildLoading(true);
      invoke('music-apps:web', { id }).catch((reason) => {
        setChildLoading(false);
        notify(reason instanceof Error ? reason.message : 'Could not open the web player.', 'error');
      });
    }
  };
  const onTileDrop = (tabId: string, clientX: number, clientY: number): boolean => {
    const zoneEl = document.elementFromPoint(clientX, clientY)?.closest('.tile-drop-zone') as HTMLElement | null;
    const zone = zoneEl?.dataset.zone || '';
    if (!zone) {
      invoke('ui:tile-drag', { active: false }).catch(() => {});
      return false;
    }
    const existing = (state?.tileLayout?.tabs || []).filter((id) => id !== tabId);
    const other = existing[0] || (state?.activeTabId && state.activeTabId !== tabId ? state.activeTabId : state?.tabs.find((t) => t.id !== tabId)?.id);
    const others = existing.length ? existing.slice(0, 2) : (other ? [other] : []);
    let mode: 'split2' | 'columns' | 'left-full' | 'right-full' = 'split2';
    let tabs: string[] = [];
    if (zone === 'left' || zone === 'right') {
      mode = 'split2';
      tabs = zone === 'left' ? [tabId, others[0] || tabId] : [others[0] || tabId, tabId];
    } else if (zone === 'left-third' || zone === 'center-third' || zone === 'right-third') {
      mode = 'columns';
      if (zone === 'left-third') tabs = [tabId, others[0] || tabId, others[1] || others[0] || tabId];
      else if (zone === 'center-third') tabs = [others[0] || tabId, tabId, others[1] || others[0] || tabId];
      else tabs = [others[0] || tabId, others[1] || others[0] || tabId, tabId];
    } else if (zone === 'left-full') {
      mode = 'left-full';
      tabs = [tabId, others[0] || tabId, others[1] || others[0] || tabId];
    } else if (zone === 'right-full') {
      mode = 'right-full';
      tabs = [others[0] || tabId, others[1] || others[0] || tabId, tabId];
    }
    tabs = [...new Set(tabs)].slice(0, 3);
    if (tabs.length < 2 || tabs.includes(undefined as unknown as string)) {
      invoke('ui:tile-drag', { active: false }).catch(() => {});
      return false;
    }
    invoke('tabs:set-tile-layout', { mode, tabIds: tabs }).catch((reason) => notify(reason instanceof Error ? reason.message : 'Could not tile tabs.', 'error'));
    invoke('ui:tile-drag', { active: false }).catch(() => {});
    return true;
  };

  // Rename is handled by SidebarRail's own dialog (same look for
  // the sidebar button and the panel pencil). App only mirrors the
  // request through this ref so the panel pencil can reach it.
  const renameRequestRef = useRef<string | null>(null);
  const [renameRequest, setRenameRequest] = useState(0);
  const renamePlaylistById = (id: string) => {
    renameRequestRef.current = id;
    setRenameRequest((n) => n + 1);
  };
  const removeVideoFromPlaylist = (playlistId: string, videoId: string) => {
    const next = playlistsNow.map((pl) => (pl.id === playlistId
      ? { ...pl, videos: pl.videos.filter((v) => v.id !== videoId) }
      : pl));
    updateSettings({ appearance: { sidebar: { playlists: next } } });
    if (playingVideoId === videoId) setPlayingVideoId(null);
  };
  const sidebarEnabledNow = Boolean(settings?.appearance.sidebar.enabled) && !fullscreen;
  const sidebarRail = sidebarEnabledNow ? (
    <SidebarRail
      settings={settings!}
      position={effectiveSidebarSide}
      activeTab={activeTab}
      openPlaylistId={openPlaylistId}
      musicApps={musicApps}
      onOpenMusic={(id, anchor) => toggleMusic(id, anchor)}
      onOpenMusicWeb={(id, anchor) => toggleMusic(id, anchor)}
      onMediaToggle={() => invoke('music-apps:media-toggle').catch(() => {})}
      onOpenSite={(site) => navigate(site.url)}
      onUpdate={(patch) => updateSettings({ appearance: patch })}
      onTogglePlaylist={togglePlaylist}
      renameRequest={renameRequest}
      renameTargetId={renameRequestRef.current}
    />
  ) : null;
  const nativeUiVisible = !fullscreen;

  if (!boot || !state || !settings) {
    return (
      <div className="boot-screen">
        <Logo size={56} withWordmark />
        {error ? (
          <div className="boot-error">
            <p>{error}</p>
            <button className="button primary" onClick={load}>
              Try again
            </button>
          </div>
        ) : (
          <div className="boot-loader">
            <span />
            <p>Preparing your browser…</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`app tabbar-${tabBarPosition} ${fullscreen ? 'is-fullscreen' : ''} ${isPrivate ? 'is-private-window' : ''}`}
      data-reduced-motion={settings.appearance.reducedMotion}
    >
      <div className="app-frame">
      <div className="app-col">
      {!fullscreen && (
        <div className="chrome">
          <TitleBar
            state={state}
            position={tabBarPosition}
            tooltipSide={tabBarPosition === 'bottom' ? 'top' : 'bottom'}
            onNewTab={() => invoke('tabs:new')}
            onActivate={(tabId) => invoke('tabs:activate', { tabId })}
            onClose={(tabId) => invoke('tabs:close', { tabId })}
            onMove={(tabId, index) => invoke('tabs:move', { tabId, index })}
            onTileDragStart={(tabId) => {
              setTileDragId(tabId);
              invoke('ui:tile-drag', { active: true }).catch(() => {});
            }}
            onTileDragEnd={(tabId, x, y, armed) => {
              if (armed) {
                setTileDragId(null);
                invoke('ui:tile-drag', { active: false }).catch(() => {});
                return false;
              }
              const tiled = onTileDrop(tabId, x, y);
              setTileDragId(null);
              invoke('ui:tile-drag', { active: false }).catch(() => {});
              return tiled;
            }}
            onTabMenu={(event, tab) => {
              event.preventDefault();
              event.stopPropagation();
              if (tabMenuTimer.current) { clearTimeout(tabMenuTimer.current); tabMenuTimer.current = null; }
              const x = event.clientX;
              const y = event.clientY;
              setTabMenu(null);
              tabMenuTimer.current = setTimeout(() => setTabMenu({ x, y, tab }), 60);
            }}
            onTabSearch={() => setTabSearchOpen(true)}
            onWorkspaceMenu={(event) => {
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              setWorkspaceMenu({ x: rect.left, y: rect.bottom + 6 });
            }}
            onMinimize={() => invoke('window:minimize')}
            onMaximize={() => invoke('window:maximize')}
            onWindowClose={() => invoke('window:close')}
          />
          <Toolbar
            state={state}
            settings={settings}
            bookmarks={bookmarks}
            history={history}
            downloads={downloads}
            focusAddressToken={focusAddressToken}
            menuOpen={Boolean(menu)}
            onNavigate={navigate}
            onAddressActive={setAddressActive}
            onMenu={(event) => {
              // Toggle on the one open/closed flag (`menu`). A second
              // click closes the menu and it stays closed: App clears the
              // flag, MainMenu unmounts, and its cleanup hides the native
              // overlay window. Never re-open on the closing click.
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              menuAnchorRef.current = { x: rect.right, y: rect.bottom + 7 };
              setMenu((current) => {
                // Closing the menu also hides the overlay at once; the
                // guard in lib/overlay.ts stops other kinds hiding it.
                if (current) hideOverlay(true);
                return current ? null : menuAnchorRef.current;
              });
            }}
            onPanel={(name) => openPanel(name)}
            onExtensionsPanel={(event) => {
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              setProfileMenu(null);
              setExtensionsPanel((current) => {
                if (current) { hideOverlay(true); return null; }
                return { x: rect.right, y: rect.bottom + 7 };
              });
            }}
            extensionsPanelOpen={Boolean(extensionsPanel)}
            pinnedExtensions={(settings.extensions.pinned || []).map((id) => extensions.find((item) => item.id === id)).filter(Boolean) as ExtensionInfo[]}
            onOpenPinnedExtension={(id) => invoke('extensions:open', { id }).catch((reason) => notify(reason instanceof Error ? reason.message : 'Could not open the extension.', 'error'))}
            profile={state.profile}
            profileId={profileId}
            isGuest={profileId === 'guest' || isPrivate}
            onProfileMenu={(event) => {
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              setExtensionsPanel(null);
              setProfileMenu((current) => {
                if (current) { hideOverlay(true); return null; }
                return { x: rect.right, y: rect.bottom + 7 };
              });
            }}
            profileMenuOpen={Boolean(profileMenu)}
            onToggleSidebar={() => updateSettings({ appearance: { sidebar: { enabled: !settings.appearance.sidebar.enabled } } })}
            onToggleBookmark={toggleBookmark}
            onReload={() => invoke(activeTab?.loading ? 'nav:stop' : 'nav:reload')}
            onBack={() => invoke('nav:back')}
            onForward={() => invoke('nav:forward')}
            onHome={() => invoke('nav:home')}
            onReader={() => invoke('reader:toggle')}
          />
        </div>
      )}

      {effectiveSidebarSide === 'top' && sidebarRail}

      <div className="app-body">
        {effectiveSidebarSide === 'left' && sidebarRail}

        <div className="browser-area" ref={areaRef}>
          {state.tileLayout && state.tileLayout.tabs.length === 2 && ['split2','left-half','right-half','left-small','right-small'].includes(state.tileLayout.mode) && (
            <div
              className="tile-divider"
              style={{ left: `${Math.round((state.tileLayout.ratio ?? 0.5) * 1000) / 10}%` }}
              onMouseDown={(event) => {
                event.preventDefault();
                document.body.classList.add('tile-resizing');
                const area = areaRef.current;
                if (!area) return;
                const rect = area.getBoundingClientRect();
                const startX = event.clientX;
                const startRatio = state.tileLayout?.ratio ?? 0.5;
                const onMove = (moveEvent: MouseEvent) => {
                  const dx = moveEvent.clientX - startX;
                  const next = Math.min(0.85, Math.max(0.15, startRatio + dx / rect.width));
                  invoke('tabs:set-tile-ratio', { ratio: next }).catch(() => {});
                };
                const onUp = () => {
                  document.body.classList.remove('tile-resizing');
                  window.removeEventListener('mousemove', onMove);
                  window.removeEventListener('mouseup', onUp);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
              }}
            />
          )}
          {state.tileLayout && state.tileLayout.tabs.length === 3 && state.tileLayout.mode === 'columns' && (
            <>
              <div
                className="tile-divider"
                style={{ left: `${Math.round(((state.tileLayout.ratio ?? 1/3)) * 1000) / 10}%` }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  const area = areaRef.current;
                  if (!area) return;
                  const rect = area.getBoundingClientRect();
                  const startX = event.clientX;
                  const startRatio = state.tileLayout?.ratio ?? 1/3;
                  const onMove = (moveEvent: MouseEvent) => {
                    const dx = moveEvent.clientX - startX;
                    const next = Math.min(0.7, Math.max(0.15, startRatio + dx / rect.width));
                    invoke('tabs:set-tile-ratio', { ratio: next }).catch(() => {});
                  };
                  const onUp = () => { document.body.classList.remove('tile-resizing'); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
                  window.addEventListener('mousemove', onMove);
                  window.addEventListener('mouseup', onUp);
                }}
              />
              <div
                className="tile-divider"
                style={{ left: `${Math.round(((state.tileLayout.ratio ?? 1/3) + (state.tileLayout.ratio2 ?? 1/3)) * 1000) / 10}%` }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  const area = areaRef.current;
                  if (!area) return;
                  const rect = area.getBoundingClientRect();
                  const startX = event.clientX;
                  const startRatio2 = state.tileLayout?.ratio2 ?? 1/3;
                  const startRatio1 = state.tileLayout?.ratio ?? 1/3;
                  const onMove = (moveEvent: MouseEvent) => {
                    const dx = moveEvent.clientX - startX;
                    const next2 = Math.min(0.7, Math.max(0.15, startRatio2 + dx / rect.width));
                    invoke('tabs:set-tile-ratio', { ratio2: next2 }).catch(() => {});
                    void startRatio1;
                  };
                  const onUp = () => { document.body.classList.remove('tile-resizing'); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
                  window.addEventListener('mousemove', onMove);
                  window.addEventListener('mouseup', onUp);
                }}
              />
            </>
          )}
          {state.tileLayout && state.tileLayout.tabs.length >= 2 && state.tileLayout.mode === 'center' && (
            <div
              className="tile-resize-handle"
              style={{
                left: `${((1 + (state.tileLayout.centerW ?? 0.6)) / 2) * 100}%`,
                top: `${((1 + (state.tileLayout.centerH ?? 0.6)) / 2) * 100}%`,
              }}
              onMouseDown={(event) => {
                event.preventDefault();
                document.body.classList.add('tile-resizing');
                const area = areaRef.current;
                if (!area) return;
                const rect = area.getBoundingClientRect();
                const startX = event.clientX;
                const startY = event.clientY;
                const startW = state.tileLayout?.centerW ?? 0.6;
                const startH = state.tileLayout?.centerH ?? 0.6;
                const onMove = (moveEvent: MouseEvent) => {
                  const dw = (moveEvent.clientX - startX) / rect.width;
                  const dh = (moveEvent.clientY - startY) / rect.height;
                  const nextW = Math.min(0.85, Math.max(0.3, startW + dw * 2));
                  const nextH = Math.min(0.85, Math.max(0.3, startH + dh * 2));
                  invoke('tabs:set-tile-ratio', { centerW: nextW, centerH: nextH }).catch(() => {});
                };
                const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
              }}
            />
          )}
          {tileDragId && (
            <div className="tile-drop-layer" role="group" aria-label="Tile zones">
              <div className="tile-drop-zone" data-zone="left"><span>Left</span></div>
              <div className="tile-drop-zone" data-zone="right"><span>Right</span></div>
              <div className="tile-drop-zone tile-drop-zone-third" data-zone="left-third"><span>Left</span></div>
              <div className="tile-drop-zone tile-drop-zone-third" data-zone="center-third"><span>Center</span></div>
              <div className="tile-drop-zone tile-drop-zone-third" data-zone="right-third"><span>Right</span></div>
            </div>
          )}
          {activeTab?.isInternal && activeTab?.url === 'dusk://newtab' && (
            <NewTab
              settings={settings}
              history={history}
              bookmarks={bookmarks}
              onNavigate={navigate}
              onSettings={(section) => openPanel(section || 'settings')}
              onUpdate={(patch) => updateSettings({ appearance: patch })}
            />
          )}

          {activeTab?.url?.startsWith('dusk://settings') && (
            <SettingsPage
              key={`${activeTab.id}-${activeTab.reloadToken || 0}`}
              settings={settings}
              state={state}
              profiles={profiles}
              extensions={extensions}
              downloads={downloads}
              versions={boot.versions}
              url={activeTab.url}
              reloadToken={activeTab.reloadToken || 0}
              onUpdate={updateSettings}
              onPrivacy={() => openPanel('privacy')}
              onDownloads={() => openPanel('downloads')}
              onExtensions={(next) => setExtensions(next)}
              onProfiles={(next) => setProfiles(next)}
              onBookmarksRefresh={refreshBookmarks}
              onDataRefresh={async () => {
                await load();
                await refreshHistory();
                await refreshBookmarks();
                await refreshDownloads();
              }}
            />
          )}

          {activeTab?.url === 'dusk://bookmarks' && (
            <BookmarksPanel key={`${activeTab.id}-bm`} bookmarks={bookmarks} currentTab={activeTab} onNavigate={navigate} onRefresh={refreshBookmarks} onOverlayChange={() => {}} />
          )}

          {activeTab?.url === 'dusk://history' && (
            <HistoryPanel key={`${activeTab.id}-hi`} history={history} onNavigate={navigate} onRefresh={refreshHistory} />
          )}

          {activeTab?.url === 'dusk://downloads' && (
            <DownloadsPanel key={`${activeTab.id}-dl`} downloads={downloads} onOpenSettings={() => { invoke('tabs:open-settings', { section: 'downloads' }).catch(() => {}); }} />
          )}

          {activeTab?.url === 'dusk://extensions' && (
            <ExtensionsPanel key={`${activeTab.id}-ex`} extensions={extensions} onExtensions={(next) => setExtensions(next)} />
          )}

          {activeTab?.url === 'dusk://privacy' && (
            <PrivacyDashboard
              key={`${activeTab.id}-priv`}
              state={state}
              onClose={() => invoke('tabs:close', { tabId: activeTab.id }).catch(() => {})}
              onDataChanged={async () => {
                await refreshHistory();
                await refreshDownloads();
              }}
              onOpenSettings={() => {
                invoke('tabs:open-settings', { section: 'privacy' }).catch(() => {});
              }}
            />
          )}

          {openPlaylist && (
            <PlaylistPanel
              playlist={openPlaylist}
              side={effectiveSidebarSide}
              anchorRect={openPlaylistAnchor}
              playingId={playingVideoId}
              onPlay={(videoId) => setPlayingVideoId(videoId)}
              onClose={() => { setOpenPlaylistId(null); setPlayingVideoId(null); }}
              onRename={() => renamePlaylistById(openPlaylist.id)}
              onRemoveVideo={(videoId) => removeVideoFromPlaylist(openPlaylist.id, videoId)}
            />
          )}

          {openMusicApp && !musicMinimized && (
            <MusicPanel
              app={openMusicApp}
              side={effectiveSidebarSide}
              anchorRect={openMusicAnchor}
              onClose={() => { setOpenMusicId(null); setMusicMinimized(false); invoke('music-panel:hide').catch(() => {}); invoke('music-panel:bounds', { rect: null }).catch(() => {}); }}
              onBounds={(rect) => { invoke('music-panel:bounds', { rect }).catch(() => {}); }}
              onLoading={(loading) => { setChildLoading(loading); }}
              onMinimize={() => { setMusicMinimized(true); invoke('music-panel:minimize').catch(() => {}); invoke('music-panel:bounds', { rect: null }).catch(() => {}); }}
            />
          )}
          {openMusicApp?.webUrl && childLoading && (
            <div className="music-panel-loading" role="status" aria-label="Loading web player">
              <span className="music-panel-spinner" aria-hidden="true" />
              Loading {openMusicApp.name}…
            </div>
          )}

          {(isPrivate || profileId === 'guest') && (
            <div className="private-corner" title="Private windows use a temporary session">
              <span className="private-corner-dot" /> {profileId === 'guest' ? 'You are browsing as a guest' : 'Private browsing'}
            </div>
          )}
        </div>

        {effectiveSidebarSide === 'right' && sidebarRail}
      </div>

      {effectiveSidebarSide === 'bottom' && sidebarRail}
      </div>
      </div>

      {menu && (
        <MainMenu
          x={menu.x}
          y={menu.y}
          onClose={closeMenu}
          onNewTab={() => invoke('tabs:new')}
          onNewPrivate={() => invoke('window:new-private')}
          onNewWorkspace={() => setWorkspaceDraft({ name: '', color: WORKSPACE_COLORS[0] })}
          onPanel={openPanel}
          onReader={() => invoke('reader:toggle')}
          onDevTools={() => invoke('nav:devtools')}
          onBookmarkPage={toggleBookmark}
          onQuit={() => invoke('app:quit')}
        />
      )}

      {workspaceMenu && (
        <DropdownMenu
          x={workspaceMenu.x}
          y={workspaceMenu.y}
          minWidth={240}
          onClose={() => setWorkspaceMenu(null)}
          items={[
            ...state.workspaces.map((workspace) => ({
              label: workspace.name,
              color: workspace.color,
              checked: workspace.id === state.activeWorkspaceId,
              onClick: () => invoke('workspaces:switch', { id: workspace.id }),
            })),
            { label: '', separator: true } as DropdownItem,
            {
              label: 'New workspace',
              icon: Plus,
              onClick: () => setWorkspaceDraft({ name: '', color: WORKSPACE_COLORS[state.workspaces.length % WORKSPACE_COLORS.length] }),
            },
            {
              label: 'Rename current workspace',
              icon: Layers,
              onClick: async () => {
                const current = state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId);
                const name = window.prompt('Workspace name', current?.name || 'Workspace');
                if (name?.trim()) await invoke('workspaces:rename', { id: state.activeWorkspaceId, name: name.trim() });
              },
            },
            {
              label: 'Change workspace color',
              icon: PaletteIcon,
              onClick: async () => {
                const current = state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId);
                const color = window.prompt('Workspace color (HEX)', current?.color || '#B9A3FF');
                if (color && /^#[0-9a-f]{6}$/i.test(color.trim())) {
                  await invoke('workspaces:rename', {
                    id: state.activeWorkspaceId,
                    name: current?.name,
                    color: color.trim().toUpperCase(),
                  });
                } else if (color) notify('Use a six-digit HEX color, such as #B9A3FF.', 'error');
              },
            },
            { label: '', separator: true } as DropdownItem,
            {
              label: 'Delete current workspace',
              icon: Trash2,
              danger: true,
              onClick: async () => {
                if (!window.confirm('Delete this workspace and its saved tab list?')) return;
                await invoke('workspaces:delete', { id: state.activeWorkspaceId }).catch((reason) =>
                  notify(reason instanceof Error ? reason.message : 'Could not delete workspace.', 'error'),
                );
              },
            },
          ]}
        />
      )}

      {tabMenu && (
        <DropdownMenu
          x={tabMenu.x}
          y={tabMenu.y}
          minWidth={240}
          onClose={() => setTabMenu(null)}
          items={[
            { label: 'New tab', icon: Plus, onClick: () => invoke('tabs:new') },
            {
              label: tabMenu.tab.pinned ? 'Unpin tab' : 'Pin tab',
              icon: Pin,
              onClick: () => invoke('tabs:pin', { tabId: tabMenu.tab.id }),
            },
            { label: 'Tile', separator: true } as DropdownItem,
            { label: 'Tile', disabled: true } as DropdownItem,
            {
              label: 'Left half',
              icon: PanelTop,
              onClick: () => {
                const _s = stateRef.current || state;
                const other = _s?.activeTabId && _s.activeTabId !== tabMenu.tab.id
                  ? _s.activeTabId
                  : _s?.tabs.find((tab) => tab.id !== tabMenu.tab.id)?.id;
                if (other) invoke('tabs:set-tile-layout', { mode: 'left-half', tabIds: [tabMenu.tab.id, other] }).catch(() => {});
              },
            },
            {
              label: 'Right half',
              icon: PanelTop,
              onClick: () => {
                const _s = stateRef.current || state;
                const other = _s?.activeTabId && _s.activeTabId !== tabMenu.tab.id
                  ? _s.activeTabId
                  : _s?.tabs.find((tab) => tab.id !== tabMenu.tab.id)?.id;
                if (other) invoke('tabs:set-tile-layout', { mode: 'right-half', tabIds: [tabMenu.tab.id, other] }).catch(() => {});
              },
            },
            {
              label: 'Centre',
              icon: PanelTop,
              onClick: () => {
                const _s = stateRef.current || state;
                const other = _s?.activeTabId && _s.activeTabId !== tabMenu.tab.id
                  ? _s.activeTabId
                  : _s?.tabs.find((tab) => tab.id !== tabMenu.tab.id)?.id;
                if (other) invoke('tabs:set-tile-layout', { mode: 'center', tabIds: [tabMenu.tab.id, other] }).catch(() => {});
              },
            },
            {
              label: 'Left small',
              icon: PanelTop,
              onClick: () => {
                const _s = stateRef.current || state;
                const other = _s?.activeTabId && _s.activeTabId !== tabMenu.tab.id
                  ? _s.activeTabId
                  : _s?.tabs.find((tab) => tab.id !== tabMenu.tab.id)?.id;
                if (other) invoke('tabs:set-tile-layout', { mode: 'left-small', tabIds: [tabMenu.tab.id, other] }).catch(() => {});
              },
            },
            {
              label: 'Right small',
              icon: PanelTop,
              onClick: () => {
                const _s = stateRef.current || state;
                const other = _s?.activeTabId && _s.activeTabId !== tabMenu.tab.id
                  ? _s.activeTabId
                  : _s?.tabs.find((tab) => tab.id !== tabMenu.tab.id)?.id;
                if (other) invoke('tabs:set-tile-layout', { mode: 'right-small', tabIds: [tabMenu.tab.id, other] }).catch(() => {});
              },
            },
            {
              label: 'Full',
              icon: PanelTop,
              onClick: () => invoke('tabs:untile', { tabId: tabMenu.tab.id }).catch(() => {}),
            },
            {
              label: 'Untile all',
              icon: X,
              onClick: () => invoke('tabs:clear-tile-layout').catch(() => {}),
            },
            { label: 'Duplicate tab', icon: Copy, onClick: () => invoke('tabs:duplicate', { tabId: tabMenu.tab.id }) },
            {
              label: tabMenu.tab.muted ? 'Unmute tab' : 'Mute tab',
              icon: tabMenu.tab.muted ? Volume2 : VolumeX,
              onClick: () => invoke('tabs:mute', { tabId: tabMenu.tab.id }),
            },
            {
              label: 'Copy link',
              icon: Link2,
              disabled: tabMenu.tab.isInternal,
              onClick: () => invoke('clipboard:write', { text: tabMenu.tab.url }),
            },
            { label: '', separator: true },
            {
              label: 'Add tab to a new group',
              icon: Layers,
              onClick: () => setGroupDraft({ tabId: tabMenu.tab.id, name: 'New group', color: '#B9A3FF' }),
            },
            ...state.groups.map((group) => ({
              label: group.name,
              color: group.color,
              checked: tabMenu.tab.groupId === group.id,
              onClick: () => invoke('groups:assign', { tabId: tabMenu.tab.id, groupId: group.id }),
            })),
            ...(tabMenu.tab.groupId
              ? [
                  {
                    label: 'Remove from group',
                    icon: X,
                    onClick: () => invoke('groups:assign', { tabId: tabMenu.tab.id, groupId: null }),
                  },
                  {
                    label: 'Rename group',
                    icon: Layers,
                    onClick: async () => {
                      const group = state.groups.find((item) => item.id === tabMenu.tab.groupId);
                      const name = window.prompt('Tab group name', group?.name || 'Group');
                      if (name?.trim() && group) await invoke('groups:update', { id: group.id, name: name.trim() });
                    },
                  },
                ]
              : []),
            { label: '', separator: true },
            {
              label: 'Developer tools',
              icon: SquareTerminal,
              onClick: async () => {
                await invoke('tabs:activate', { tabId: tabMenu.tab.id });
                await invoke('nav:devtools');
              },
            },
            { label: 'Close other tabs', icon: X, onClick: () => closeOtherTabs(tabMenu.tab.id) },
            {
              label: 'Close tab',
              icon: X,
              danger: true,
              onClick: () => invoke('tabs:close', { tabId: tabMenu.tab.id }),
            },
          ]}
        />
      )}

      {tabSearchOpen && (
        <TabSearch
          state={state}
          onClose={() => setTabSearchOpen(false)}
          onActivate={(id) => invoke('tabs:activate', { tabId: id })}
          onCloseTab={(id) => invoke('tabs:close', { tabId: id })}
        />
      )}

      {/* Drawn in the native top-layer window (see effects above). */}

      {/* Drawn in the native top-layer window (see effects above). */}

      {/* Drawn in the native top-layer window (see effects above). */}

      {extensionsPanel && (
        <ExtensionsPanelPopup
          x={extensionsPanel.x}
          y={extensionsPanel.y}
          extensions={extensions}
          onClose={() => setExtensionsPanel(null)}
          onExtensions={(next) => setExtensions(next)}
          onOpenPage={() => openPanel('extensions')}
          notify={notify}
        />
      )}

      {profileMenu && (
        <ProfileMenu
          x={profileMenu.x}
          y={profileMenu.y}
          profile={state.profile}
          profileId={profileId}
          profiles={profiles.length ? profiles : [state.profile]}
          isGuest={profileId === 'guest' || isPrivate}
          onClose={() => setProfileMenu(null)}
          onPasswords={() => openPanel('passwords')}
          onCustomize={() => { setCustomizeName(state.profile.name || ''); setCustomizeAccount(state.profile.account || ''); setVerifyEmail(state.profile.account || ''); setVerifyCode(''); setVerifySecret(''); setVerifyQr(''); setVerifyStatus(''); setCustomizeProfileOpen(true); }}
          onSwitch={(id) => invoke('profiles:switch', { id }).catch((reason) => notify(reason instanceof Error ? reason.message : 'Could not switch profile.', 'error'))}
          onAdd={async () => {
            const name = window.prompt('New profile name', 'New profile');
            if (!name?.trim()) return;
            try {
              const created = await invoke<Profile>('profiles:create', { name: name.trim() });
              setProfiles((current) => (current.some((item) => item.id === created.id) ? current : [...current, created]));
              await invoke('profiles:switch', { id: created.id });
            } catch (reason) {
              notify(reason instanceof Error ? reason.message : 'Could not add a profile.', 'error');
            }
          }}
          onGuest={() => invoke('profiles:switch', { id: 'guest' }).catch((reason) => notify(reason instanceof Error ? reason.message : 'Could not open guest mode.', 'error'))}
          onManage={() => invoke('profiles:manage').catch((reason) => notify(reason instanceof Error ? reason.message : 'Could not open profiles.', 'error'))}
          onSignOut={async () => {
            try {
              await invoke('profiles:sign-out', { id: profileId || state.profile.id });
              notify('Signed out of this profile.');
            } catch (reason) {
              notify(reason instanceof Error ? reason.message : 'Could not sign out.', 'error');
            }
          }}
        />
      )}

      {customizeProfileOpen && (
        <Modal
          title="Customize profile"
          subtitle="This stays on this device."
          onClose={() => setCustomizeProfileOpen(false)}
          width={460}
          footer={<>
            <button className="button secondary" onClick={() => setCustomizeProfileOpen(false)}>Cancel</button>
            <button
              className="button primary"
              disabled={!customizeName.trim()}
              onClick={async () => {
                try {
                  const updated = await invoke<Profile>('profiles:set-name', { id: profileId || state.profile.id, name: customizeName.trim() });
                  if (updated) setProfiles((current) => current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
                  setCustomizeProfileOpen(false);
                  notify('Profile saved.', 'success');
                } catch (reason) {
                  notify(reason instanceof Error ? reason.message : 'Could not save the profile.', 'error');
                }
              }}
            >Save profile</button>
          </>}
        >
          <div className="form-stack">
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              {state.profile.avatar ? (
                <img src={state.profile.avatar} alt="" style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover' }} referrerPolicy="no-referrer" />
              ) : (
                <span style={{ width: 64, height: 64, borderRadius: '50%', display: 'grid', placeItems: 'center', background: state.profile.color, color: '#171717', fontSize: 24, fontWeight: 700 }}>{(state.profile.name || 'P').slice(0, 1).toUpperCase()}</span>
              )}
              <button
                className="button secondary"
                onClick={async () => {
                  try {
                    const updated = await invoke<Profile>('profiles:pick-avatar', { id: profileId || state.profile.id });
                    if (updated) setProfiles((current) => current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
                  } catch (reason) {
                    notify(reason instanceof Error ? reason.message : 'Could not use that picture.', 'error');
                  }
                }}
              >Choose picture…</button>
            </div>
            <label>Name<TextInput autoFocus value={customizeName} onChange={(event) => setCustomizeName(event.target.value)} /></label>
            <label>Linked account (optional)<TextInput value={verifyEmail} placeholder="name@example.com" onChange={(event) => { setVerifyEmail(event.target.value); setVerifyStatus(''); } } /></label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="button secondary"
                onClick={async () => {
                  const email = verifyEmail.trim();
                  if (!email) {
                    try {
                      await invoke('profiles:sign-out', { id: profileId || state.profile.id });
                      setVerifyStatus('Account unlinked.');
                    } catch (reason) {
                      setVerifyStatus(reason instanceof Error ? reason.message : 'Could not unlink account.');
                    }
                    return;
                  }
                  const google = /@gmail\.com$|@googlemail\.com$/i.test(email);
                  try {
                    if (google) {
                      const result = await invoke<{ secret: string; qrDataUrl: string; manualKey: string }>('accounts:google:start', { email });
                      setVerifySecret(result.secret);
                      setVerifyQr(result.qrDataUrl);
                      setVerifyStatus('Add this secret to Google Authenticator, then enter the 6-digit code.');
                    } else {
                      await invoke('accounts:email:start', { email });
                      setVerifySecret('');
                      setVerifyQr('');
                      setVerifyStatus('A 6-digit code was sent to that email. Enter it below.');
                    }
                  } catch (reason) {
                    setVerifyStatus(reason instanceof Error ? reason.message : 'Could not start verification.');
                  }
                }}
              >
                {/@gmail\.com$|@googlemail\.com$/i.test(verifyEmail.trim()) ? 'Start Google Authenticator verification' : 'Send email code'}
              </button>
            </div>
            {verifyQr && (
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <img src={verifyQr} alt="QR code" width={160} height={160} />
                <div style={{ fontSize: 12, wordBreak: 'break-all' }}>
                  <div><strong>Manual key:</strong></div>
                  <div>{verifySecret}</div>
                </div>
              </div>
            )}
            {(verifySecret || verifyStatus.includes('sent') || verifyStatus.includes('code')) && (
              <label>
                6-digit code
                <TextInput value={verifyCode} onChange={(event) => setVerifyCode(event.target.value)} />
                <button
                  className="button primary"
                  onClick={async () => {
                    const email = verifyEmail.trim();
                    const google = /@gmail\.com$|@googlemail\.com$/i.test(email);
                    try {
                      if (google) {
                        await invoke('accounts:google:verify', { id: profileId || state.profile.id, email, code: verifyCode });
                      } else {
                        await invoke('accounts:email:verify', { id: profileId || state.profile.id, email, code: verifyCode });
                      }
                      setCustomizeAccount(email);
                      setVerifyStatus('Account verified and linked.');
                      setVerifyCode('');
                    } catch (reason) {
                      setVerifyStatus(reason instanceof Error ? reason.message : 'Verification failed.');
                    }
                  }}
                >
                  Verify code
                </button>
              </label>
            )}
            {verifyStatus && <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.45 }}>{verifyStatus}</p>}
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.45 }}>Dusk never signs in for you. Verification only confirms the email.</p>
          </div>
        </Modal>
      )}

      {showWelcome && (
        <Welcome
          settings={settings}
          themes={settings.appearance.themes.length ? settings.appearance.themes : [DEFAULT_DUSK_THEME]}
          onUpdate={updateSettings}
          onFinish={() => updateSettings({ onboardingComplete: true })}
          onImport={refreshBookmarks}
        />
      )}

    </div>
  );
}

function PaletteIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <circle cx="8" cy="9" r="1" fill="currentColor" />
      <circle cx="14" cy="7" r="1" fill="currentColor" />
      <circle cx="17" cy="12" r="1" fill="currentColor" />
      <path d="M12 21c-1.5-2 .5-3 2-3h2" />
    </svg>
  );
}
