export type Tab = {
  id: string;
  url: string;
  title: string;
  favicon: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  reloadToken?: number;
  pinned: boolean;
  muted: boolean;
  audible: boolean;
  hasVideo: boolean;
  videoKind: string | null;
  suspended: boolean;
  reader: boolean;
  groupId: string | null;
  error: string | null;
  lastActive: number;
  isInternal: boolean;
};

export type TabGroup = {
  id: string;
  name: string;
  color: string;
};

export type Workspace = {
  id: string;
  name: string;
  color: string;
  createdAt: number;
};

export type TileLayout = {
  mode: 'split2' | 'columns' | 'left-full' | 'right-full' | 'center' | 'left-small' | 'right-small';
  tabs: string[];
  ratio?: number;
  ratio2?: number;
  centerW?: number;
  centerH?: number;
};

export type BrowserState = {
  windowId: number;
  tabs: Tab[];
  activeTabId: string | null;
  groups: TabGroup[];
  workspaces: Workspace[];
  activeWorkspaceId: string;
  isPrivate: boolean;
  profile: Profile;
  window: { maximized: boolean; fullscreen: boolean; focused: boolean };
  activeTab: Tab | null;
  tileLayout: TileLayout | null;
  chromeVersion: string;
  electronVersion: string;
};

export type Theme = {
  id: string;
  name: string;
  background: string;
  surface: string;
  toolbar: string;
  tab: string;
  tabActive: string;
  tabInactive: string;
  address: string;
  addressText: string;
  button: string;
  buttonText: string;
  danger: string;
  success: string;
  card: string;
  elevated: string;
  hover: string;
  selected: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentText: string;
};

export type SidebarSite = {
  id: string;
  title: string;
  url: string;
  favicon?: string;
};

export type PlaylistVideo = {
  id: string;
  title: string;
  url: string;
  site: string;
  addedAt: number;
};

export type VideoPlaylist = {
  id: string;
  name: string;
  videos: PlaylistVideo[];
};

export type MusicApp = {
  id: string;
  name: string;
  webUrl: string | null;
  icon?: string | null;
  running?: boolean;
};

export type TabBarPosition = 'top' | 'bottom' | 'left' | 'right';
export type SidebarPosition = 'left' | 'right' | 'top' | 'bottom';

export type NewTabShortcut = {
  id: string;
  title: string;
  url: string;
  picture?: string;
  zoom?: number;
  offsetX?: number;
  offsetY?: number;
};

export type Settings = {
  schemaVersion: number;
  onboardingComplete: boolean;
  general: {
    startupMode: 'newtab' | 'continue' | 'homepage';
    homepage: string;
    searchEngine: string;
    customEngines: { id: string; name: string; searchUrl: string; suggestUrl?: string }[];
    language: string;
  };
  appearance: {
    mode: 'dark' | 'light' | 'system' | 'custom';
    themeSlot: number;
    themes: Theme[];
    radius: number;
    tabHeight: number;
    density: 'compact' | 'comfortable';
    fontFamily: 'system' | 'humanist' | 'rounded' | 'mono';
    reducedMotion: boolean;
    toolbar: {
      home: boolean;
      bookmarks: boolean;
      extensions: boolean;
      downloads: boolean;
      sidebar: boolean;
    };
    tabBarPosition: TabBarPosition;
    sidebar: {
      enabled: boolean;
      position: SidebarPosition;
      width: number;
      panel: string;
      sites: SidebarSite[];
      playlists: VideoPlaylist[];
    };
    newTab: {
      showClock: boolean;
      showDate: boolean;
      clock24h: boolean;
      showShortcuts: boolean;
      adaptiveTileColors: boolean;
      showSiteLogos: boolean;
      showFrequent: boolean;
      showSearch: boolean;
      shortcuts: NewTabShortcut[];
      background: string;
      notes: string;
      layout: { slots: Record<string, string[]>; row: number } | null;
      widgets: { weather: boolean; calendar: boolean; notes: boolean; city: string };
    };
  };
  privacy: {
    trackingProtection: 'off' | 'standard' | 'strict';
    blockThirdPartyCookies: boolean;
    blockPopups: boolean;
    searchSuggestions: boolean;
    doNotTrack: boolean;
    httpsOnly: boolean;
    clearOnExit: boolean;
    permissions: Record<string, string>;
  };
  performance: {
    hardwareAcceleration: boolean;
    tabSuspension: boolean;
    suspendAfterMinutes: number;
    backgroundThrottling: boolean;
  };
  downloads: {
    directory: string;
    askWhereToSave: boolean;
    notifications: boolean;
  };
  extensions: {
    installed: { id: string; name: string; version: string; path: string; enabled: boolean }[];
    pinned?: string[];
  };
  mail?: {
    senderEmail: string;
    appPassword: string;
  };
};

export type Bookmark = {
  id: string;
  title: string;
  url: string;
  folder: string;
  createdAt: number;
};

export type HistoryEntry = {
  id: string;
  url: string;
  title: string;
  time: number;
};

export type DownloadItem = {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'failed' | 'interrupted';
  totalBytes: number;
  receivedBytes: number;
  startedAt: number;
  endedAt: number;
  canResume: boolean;
  mimeType: string;
  danger: boolean;
};

export type Profile = {
  id: string;
  name: string;
  color: string;
  avatar?: string;
  account?: string;
  createdAt: number;
};

export type ExtensionInfo = {
  id: string;
  name: string;
  version: string;
  path: string;
  enabled: boolean;
  description?: string;
  permissions?: string[];
  hostPermissions?: string[];
  manifestVersion?: number;
  iconUrl?: string;
  optionsUrl?: string;
  actionPopup?: string;
  pinned?: boolean;
};

export type PermissionRow = {
  key: string;
  origin: string;
  permission: string;
  value: string;
};

export type PrivacySnapshot = {
  cacheBytes: number;
  cookieCount: number;
  domains: string[];
  historyCount: number;
  downloadsCount: number;
  passwordCount: number;
  permissions: PermissionRow[];
  trackingProtection: string;
  blockThirdPartyCookies: boolean;
  blockPopups: boolean;
  private: boolean;
};

export type PasswordEntry = {
  id: string;
  origin: string;
  label: string;
  username: string;
  createdAt: number;
  updatedAt: number;
};

export type PerformanceSnapshot = {
  processes: { pid: number; type: string; name: string; cpu: number; memoryMB: number }[];
  totalMemoryMB: number;
  tabs: number;
  suspendedTabs: number;
  activeViews: number;
  uptime: number;
  chromeVersion: string;
  electronVersion: string;
};

export type Bootstrap = {
  state: BrowserState;
  settings: Settings;
  bookmarks: Bookmark[];
  extensionList: ExtensionInfo[];
  downloads: DownloadItem[];
  profiles: Profile[];
  performance: PerformanceSnapshot;
  platform: string;
  versions: { app: string; chrome: string; electron: string; node: string };
  isPrivate: boolean;
  profileId?: string;
  musicApps?: MusicApp[];
};

export type DuskEvent =
  | { type: 'state'; payload: BrowserState }
  | { type: 'settings-changed'; payload: Settings }
  | { type: 'bookmarks-changed'; payload: Bookmark[] }
  | { type: 'music-apps-changed'; payload: MusicApp[] }
  | { type: 'child-loading'; payload: { loading: boolean; kind: string | null; error?: string } }
  | { type: 'downloads-changed'; payload: DownloadItem[] }
  | { type: 'extensions-changed'; payload: ExtensionInfo[] }
  | { type: 'window-state'; payload: BrowserState['window'] }
  | { type: 'shortcut'; payload: { action: string } }
  | { type: 'privacy-changed'; payload: PrivacySnapshot }
  | { type: 'page-error'; payload: { tabId: string; code: number; description: string; url: string } }
  | { type: 'html-fullscreen'; payload: boolean }
  | { type: 'overlay-action'; payload: { kind: string | null; handler?: string; action?: string; fields?: Record<string, string>; args?: Record<string, unknown>; payload?: Record<string, unknown> } }
  | { type: 'download-started'; payload: unknown }
  | { type: 'reload-state-requested'; payload: boolean }
  | { type: 'close-menus'; payload?: unknown };

export type PanelKind =
  | 'settings'
  | 'privacy'
  | 'bookmarks'
  | 'history'
  | 'downloads'
  | 'passwords'
  | 'extensions'
  | 'profiles'
  | 'performance'
  | 'about'
  | null;
