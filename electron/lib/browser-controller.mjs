import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  clipboard,
  dialog,
  net,
  nativeImage,
  session as electronSession,
  shell,
  safeStorage,
} from 'electron';
import { DataStore } from './data-store.mjs';
import { PasswordManager } from './passwords.mjs';
import { listBrowsers, readBrowser, mergeImport, resultLine } from './importer.mjs';
import { SiteIconStore } from './site-icons.mjs';
import {
  detectMusicApps,
  findMusicApp,
  launchMusicApp,
  refreshRunningState,
  sendMediaToggle,
  sendMediaNext,
} from './music-apps.mjs';
import { configureSession, permissionRows } from './security.mjs';
import * as accounts from './accounts.mjs';
import {
  loadInstalledExtensions,
  installUnpackedExtension,
  installCrxExtension,
  setExtensionPinned,
  listExtensions,
  listInstalledExtensions,
  removeExtension,
  setExtensionEnabled,
} from './extensions.mjs';
import { getSearchEngine, THEME_SLOTS } from '../shared/defaults.mjs';
import {
  INTERNAL_NEWTAB,
  INTERNAL_SETTINGS,
  INTERNAL_HISTORY,
  INTERNAL_BOOKMARKS,
  INTERNAL_DOWNLOADS,
  INTERNAL_EXTENSIONS,
  INTERNAL_PRIVACY,
  isManagerUrl,
  managerTitleFor,
  isInternalPageUrl,
  isSettingsUrl,
  settingsSectionFromUrl,
  bookmarkHtml,
  normalizeAddress,
  originOf,
  parseBookmarkHtml,
} from './urls.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const preloadPath = path.join(__dirname, '..', 'preload.cjs');
const overlayPreloadPath = path.join(__dirname, '..', 'overlay-preload.cjs');
const overlayHtmlPath = path.join(__dirname, '..', 'overlay.html');
const buildIconIcoPath = fs.existsSync(path.join(app.getAppPath(), 'build', 'icon.ico'))
  ? path.join(app.getAppPath(), 'build', 'icon.ico')
  : app.isPackaged
    ? path.join(process.resourcesPath, 'build', 'icon.ico')
    : path.join(__dirname, '..', '..', 'build', 'icon.ico');
const buildIconPath = fs.existsSync(buildIconIcoPath)
  ? buildIconIcoPath
  : path.join(__dirname, '..', '..', 'build', 'icon.png');
function resolveWindowIcon() {
  const p = fs.existsSync(buildIconIcoPath) ? buildIconIcoPath : buildIconPath;
  if (!fs.existsSync(p)) return undefined;
  try {
    const img = nativeImage.createFromPath(p);
    return img && !img.isEmpty() ? img : undefined;
  } catch {
    return undefined;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function uid(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Internal (new-tab) tabs have no page view. The tab objects themselves do
// not carry an isInternal flag, so always derive it from the URL.
function isInternalTab(tab) {
  return !tab?.url || tab.url.startsWith('dusk://');
}

// Chrome and page share one theme (Bug 4). The main process only has the
// stored settings, so it resolves the same background the renderer uses:
// light themes get the light background, dark/system-dark get the slot.
function resolveInitialBackground(settings) {
  try {
    const appearance = settings?.appearance || {};
    const slots = appearance.themes && appearance.themes.length ? appearance.themes : THEME_SLOTS;
    const slot = slots[appearance.themeSlot] || slots[0] || {};
    if (appearance.mode === 'light') return '#F5F4F2';
    if (appearance.mode === 'system') {
      try { if (!nativeThemeForMain()) return '#F5F4F2'; } catch {}
    }
    const bg = slot.background || '#171717';
    return /^#[0-9a-f]{6}$/i.test(bg) ? bg : '#171717';
  } catch {
    return '#171717';
  }
}
function nativeThemeForMain() {
  try { return globalThis.__duskNativeDark; } catch { return true; }
}
function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export class BrowserController {
  constructor({
    userDataPath,
    profileId,
    isPrivate = false,
    downloads,
    profiles,
    onNewPrivate,
    onStateChange,
    windowSize = null,
    initialTab = null,
  }) {
    this.windowSize = windowSize;
    this.initialTab = initialTab;
    this.userDataPath = userDataPath;
    this.profileId = profileId;
    this.isPrivate = isPrivate;
    this.downloads = downloads;
    this.profiles = profiles;
    this.onNewPrivate = onNewPrivate;
    this.onStateChange = onStateChange;
    this.closed = false;
    this.tabs = [];
    this.closedTabs = [];
    this.groups = [];
    this.overlayActive = false;
    this.panelCovered = false;
    this.overlayWin = null;
    this.overlayReady = false;
    this.overlayHovered = false;
    this.overlayModalMode = false;
    this.overlayState = { kind: 'none' };
    this.overlayVisible = false;
    this.overlayHandlers = null;
    this.overlayDismissToken = 0;
    this.overlayWatchdog = null;
    this.overlayOwedToClose = 0;
    this.contentBounds = { x: 0, y: 108, width: 1280, height: 720 };
    this.tileLayout = null;
    this.tileDragActive = false;
    this.childView = null;
    this.childOpen = false;
    this.childKind = null;
    this.childUrl = '';
    this.childBounds = null;
    this.activeTabId = null;
    this.currentTheme = null;

    this.store = new DataStore(userDataPath, profileId);
    this.passwords = new PasswordManager(this.store);
    this.partition = isPrivate
      ? `dusk-private-${crypto.randomUUID()}`
      : `persist:dusk-${profileId}`;
    this.session = electronSession.fromPartition(this.partition);
    configureSession({
      ses: this.session,
      store: this.store,
      getWindow: () => this.win,
      profileId,
    });
    this.downloads.attach(this.session, profileId, this.store);
    this.unsubscribeDownloads = this.downloads.subscribe(profileId, (items) => {
      this.send('downloads-changed', items);
    });

    const startSize = (windowSize && windowSize.width > 400 && windowSize.height > 300)
      ? { width: Math.round(windowSize.width), height: Math.round(windowSize.height) }
      : { width: 1380, height: 880 };
    this.win = new BrowserWindow({
      width: startSize.width,
      height: startSize.height,
      minWidth: 900,
      minHeight: 560,
      frame: false,
      roundedCorners: true,
      show: false,
      backgroundColor: (() => {
        // Same theme as the renderer (Bug 4): a second window starts with
        // the stored theme's background, not a hard-coded dark one.
        let bg = '#171717';
        try {
          const file = path.join(userDataPath, 'profiles', profileId, 'settings.json');
          const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
          bg = resolveInitialBackground(stored);
        } catch {}
        return bg;
      })(),
      icon: resolveWindowIcon(),
      title: isPrivate ? 'Dusk — Private Browsing' : 'Dusk Browser',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
      },
    });

    this.win.setMenu(null);
    this.win.on('maximize', () => this.send('window-state', this.windowState()));
    this.win.on('unmaximize', () => this.send('window-state', this.windowState()));
    this.win.on('enter-full-screen', () => this.send('window-state', this.windowState()));
    this.win.on('leave-full-screen', () => this.send('window-state', this.windowState()));
    this.win.on('resize', () => { this.syncOverlayBounds(); this.queueState(); this.resetOverlayIfIdle('resize'); });
    this.win.on('move', () => { this.syncOverlayBounds(); this.resetOverlayIfIdle('move'); });
    this.win.on('maximize', () => this.resetOverlayIfIdle('maximize'));
    this.win.on('unmaximize', () => this.resetOverlayIfIdle('unmaximize'));
    this.win.on('minimize', () => this.resetOverlayIfIdle('minimize'));
    this.win.on('restore', () => { this.syncOverlayBounds(); this.resetOverlayIfIdle('restore'); });
    this.win.on('blur', () => this.resetOverlayIfIdle('window-blur'));
    this.win.on('focus', () => this.resetOverlayIfIdle('window-focus'));
    this.win.on('close', () => {
      if (!this.closed && !this.isPrivate) this.saveWorkspaceSnapshot();
      try { this.store.flush(); } catch {}
    });
    this.win.on('closed', async () => {
      this.closed = true;
      this.overlayDismissToken += 1;
      if (this.overlayWin && !this.overlayWin.isDestroyed()) {
        try { this.overlayWin.destroy(); } catch {}
      }
      this.overlayWin = null;
      this.overlayVisible = false;
      clearInterval(this.overlayWatchdog);
      this.overlayWatchdog = null;
      clearInterval(this.suspendTimer);
      clearInterval(this.audibleTimer);
      clearTimeout(this.musicDetectTimer);
      clearTimeout(this.workspaceSaveTimer);
      this.unsubscribeDownloads?.();
      this.destroyChildView();
      for (const tab of this.tabs) this.destroyView(tab);
      this.tileLayout = null;
      if (this.isPrivate) await this.clearPrivateData();
      this.onStateChange?.(this.win, false);
    });

    this.win.webContents.on('before-input-event', (event, input) => {
      if (this.handleShortcut(input)) event.preventDefault();
    });
    this.win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    this.win.webContents.on('will-navigate', (event, url) => {
      const dev = process.env.DUSK_DEV === '1' && url.startsWith('http://127.0.0.1:5199');
      if (!url.startsWith('file://') && !dev) event.preventDefault();
    });

        this.loadWorkspaceState();
    this.bindSessionEvents();
    // Load extensions before the first page renders so their content
    // scripts and toolbar buttons are ready.
    this.loadShell();
    // Extensions are loaded lazily: only when a real web page is opened.
    // This keeps memory low on the empty home page.

    this.musicApps = [];
    this.musicAppsReady = false;
    this.extensionsLoaded = false;
    this.musicDetectTimer = setTimeout(() => { this.checkMusicApps(false); }, 1200);

    this.suspendTimer = setInterval(() => this.suspendInactiveTabs(), 60_000);
    this.siteIcons = new SiteIconStore({ userDataPath, profileId, isPrivate, nativeImage });
    this.audibleTimer = setInterval(() => this.pollAudibleTabs(), 5_000);
    this.workspaceSaveTimer = null;
  }

  owns(sender) {
    return !this.closed && sender === this.win.webContents;
  }

  // Music apps (part 3). The check runs once after first paint,
  // off the UI thread, and caches the result in memory. The shell
  // gets one small list (logo data, name, web page). Full paths
  // stay in the main process. A manual re-check comes from the
  // Settings button. This never runs on page loads.
  publicMusicApps() {
    return (this.musicApps || []).map((entry) => ({
      id: entry.id,
      name: entry.name,
      webUrl: entry.webUrl || null,
      icon: entry.icon || null,
      running: Boolean(entry.running),
    }));
  }

  async checkMusicApps(force) {
    try {
      if (this.musicAppsReady && !force) return this.publicMusicApps();
      const found = await detectMusicApps();
      this.musicApps = found;
      this.musicAppsReady = true;
      this.send('music-apps-changed', this.publicMusicApps());
      return this.publicMusicApps();
    } catch (error) {
      console.error('[music-apps]', error.message);
      return this.publicMusicApps();
    }
  }

  async refreshMusicRunning() {
    try {
      this.musicApps = await refreshRunningState(this.musicApps);
      this.send('music-apps-changed', this.publicMusicApps());
    } catch {}
    return this.publicMusicApps();
  }

  async loadExtensions() {
    this.extensionsLoaded = true;
    try {
      this.loadedExtensions = await loadInstalledExtensions(this.session, this.store);
      this.send('extensions-changed', this.loadedExtensions);
    } catch (error) {
      console.error('[extensions]', error.message);
    }
  }

  loadShell() {
    if (process.env.DUSK_DEV === '1') {
      this.win.loadURL('http://127.0.0.1:5199');
    } else {
      this.win.loadFile(path.join(__dirname, '..', '..', 'dist', 'renderer', 'index.html'));
    }
    // Show as soon as the shell is ready to paint, not when the page
    // reports loaded. ready-to-show is the first safe paint point.
    this.win.once('ready-to-show', () => {
      if (!process.env.DUSK_SMOKE) {
        this.win.show();
        if (process.env.DUSK_TIMING === '1') {
          console.log('[dusk-start] window shown');
        }
      }
    });
  }

  bindSessionEvents() {
    this.session.on('will-download', () => {
      this.send('download-started');
    });
    this.session.on('extension-loaded', () => {
      this.loadedExtensions = listInstalledExtensions(this.session, this.store);
      this.send('extensions-changed', this.loadedExtensions);
    });
  }

  // ----- state -------------------------------------------------------------

  serializeTab(tab) {
    const settingsHistory = tab.sectionHistory;
    const settingsIndex = settingsHistory ? settingsHistory.index : null;
    const rest = { ...tab };
    delete rest.sectionHistory;
    return {
      id: rest.id,
      url: rest.url,
      title: rest.title,
      favicon: rest.favicon,
      loading: rest.loading,
      canGoBack: settingsHistory ? settingsIndex > 0 : rest.canGoBack,
      canGoForward: settingsHistory ? settingsIndex < settingsHistory.entries.length - 1 : rest.canGoForward,
      reloadToken: rest.reloadToken || 0,
      pinned: rest.pinned,
      muted: rest.muted,
      audible: rest.audible,
      hasVideo: Boolean(rest.hasVideo),
      videoKind: rest.videoKind || null,
      suspended: rest.suspended,
      reader: rest.reader,
      groupId: rest.groupId,
      error: rest.error,
      lastActive: rest.lastActive,
      isInternal: !rest.url || rest.url.startsWith('dusk://'),
    };
  }

  state() {
    const active = this.activeTab();
    return {
      windowId: this.win.id,
      tabs: this.tabs.map((tab) => this.serializeTab(tab)),
      activeTabId: this.activeTabId,
      groups: this.groups,
      workspaces: this.workspaces.map(({ tabs, groups, ...workspace }) => workspace),
      activeWorkspaceId: this.activeWorkspaceId,
      isPrivate: this.isPrivate,
      profile: this.profiles.get(this.profileId),
      window: this.windowState(),
      activeTab: active ? this.serializeTab(active) : null,
      tileLayout: this.tileLayout ? { mode: this.tileLayout.mode, tabs: [...this.tileLayout.tabs], ratio: this.tileLayout.ratio, ratio2: this.tileLayout.ratio2, centerW: this.tileLayout.centerW, centerH: this.tileLayout.centerH } : null,
      chromeVersion: process.versions.chrome,
      electronVersion: process.versions.electron,
    };
  }

  windowState() {
    return {
      maximized: this.win.isMaximized(),
      fullscreen: this.win.isFullScreen(),
      focused: this.win.isFocused(),
    };
  }

  send(type, payload) {
    if (this.closed || this.win.isDestroyed()) return;
    this.win.webContents.send('dusk:event', { type, payload });
  }

  queueState() {
    if (this.stateQueued) return;
    this.stateQueued = true;
    setTimeout(() => {
      this.stateQueued = false;
      if (!this.closed) this.send('state', this.state());
    }, 40);
  }

  // ----- tabs --------------------------------------------------------------

  activeTab() {
    return this.tabs.find((tab) => tab.id === this.activeTabId) || null;
  }

  ensureView(tab) {
    tab.controller = this;
    if (tab.view) return tab.view;
    const view = new WebContentsView({
      webPreferences: {
        partition: tab.controller.partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: true,
        backgroundThrottling: true,
      },
    });
    view.setBackgroundColor(tab.controller.currentTheme || '#171717');
    tab.view = view;
    tab.attached = false;
    tab.suspended = false;
    const contents = view.webContents;
    try { contents.setAudioMuted(false); } catch {}

    contents.setWindowOpenHandler((details) => {
      const url = details.url;
      if (!/^https?:/i.test(url)) {
        if (/^mailto:/i.test(url)) shell.openExternal(url);
        return { action: 'deny' };
      }
      if (tab.controller.store.settings.privacy.blockPopups && details.disposition !== 'foreground-tab') {
        return { action: 'deny' };
      }
      tab.controller.createTab(url, { activate: true });
      return { action: 'deny' };
    });

    contents.on('before-input-event', (event, input) => {
      if (tab.controller.handleShortcut(input)) event.preventDefault();
    });
    contents.on('input-event', (_event, input) => {
      if (input && input.type === 'mouseDown') tab.controller.send('close-menus', {});
    });
    contents.on('did-start-loading', () => {
      tab.loading = true;
      tab.error = null;
      tab.controller.queueState();
    });
    contents.on('did-stop-loading', () => {
      tab.loading = false;
      tab.canGoBack = contents.navigationHistory.canGoBack();
      tab.canGoForward = contents.navigationHistory.canGoForward();
      tab.controller.queueState();
    });
    contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
      if (isMainFrame) tab.reader = false;
    });
    contents.on('did-navigate', (_event, url) => {
      tab.url = url;
      tab.canGoBack = contents.navigationHistory.canGoBack();
      tab.canGoForward = contents.navigationHistory.canGoForward();
      tab.reader = false;
      if (!tab.controller.isPrivate) tab.controller.store.addHistory({ url, title: tab.title });
      tab.controller.queueState();
    });
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      tab.url = url;
      tab.canGoBack = contents.navigationHistory.canGoBack();
      tab.canGoForward = contents.navigationHistory.canGoForward();
      tab.controller.queueState();
    });
    contents.on('page-title-updated', (_event, title) => {
      tab.title = title || getDomain(tab.url) || 'New tab';
      if (!tab.controller.isPrivate && tab.url) tab.controller.store.updateHistoryTitle(tab.url, title);
      tab.controller.queueState();
    });
    contents.on('page-favicon-updated', (_event, favicons) => {
      tab.favicon = favicons?.[0] || '';
      tab.controller.queueState();
    });
    contents.on('did-fail-load', (_event, code, description, validatedUrl, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      tab.loading = false;
      tab.error = description || 'Page failed to load';
      tab.controller.send('page-error', {
        tabId: tab.id,
        code,
        description,
        url: validatedUrl || tab.url,
      });
      tab.controller.queueState();
    });
    contents.on('render-process-gone', (_event, details) => {
      tab.loading = false;
      tab.error = `Page process stopped (${details.reason})`;
      tab.controller.queueState();
    });
    contents.on('context-menu', (_event, params) => {
      tab.controller.showContextMenu(tab, params);
    });
    contents.on('enter-html-full-screen', () => tab.controller.send('html-fullscreen', true));
    contents.on('leave-html-full-screen', () => tab.controller.send('html-fullscreen', false));
    contents.on('will-navigate', (event, url) => {
      if (/^file:/i.test(url) || /^dusk:/i.test(url)) event.preventDefault();
    });

    contents.on('did-finish-load', () => {
      const scripts = tab.controller.passwords.forOrigin(tab.url);
      if (scripts.length) tab.controller.autofill(tab).catch(() => {});
      try {
        const tl = tab.controller.tileLayout;
        const ids = tl?.tabs || [];
        const smallId = tl?.mode === 'left-small' ? ids[0] : tl?.mode === 'right-small' ? ids[1] : null;
        if (smallId === tab.id) {
          contents.insertCSS('html,body{min-width:1024px !important;}').catch(() => {});
        }
      } catch {}
    });

    return view;
  }

  applyThemeBackground(background, toolbar) {
    if (isHexColor(background)) this.currentTheme = background;
    const color = this.currentTheme || '#171717';
    try { this.win.setBackgroundColor(color); } catch {}
    for (const tab of this.tabs) {
      if (tab.view) { try { tab.view.setBackgroundColor(color); } catch {} }
    }
    return color;
  }

  tileRects() {
    const cb = this.contentBounds;
    const g = 8;
    const out = new Map();
    if (!this.tileLayout || !Array.isArray(this.tileLayout.tabs) || this.tileLayout.tabs.length < 2) return out;
    const ids = this.tileLayout.tabs.filter((id) => this.tabs.some((tab) => tab.id === id));
    if (ids.length < 2) { this.tileLayout = null; return out; }
    const mode = this.tileLayout.mode || (ids.length === 2 ? 'split2' : 'columns');
    const ratio = Math.min(0.85, Math.max(0.15, Number(this.tileLayout.ratio) || 0.5));
    const halfW = Math.max(1, Math.floor((cb.width - g) * ratio));
    const restW = Math.max(1, cb.width - halfW - g);
    const thirdW = Math.max(1, Math.floor((cb.width - 2 * g) / 3));
    const halfH = Math.max(1, Math.floor((cb.height - g) / 2));
    const smallW = Math.max(1, Math.floor(cb.width * 0.32));
    const smallH = Math.max(1, Math.floor(cb.height * 0.32));

    if (mode === 'split2' || mode === 'left-half') {
      out.set(ids[0], { x: cb.x, y: cb.y, width: halfW, height: cb.height });
      out.set(ids[1], { x: cb.x + halfW + g, y: cb.y, width: restW, height: cb.height });
      return out;
    }
    if (mode === 'right-half') {
      out.set(ids[0], { x: cb.x, y: cb.y, width: restW, height: cb.height });
      out.set(ids[1], { x: cb.x + restW + g, y: cb.y, width: halfW, height: cb.height });
      return out;
    }
    if (mode === 'left-small') {
      out.set(ids[0], { x: cb.x, y: cb.y, width: smallW, height: cb.height });
      out.set(ids[1], { x: cb.x + smallW + g, y: cb.y, width: Math.max(1, cb.width - smallW - g), height: cb.height });
      return out;
    }
    if (mode === 'right-small') {
      out.set(ids[0], { x: cb.x, y: cb.y, width: Math.max(1, cb.width - smallW - g), height: cb.height });
      out.set(ids[1], { x: cb.x + (cb.width - smallW - g) + g, y: cb.y, width: smallW, height: cb.height });
      return out;
    }
    if (mode === 'center') {
      // selected tab centered; background tab full behind.
      if (ids.length >= 2) {
        out.set(ids[1], { x: cb.x, y: cb.y, width: cb.width, height: cb.height });
      }
      const cw = Math.max(1, Math.floor(cb.width * (this.tileLayout.centerW || 0.6)));
      const ch = Math.max(1, Math.floor(cb.height * (this.tileLayout.centerH || 0.6)));
      out.set(ids[0], { x: cb.x + Math.floor((cb.width - cw) / 2), y: cb.y + Math.floor((cb.height - ch) / 2), width: cw, height: ch });
      return out;
    }
    if (mode === 'columns') {
      const r1 = Math.min(0.7, Math.max(0.15, Number(this.tileLayout.ratio) || 1/3));
      const r2 = Math.min(0.7, Math.max(0.15, Number(this.tileLayout.ratio2) || 1/3));
      const avail = cb.width - 2 * g;
      const w0 = Math.max(1, Math.floor(avail * r1));
      const w1 = Math.max(1, Math.floor(avail * r2));
      const w2 = Math.max(1, cb.width - w0 - w1 - 2 * g);
      out.set(ids[0], { x: cb.x, y: cb.y, width: w0, height: cb.height });
      out.set(ids[1], { x: cb.x + w0 + g, y: cb.y, width: w1, height: cb.height });
      out.set(ids[2], { x: cb.x + w0 + w1 + 2 * g, y: cb.y, width: w2, height: cb.height });
      return out;
    }
    if (mode === 'left-full') {
      out.set(ids[0], { x: cb.x, y: cb.y, width: halfW, height: cb.height });
      out.set(ids[1], { x: cb.x + halfW + g, y: cb.y, width: restW, height: halfH });
      out.set(ids[2], { x: cb.x + halfW + g, y: cb.y + halfH + g, width: restW, height: cb.height - halfH - g });
      return out;
    }
    if (mode === 'right-full') {
      out.set(ids[0], { x: cb.x, y: cb.y, width: halfW, height: halfH });
      out.set(ids[1], { x: cb.x, y: cb.y + halfH + g, width: halfW, height: cb.height - halfH - g });
      out.set(ids[2], { x: cb.x + halfW + g, y: cb.y, width: restW, height: cb.height });
      return out;
    }
    // Fallback to columns.
    const w0 = thirdW;
    const w1 = thirdW;
    const w2 = Math.max(1, cb.width - w0 - w1 - 2 * g);
    out.set(ids[0], { x: cb.x, y: cb.y, width: w0, height: cb.height });
    out.set(ids[1], { x: cb.x + w0 + g, y: cb.y, width: w1, height: cb.height });
    out.set(ids[2], { x: cb.x + w0 + w1 + 2 * g, y: cb.y, width: w2, height: cb.height });
    return out;
  }

  attachActiveView() {
    const active = this.activeTab();
    const tiled = Boolean(this.tileLayout && Array.isArray(this.tileLayout.tabs) && this.tileLayout.tabs.length >= 2 && !this.tileDragActive);
    const rects = tiled ? this.tileRects() : new Map();
    for (const tab of this.tabs) {
      if (!tab.view) {
        // Internal pages have no web view. Tiled web tabs need one.
        if (tiled && rects.has(tab.id) && !isInternalTab(tab)) this.ensureView(tab);
        if (!tab.view) continue;
      }
      if (!tab.attached) {
        this.win.contentView.addChildView(tab.view);
        tab.attached = true;
      }
      const rect = rects.get(tab.id);
      const shouldShow = tiled
        ? Boolean(rect) && !this.panelCovered
        : (tab === active && !isInternalTab(tab) && !!tab.view && !this.panelCovered);
      try {
        if (rect) tab.view.setBounds(rect);
        else tab.view.setBounds(this.contentBounds);
      } catch {}
      if (tab.visible !== shouldShow) {
        tab.visible = shouldShow;
        try { tab.view.setVisible(shouldShow); } catch {}
      }
    }
    this.syncChildView();
  }

  // ----- child view: playlist player + music web player ---------
  // One native child view holds the small player. For playlists it
  // loads a tiny page at https://dusk.browser/ with the YouTube
  // iframe. The real https origin lets Chromium send a real
  // Referer, which YouTube now requires (error 153). A header rule
  // (webRequest) adds the same Referer for embed requests.
  // For music it loads the service web page itself (Spotify,
  // YouTube Music, Amazon Music), so sign-in works inside Dusk.
  // The view is created once and kept loaded. Closing only hides
  // it, so her place is kept. Page tabs hide while it is open.

  ensureChildView() {
    if (this.childView) return this.childView;
    const view = new WebContentsView({
      webPreferences: {
        partition: this.partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: true,
        backgroundThrottling: true,
      },
    });
    try { view.setBackgroundColor('#101010'); } catch {}
    const contents = view.webContents;
    try { contents.setAudioMuted(false); } catch {}
    try { contents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'); } catch {}
    contents.setWindowOpenHandler((details) => {
      const url = details.url;
      if (!/^https?:/i.test(url)) {
        if (/^mailto:/i.test(url)) shell.openExternal(url);
        return { action: 'deny' };
      }
      if (this.childKind === 'music') {
        try { contents.loadURL(url).catch(() => {}); } catch {}
        return { action: 'deny' };
      }
      this.createTab(url, { activate: true });
      return { action: 'deny' };
    });
    contents.on('did-start-loading', () => {
      this.send('child-loading', { loading: true, kind: this.childKind });
    });
    contents.on('did-stop-loading', () => {
      this.send('child-loading', { loading: false, kind: this.childKind });
    });
    contents.on('did-finish-load', () => {
      this.send('child-loading', { loading: false, kind: this.childKind });
      if (this.childKind === 'music') {
        try {
          contents.insertCSS('html,body{min-width:1024px !important;overflow-x:auto !important;overflow-y:auto !important;}').catch(() => {});
        } catch {}
      }
    });
    contents.on('did-fail-load', (_event, code, description, validatedUrl, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      this.send('child-loading', { loading: false, kind: this.childKind, error: description || 'Load failed' });
    });
    contents.on('before-input-event', (event, input) => {
      if (this.handleShortcut(input)) event.preventDefault();
    });
    contents.on('input-event', (_event, input) => {
      if (input && input.type === 'mouseDown') this.send('close-menus', {});
    });
    this.childView = view;
    this.win.contentView.addChildView(view);
    this.ensureEmbedRefererRule();
    this.syncChildView();
    return view;
  }

  ensureEmbedRefererRule() {
    if (this.embedRefererReady) return;
    this.embedRefererReady = true;
    try {
      const ses = this.session;
      ses.webRequest.onBeforeSendHeaders(
        { urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] },
        (details, callback) => {
          const requestHeaders = { ...(details.requestHeaders || {}) };
          requestHeaders.Referer = 'https://www.youtube.com/';
          callback({ requestHeaders });
        },
      );
    } catch (error) {
      console.error('[embed-referer]', error.message);
    }
  }

  syncChildView() {
    if (!this.childView) return;
    const view = this.childView;
    const show = Boolean(this.childOpen && this.childBounds && this.childBounds.width > 20 && this.childBounds.height > 20);
    try {
      if (show) {
        view.setBounds({
          x: Math.round(this.childBounds.x),
          y: Math.round(this.childBounds.y),
          width: Math.round(this.childBounds.width),
          height: Math.round(this.childBounds.height),
        });
      }
      view.setVisible(show);
    } catch {}
  }

  destroyChildView() {
    if (!this.childView) return;
    try { this.win.contentView.removeChildView(this.childView); } catch {}
    try { this.childView.webContents.close(); } catch {}
    this.childView = null;
    this.childOpen = false;
    this.childKind = null;
    this.childUrl = '';
    this.childBounds = null;
  }

  playlistPageHtml(embedSrc) {
    const esc = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return '<!doctype html><html><head><meta charset="utf-8">'
      + '<meta name="referrer" content="strict-origin-when-cross-origin">'
      + '<style>html,body{margin:0;height:100%;background:#101010}iframe{display:block;width:100%;height:100%;border:0}</style>'
      + '</head><body><div id="player"></div><script src="https://www.youtube.com/iframe_api"></scr' + 'ipt>'
      + '<script>var player;function onYouTubeIframeAPIReady(){player=new YT.Player("player",{width:"100%",height:"100%",videoId:"' + esc(embedSrc.split('/embed/')[1] ? embedSrc.split('/embed/')[1].split('?')[0] : '') + '",playerVars:{autoplay:1,rel:0,playsinline:1,origin:window.location.origin},events:{onReady:function(e){try{e.target.playVideo();}catch(_){}},onError:function(e){window.__duskError=String(e.data);}}});}</scr' + 'ipt></body></html>';
  }

  showPlaylistVideo(embedSrc) {
    const view = this.ensureChildView();
    this.childKind = 'playlist';
    this.childOpen = true;
    // Load the video page directly in the child view. Tested
    // ways: no page address -> error 153 from YouTube. A wrapper
    // page at data: (origin null) -> error 152. Embed page with
    // a mismatched origin value -> error 152. A Referer header
    // alone did not fix the embed page on this PC. The normal
    // watch page in the child view plays (time advances).
    this.childUrl = embedSrc;
    try { view.webContents.loadURL(embedSrc).catch(() => {}); } catch {}
    this.syncChildView();
    return true;
  }

  showMusicPlayer(webUrl) {
    const view = this.ensureChildView();
    this.childKind = 'music';
    this.childOpen = true;
    try { view.webContents.executeJavaScript('document.querySelectorAll("audio,video").forEach(function(m){try{m.pause();}catch(e){}});', true).catch(() => {}); } catch {}
    if ((this.childUrl || '') !== webUrl) {
      this.childUrl = webUrl;
      try { view.webContents.loadURL(webUrl).catch(() => {}); } catch {}
    }
    try { view.webContents.setAudioMuted(false); } catch {}
    this.syncChildView();
    return true;
  }

  hideChildView() {
    if (this.childView) {
      try { this.childView.webContents.executeJavaScript('document.querySelectorAll("audio,video").forEach(function(m){try{m.pause();}catch(e){}});', true).catch(() => {}); } catch {}
    }
    this.childOpen = false;
    this.syncChildView();
  }

  // ----- top overlay window ---------------------------------------------
  // Page views are native layers above the main renderer, so in-page
  // z-index cannot put a menu over a web page. A transparent, frameless,
  // always-on-top window draws menus, tooltips, previews, dialogs and
  // toasts above the page views instead. It sits exactly over the main
  // window. Empty areas ignore the mouse (forward mode), so typing and
  // page clicks keep working in the main window.

  ensureOverlayWindow() {
    if (this.overlayWin && !this.overlayWin.isDestroyed()) return this.overlayWin;
    const win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      icon: resolveWindowIcon(),
      webPreferences: {
        preload: overlayPreloadPath,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true, { forward: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => {
      if (this.overlayWin === win) {
        this.overlayWin = null;
        this.overlayReady = false;
        this.overlayVisible = false;
      }
    });
    win.webContents.on('did-finish-load', () => {
      this.overlayReady = true;
      if (this.overlayVisible) this.sendOverlayState();
    });
    win.loadFile(overlayHtmlPath).catch(() => {});
    this.overlayWin = win;
    return win;
  }

  syncOverlayBounds() {
    if (!this.overlayWin || this.overlayWin.isDestroyed() || !this.win || this.win.isDestroyed()) return;
    try {
      this.overlayWin.setBounds(this.win.getBounds());
    } catch {}
  }

  sendOverlayState() {
    if (!this.overlayReady || !this.overlayWin || this.overlayWin.isDestroyed()) return;
    if (this.overlayState.kind === 'none') return;
    try {
      this.overlayWin.webContents.send('dusk:overlay-event', { type: 'state', state: this.overlayState });
    } catch {}
  }

  sendOverlayCapture(tabId, image) {
    if (!this.overlayReady || !this.overlayWin || this.overlayWin.isDestroyed()) return;
    // A capture is a large data URL. Drop oversized or empty ones.
    if (!image || typeof image !== 'string' || image.length > 600_000) return;
    try {
      this.overlayWin.webContents.send('dusk:overlay-event', { type: 'capture', tabId, image });
    } catch {}
  }

  showOverlay(state) {
    this.overlayState = state || { kind: 'none' };
    const win = this.ensureOverlayWindow();
    this.syncOverlayBounds();
    // Safety reset on every show: if no box is open, the overlay goes
    // click-through at once. This covers a show that follows a close
    // that happened while the window was hidden or minimized.
    if (this.overlayState.kind === 'none') this.resetOverlayIfIdle('show-none');
    // Tooltip, toast and preview are display-only. They must NEVER
    // hold the mouse, even if modal mode was left on by an old box.
    const displayOnly = ['tooltip', 'toast', 'preview', 'addedtoast'].includes(this.overlayState.kind);
    if (displayOnly) this.overlayModalMode = false;
    // Modal mode: the whole overlay window holds the mouse, so a
    // pointer move off the star never reaches the shell (and can
    // never hide the box). showOverlay normally forces pass-through,
    // so re-apply it after showing a modal.
    if (this.overlayState.kind === 'modal' && this.overlayModalMode) {
      try { win.setIgnoreMouseEvents(false); } catch {}
    } else if (displayOnly) {
      try { win.setIgnoreMouseEvents(true, { forward: true }); } catch {}
    }
    if (this.overlayState.kind === 'none') {
      this.hideOverlay();
      return true;
    }
    this.overlayDismissToken += 1;
    const isModalKind = this.overlayState.kind === 'modal';
    // FOCUSABLE MUST BE ON BEFORE SHOW OR THE WINDOW CAN NEVER TAKE
    // KEYBOARD (main cause of "typing does not work" in the box).
    // The overlay window is created with focusable:false. Turning it
    // on after the window is shown on Windows often fails to route
    // keys. So: make it focusable first, show it, put keyboard focus
    // on its page, and only then force pass-through when the box is
    // not a modal. A modal keeps the mouse (modal-mode).
    if (isModalKind || this.overlayModalMode) {
      try { win.setFocusable(true); } catch {}
    }
    win.setAlwaysOnTop(true, 'screen-saver');
    if (!(isModalKind && this.overlayModalMode)) {
      win.setIgnoreMouseEvents(true, { forward: true });
    } else {
      try { win.setIgnoreMouseEvents(false); } catch {}
    }
    this.startOverlayWatchdog();
    const token = this.overlayDismissToken;
    const visible = () => {
      if (this.closed || win.isDestroyed() || this.overlayWin !== win) return;
      if (token !== this.overlayDismissToken && this.overlayState.kind === 'none') return;
      if (!this.overlayVisible) {
        this.overlayVisible = true;
        win.showInactive();
      }
      win.moveTop();
      // A modal box needs real keyboard focus in its own window.
      // showInactive does not focus. So focus the page and the
      // window, in that order, after the window is visible.
      if (isModalKind || this.overlayModalMode) {
        try { win.webContents.focus(); } catch {}
        try { win.focus(); } catch {}
      }
      this.sendOverlayState();
    };
    if (this.overlayReady) visible();
    else {
      this.overlayVisible = true;
      win.once('ready-to-show', visible);
      setTimeout(visible, 350);
    }
    return true;
  }

  // Force the overlay window back to click-through and clear any
  // modal hold. Called on every close path, on window blur/focus,
  // on show with no box, and by a watchdog timer. This is the guard
  // that stops the app from ever feeling dead after a box closes.
  resetOverlayIfIdle(reason) {
    if (reason) { /* reason kept for future logging; never log per tick */ }
    const kind = this.overlayState?.kind || 'none';
    const boxOpen = kind !== 'none' && this.overlayVisible;
    if (boxOpen && !this.overlayOwedToClose) return false;
    this.overlayModalMode = false;
    this.overlayHovered = false;
    const win = this.overlayWin;
    if (!win || win.isDestroyed()) return false;
    try { win.setIgnoreMouseEvents(true, { forward: true }); } catch {}
    return true;
  }

  startOverlayWatchdog() {
    if (this.overlayWatchdog) return;
    this.overlayWatchdog = setInterval(() => {
      if (this.closed) { clearInterval(this.overlayWatchdog); this.overlayWatchdog = null; return; }
      // Cheap guard only: if no box is open (or a close is owed),
      // force click-through. No IPC, no logging, no state sends.
      const kind = this.overlayState?.kind || 'none';
      if (kind === 'none' || this.overlayOwedToClose) this.resetOverlayIfIdle('watchdog');
      // A modal that stayed open with no owner for a long time is
      // closed by the owner paths (Escape/backdrop/button). The
      // watchdog only fixes the mouse, it does not close boxes.
    }, 1500);
  }

  hideOverlay() {
    this.overlayModalMode = false;
    this.overlayHovered = false;
    this.overlayState = { kind: 'none' };
    this.overlayDismissToken += 1;
    // ALWAYS re-arm click-through, even if the window was already
    // hidden. The old early return left the window holding the
    // mouse when the close happened while it was not visible.
    try {
      if (this.overlayWin && !this.overlayWin.isDestroyed()) {
        this.overlayWin.setIgnoreMouseEvents(true, { forward: true });
      }
    } catch {}
    // Hand keyboard and mouse back to the main window at once.
    // Without this, the overlay keeps focus after the box closes
    // and the next star click (and next typing) feels dead.
    try { this.win?.focus(); } catch {}
    try { this.win?.webContents.focus(); } catch {}
    if (!this.overlayVisible) return true;
    this.overlayVisible = false;
    // Hide at once (Bug 2): the old 210 ms wait left a stuck card on
    // screen after the mouse left. The overlay runs its close animation
    // itself before it asks to hide, so instant hide here is safe.
    if (this.overlayWin && !this.overlayWin.isDestroyed()) {
      try { this.overlayWin.webContents.send('dusk:overlay-event', { type: 'state', state: { kind: 'none' } }); } catch {}
      try { this.overlayWin.hide(); } catch {}
    }
    return true;
  }

  setOverlayHover(hovered) {
    const kind = this.overlayState?.kind || 'none';
    // Display-only kinds and the idle state never hold the mouse.
    if (kind === 'none' || kind === 'tooltip' || kind === 'toast' || kind === 'preview' || kind === 'addedtoast') {
      this.overlayHovered = false;
      return this.resetOverlayIfIdle('hover-idle') || true;
    }
    this.overlayHovered = Boolean(hovered);
    if (this.overlayWin && !this.overlayWin.isDestroyed()) {
      try { this.overlayWin.setIgnoreMouseEvents(!this.overlayHovered, { forward: true }); } catch {}
    }
    return true;
  }

  setOverlayHandlers(handlers) {
    this.overlayHandlers = handlers || {};
    return true;
  }

  handleOverlayAction(kind, action, payload = {}) {
    // Callbacks live in the main renderer. Forward the click there over
    // the normal event channel; the renderer dispatches to its handler
    // table (src/lib/overlay.ts). Functions cannot cross IPC.
    const fields = { ...(payload.fields || {}), ...(this.overlayFieldValues || {}) };
    const handlerByKind = {
      menu: 'onMenuItem',
      dropdown: 'onDropdownItem',
      panel: 'onPanelItem',
      select: 'onSelect',
      address: 'onAddressPick',
      tabsearch: 'onTabSearchAction',
      modal: 'onModalAction',
      sidepanel: 'onSidePanelAction',
      addmenu: 'onAddMenuItem',
      addedtoast: 'onAddedToastAction',
    };
    const handler = handlerByKind[kind];
    this.send('overlay-action', { kind, handler, action, fields, payload });
    return true;
  }

  dispatchOverlayEvent(name, ...args) {
    const known = {
      onOverlayFieldChange: (kind, field, value) => ({ kind, field, value }),
      onTextInput: (kind, value) => ({ kind, value }),
      onOverlayAddressKey: (kind, key) => ({ kind, key }),
      onOverlayDismiss: () => ({}),
      onPanelClosed: () => ({}),
    };
    const build = known[name];
    if (!build) return true;
    this.send('overlay-action', { kind: null, handler: name, args: build(...args) });
    return true;
  }

  async captureTabImage(tabId) {
    const tab = this.tabs.find((item) => item.id === tabId);
    if (!tab?.view) return null;
    try {
      const image = await tab.view.webContents.capturePage();
      if (!image || image.isEmpty()) return null;
      return 'data:image/png;base64,' + image.toPNG().toString('base64');
    } catch {
      return null;
    }
  }

  async pickShortcutPicture() {
    const result = await dialog.showOpenDialog(this.win, {
      title: 'Choose a picture',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'] }],
    });
    const source = result.canceled ? '' : result.filePaths[0];
    if (!source) return '';
    return this.copyPictureToProfile(source);
  }

  copyPictureToProfile(source) {
    if (!source || !fs.existsSync(source)) throw new Error('That picture file is gone.');
    const ext = path.extname(source).toLowerCase();
    const mimeByExt = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };
    const dir = path.join(this.store.dir, 'shortcut-pictures');
    fs.mkdirSync(dir, { recursive: true });
    const name = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    const target = path.join(dir, name);
    fs.copyFileSync(source, target);
    const bytes = fs.readFileSync(target);
    if (bytes.length > 2 * 1024 * 1024) {
      try { fs.rmSync(target, { force: true }); } catch {}
      throw new Error('That picture is too large.');
    }
    const mime = mimeByExt[ext] || 'image/png';
    return `data:${mime};base64,${bytes.toString('base64')}`;
  }

  openExtensionPage(extensionId) {
    const list = listInstalledExtensions(this.session, this.store);
    const item = list.find((extension) => extension.id === extensionId);
    if (!item) throw new Error('Extension not found.');
    if (item.actionPopup) {
      const clean = String(item.actionPopup).replace(/^\/+/, '');
      const url = `chrome-extension://${item.id}/${clean}`;
      const win = new BrowserWindow({
        width: 380,
        height: 560,
        title: item.name || 'Extension',
        autoHideMenuBar: true,
        backgroundColor: '#1f1f1f',
        roundedCorners: true,
        show: false,
        webPreferences: {
          session: this.session,
          contextIsolation: true,
        },
      });
      win.once('ready-to-show', () => {
        try { win.show(); } catch {}
      });
      win.loadURL(url);
      return true;
    }
    if (item.optionsUrl) {
      const clean = String(item.optionsUrl).replace(/^\/+/, '');
      const url = `chrome-extension://${item.id}/${clean}`;
      const tab = this.createTab(url, { activate: true });
      return this.serializeTab(tab);
    }
    throw new Error('This extension has no page to open.');
  }

  switchProfile(profileId) {
    if (this.onSwitchProfile) return this.onSwitchProfile(profileId);
    if (this.onOpenProfile) {
      this.onOpenProfile(profileId);
      try { this.win.close(); } catch {}
      return true;
    }
    throw new Error('Profile switching is not available.');
  }

  createTab(url = INTERNAL_NEWTAB, options = {}) {
    const tab = {
      controller: this,
      id: uid('tab'),
      url: '',
      reloadToken: 0,
      title: 'New tab',
      favicon: '',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      pinned: Boolean(options.pinned),
      muted: false,
      audible: false,
      hasVideo: false,
      videoKind: null,
      suspended: false,
      reader: false,
      groupId: options.groupId || null,
      error: null,
      lastActive: Date.now(),
      view: null,
      attached: false,
      scrollY: 0,
      sectionHistory: null,
      reloadToken: 0,
    };
    this.tabs.push(tab);
    if (options.activate !== false) {
      this.activeTabId = tab.id;
    }
    if (isSettingsUrl(url)) {
      tab.url = url;
      tab.title = 'Settings';
      tab.sectionHistory = { entries: [url], index: 0 };
    } else if (isManagerUrl(url)) {
      tab.url = url;
      tab.title = managerTitleFor(url);
      tab.sectionHistory = { entries: [url], index: 0 };
    } else if (url && url !== INTERNAL_NEWTAB && !url.startsWith('dusk://')) {
      this.navigateTab(tab, url);
    } else {
      tab.url = INTERNAL_NEWTAB;
      tab.title = 'New tab';
    }
    if (this.tabs.length === 1) this.activeTabId = tab.id;
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();
    return tab;
  }

  navigateTab(tab, input) {
    const target = normalizeAddress(input, this.store.settings);
    if (!this.extensionsLoaded && target && !target.startsWith('dusk://') && !isSettingsUrl(target) && !isManagerUrl(target)) {
      this.extensionsLoaded = true;
      void this.loadExtensions();
    }
    tab.suspended = false;
    if (target === INTERNAL_NEWTAB) {
      this.destroyView(tab);
      tab.url = INTERNAL_NEWTAB;
      tab.title = 'New tab';
      tab.favicon = '';
      tab.error = null;
      tab.sectionHistory = null;
      this.attachActiveView();
      this.queueState();
      return;
    }
    if (isSettingsUrl(target)) {
      this.navigateSettings(tab, target);
      return;
    }
        if (isManagerUrl(target)) {
      // One tab per page type: reuse it instead of duplicating, like Settings.
      // But when the current tab is itself an internal page, navigate it in
      // place so Back and Forward keep a real stack inside the pages.
      if (isInternalPageUrl(tab.url)) {
        this.navigateInternal(tab, target);
        return;
      }
      const existing = this.tabs.find((entry) => entry.url === target && entry.id !== tab.id);
      if (existing) {
        this.activateTab(existing.id);
        return;
      }
      this.navigateInternal(tab, target);
      return;
    }
    tab.sectionHistory = null;
    if (tab.url === target && tab.view) {
      tab.view.webContents.reload();
      this.queueState();
      return;
    }
    tab.url = target;
    tab.title = getDomain(target) || 'Loading…';
    tab.loading = true;
    tab.error = null;
    const view = this.ensureView(tab);
    view.webContents.loadURL(target).catch((error) => {
      tab.loading = false;
      tab.error = error.message;
      this.queueState();
    });
    if (this.activeTabId === tab.id) this.attachActiveView();
    this.queueState();
  }

  // Settings is an internal page with no web view. It keeps a per-tab
  // section history so Back/Forward change the section, and the address
  // always shows the section URL.
  navigateSettings(tab, target, options = {}) {
    this.destroyView(tab);
    tab.url = target;
    tab.title = 'Settings';
    tab.favicon = '';
    tab.error = null;
    if (!options.resetHistory) {
      if (!tab.sectionHistory) {
        tab.sectionHistory = { entries: [target], index: 0 };
      } else {
        const history = tab.sectionHistory;
        const current = history.entries[history.index];
        if (current !== target) {
          history.entries = history.entries.slice(0, history.index + 1);
          history.entries.push(target);
          history.index += 1;
        }
      }
    } else {
      tab.sectionHistory = { entries: [target], index: 0 };
    }
    if (!this.isPrivate) this.store.addHistory({ url: target, title: 'Settings' });
    this.attachActiveView();
    this.queueState();
  }

  openSettingsTab(section = 'general', options = {}) {
    const known = ['general', 'security', 'appearance', 'privacy', 'performance', 'downloads', 'extensions', 'passwords', 'profiles', 'import', 'shortcuts', 'advanced'];
    const name = known.includes(section) ? section : 'general';
    const url = name === 'general' ? INTERNAL_SETTINGS : `${INTERNAL_SETTINGS}/${name}`;
    const existing = this.tabs.find((tab) => isSettingsUrl(tab.url));
    if (existing) {
      if (existing.url !== url) {
        this.navigateSettings(existing, url, { resetHistory: Boolean(options.resetHistory) });
      }
      this.activateTab(existing.id);
      return existing;
    }
    const tab = this.createTab(url, { activate: true });
    return tab;
  }

  // Settings and the manager pages (History, Bookmarks, Downloads,
  // Extensions) are internal pages with no web view. One tab per page.
  internalHistoryFor(tab) {
    if (!tab || !isInternalPageUrl(tab.url)) return null;
    if (!tab.sectionHistory) {
      tab.sectionHistory = { entries: [tab.url], index: 0 };
    }
    return tab.sectionHistory;
  }

  navigateInternal(tab, target, options = {}) {
    this.destroyView(tab);
    tab.url = target;
    tab.title = managerTitleFor(target);
    tab.favicon = '';
    tab.error = null;
    if (!options.resetHistory) {
      if (!tab.sectionHistory) {
        tab.sectionHistory = { entries: [target], index: 0 };
      } else {
        const history = tab.sectionHistory;
        const current = history.entries[history.index];
        if (current !== target) {
          history.entries = history.entries.slice(0, history.index + 1);
          history.entries.push(target);
          history.index += 1;
        }
      }
    } else {
      tab.sectionHistory = { entries: [target], index: 0 };
      tab.reloadToken = (tab.reloadToken || 0) + 1;
    }
    if (!this.isPrivate) this.store.addHistory({ url: target, title: tab.title });
    this.attachActiveView();
    this.queueState();
  }

  openManagerTab(url, options = {}) {
    const target = isManagerUrl(url) ? url : INTERNAL_HISTORY;
    const existing = this.tabs.find((tab) => tab.url === target);
    if (existing) {
      if (options.resetHistory) {
        this.navigateInternal(existing, target, { resetHistory: true });
      }
      this.activateTab(existing.id);
      return existing;
    }
    return this.createTab(target, { activate: true });
  }

  internalGoBack() {
    const tab = this.activeTab();
    const history = this.internalHistoryFor(tab);
    if (!history || history.index <= 0) return false;
    history.index -= 1;
    const url = history.entries[history.index];
    this.destroyView(tab);
    tab.url = url;
    tab.title = isSettingsUrl(url) ? 'Settings' : managerTitleFor(url);
    tab.favicon = '';
    tab.error = null;
    tab.sectionHistory = history;
    this.attachActiveView();
    this.queueState();
    return true;
  }

  internalGoForward() {
    const tab = this.activeTab();
    const history = this.internalHistoryFor(tab);
    if (!history || history.index >= history.entries.length - 1) return false;
    history.index += 1;
    const url = history.entries[history.index];
    this.destroyView(tab);
    tab.url = url;
    tab.title = isSettingsUrl(url) ? 'Settings' : managerTitleFor(url);
    tab.favicon = '';
    tab.error = null;
    tab.sectionHistory = history;
    this.attachActiveView();
    this.queueState();
    return true;
  }

  settingsHistoryFor(tab) {
    if (!tab || !isSettingsUrl(tab.url)) return null;
    if (!tab.sectionHistory) {
      tab.sectionHistory = { entries: [tab.url], index: 0 };
    }
    return tab.sectionHistory;
  }

  settingsGoBack() {
    const tab = this.activeTab();
    const history = this.settingsHistoryFor(tab);
    if (!history || history.index <= 0) return false;
    history.index -= 1;
    return this.settingsApply(tab, history.entries[history.index], history);
  }

  settingsGoForward() {
    const tab = this.activeTab();
    const history = this.settingsHistoryFor(tab);
    if (!history || history.index >= history.entries.length - 1) return false;
    history.index += 1;
    return this.settingsApply(tab, history.entries[history.index], history);
  }

  settingsApply(tab, url, history) {
    this.destroyView(tab);
    tab.url = url;
    tab.title = 'Settings';
    tab.favicon = '';
    tab.error = null;
    tab.sectionHistory = history;
    this.attachActiveView();
    this.queueState();
    return true;
  }

  closeTab(tabId, options = {}) {
    const index = this.tabs.findIndex((tab) => tab.id === tabId);
    if (index < 0) return;
    const [tab] = this.tabs.splice(index, 1);
    if (tab.url && tab.url !== INTERNAL_NEWTAB) {
      // Cap the reopen stack: 30 entries, oldest dropped first.
      this.closedTabs.push({ url: tab.url, title: tab.title, pinned: tab.pinned, groupId: tab.groupId });
      while (this.closedTabs.length > 30) this.closedTabs.shift();
    }
    this.destroyView(tab);
    if (this.tileLayout && Array.isArray(this.tileLayout.tabs)) {
      this.tileLayout.tabs = this.tileLayout.tabs.filter((id) => id !== tabId);
      if (this.tileLayout.tabs.length < 2) this.tileLayout = null;
      else if (this.tileLayout.tabs.length === 2) this.tileLayout.mode = 'split2';
    }
    if (this.activeTabId === tabId) {
      const next = this.tabs[Math.min(index, this.tabs.length - 1)];
      this.activeTabId = next?.id || null;
      if (!this.tabs.length && !options.keepWindow) {
        try { this.win.close(); } catch {}
        return;
      }
    }
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();
  }

  activateTab(tabId) {
    const tab = this.tabs.find((entry) => entry.id === tabId);
    if (!tab) return;
    this.activeTabId = tabId;
    tab.lastActive = Date.now();
    if (tab.suspended && tab.url && tab.url !== INTERNAL_NEWTAB) {
      tab.suspended = false;
      this.navigateTab(tab, tab.url);
      if (tab.scrollY) {
        tab.view?.webContents.once('did-finish-load', () => {
          tab.view?.webContents.executeJavaScript(`window.scrollTo(0, ${Number(tab.scrollY) || 0})`).catch(() => {});
        });
      }
    }
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();
  }

  setTileLayout(mode, tabIds, ratio, extra = {}) {
    const ids = Array.isArray(tabIds) ? tabIds.map((id) => String(id)) : [];
    const unique = [...new Set(ids)].filter((id) => this.tabs.some((tab) => tab.id === id));
    if (unique.length < 2) throw new Error('Tile at least two tabs.');
    const allowed = ['split2', 'columns', 'left-full', 'right-full', 'center', 'left-small', 'right-small', 'left-half', 'right-half'];
    const nextMode = allowed.includes(mode) ? mode : (unique.length === 2 ? 'split2' : 'columns');
    const r = (ratio === undefined || ratio === null) ? (this.tileLayout?.ratio ?? 0.5) : Math.min(0.85, Math.max(0.15, Number(ratio)));
    const prev = this.tileLayout || {};
    this.tileLayout = {
      mode: nextMode,
      tabs: unique.slice(0, 3),
      ratio: r,
      ratio2: (extra.ratio2 === undefined || extra.ratio2 === null) ? (prev.ratio2 ?? 0.5) : Math.min(0.85, Math.max(0.15, Number(extra.ratio2))),
      centerW: (extra.centerW === undefined || extra.centerW === null) ? (prev.centerW ?? 0.6) : Math.min(0.85, Math.max(0.3, Number(extra.centerW))),
      centerH: (extra.centerH === undefined || extra.centerH === null) ? (prev.centerH ?? 0.6) : Math.min(0.85, Math.max(0.3, Number(extra.centerH))),
    };
    if (!this.tileLayout.tabs.includes(this.activeTabId)) this.activeTabId = this.tileLayout.tabs[0];
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();
    return this.tileLayout;
  }

  clearTileLayout() {
    this.tileLayout = null;
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();
    return true;
  }

  untileTab(tabId) {
    if (!this.tileLayout) return true;
    this.tileLayout.tabs = this.tileLayout.tabs.filter((id) => id !== String(tabId));
    if (this.tileLayout.tabs.length < 2) this.tileLayout = null;
    else if (this.tileLayout.tabs.length === 2) this.tileLayout.mode = 'split2';
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();
    return true;
  }

  moveTab(tabId, toIndex) {
    const from = this.tabs.findIndex((tab) => tab.id === tabId);
    if (from < 0) return;
    const [tab] = this.tabs.splice(from, 1);
    // Pinned tabs stay first. A normal tab can never land in their
    // area; a pinned tab can only land with the pinned tabs.
    let minIndex = 0;
    this.tabs.forEach((entry, i) => { if (entry.pinned) minIndex = i + 1; });
    if (!tab.pinned) {
      let pinnedCount = 0;
      this.tabs.forEach((entry) => { if (entry.pinned) pinnedCount += 1; });
      minIndex = pinnedCount;
    }
    const target = Math.max(minIndex, Math.min(this.tabs.length, toIndex));
    this.tabs.splice(target, 0, tab);
    this.tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    this.queueState();
    this.scheduleWorkspaceSave();
  }

  detachTab(tabId) {
    const index = this.tabs.findIndex((tab) => tab.id === tabId);
    if (index < 0 || !this.onDetachTab) return false;
    const tab = this.tabs[index];
    let size = null;
    try {
      const bounds = this.win.getBounds();
      const maximized = this.win.isMaximized();
      const w = maximized ? 1100 : Math.max(900, Math.min(1600, bounds.width - 120));
      const h = maximized ? 750 : Math.max(560, Math.min(1000, bounds.height - 80));
      size = { width: Math.round(w), height: Math.round(h) };
    } catch {}
    const payload = {
      url: tab.url || INTERNAL_NEWTAB,
      pinned: Boolean(tab.pinned),
      isPrivate: Boolean(this.isPrivate),
      profileId: this.profileId,
      size,
    };
    const ok = this.onDetachTab(payload);
    if (!ok) return false;
    // Remove from this window. If it was the only tab, keep the
    // window open with a fresh new-tab page.
    const [removed] = this.tabs.splice(index, 1);
    this.destroyView(removed);
    if (this.activeTabId === tabId) {
      const next = this.tabs[Math.min(index, this.tabs.length - 1)];
      this.activeTabId = next?.id || null;
    }
    if (!this.tabs.length) {
      this.activeTabId = null;
      this.createTab(INTERNAL_NEWTAB);
    }
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();
    return true;
  }

  transferTab(tabId, targetController, options = {}) {
    if (!targetController || targetController === this || targetController.closed) return false;
    const index = this.tabs.findIndex((entry) => entry.id === tabId);
    if (index < 0) return false;
    const tab = this.tabs[index];

    // Sessions differ: cannot move the live view. Fall back to a
    // fresh tab in the target window (history is not preserved).
    if (this.session !== targetController.session) {
      const url = tab.url || INTERNAL_NEWTAB;
      const pinned = Boolean(tab.pinned);
      const [removed] = this.tabs.splice(index, 1);
      this.destroyView(removed);
      if (this.activeTabId === tabId) {
        const next = this.tabs[Math.min(index, this.tabs.length - 1)];
        this.activeTabId = next?.id || null;
      }
      if (!this.tabs.length) {
        this.activeTabId = null;
        this.createTab(INTERNAL_NEWTAB);
      }
      this.attachActiveView();
      this.queueState();
      this.scheduleWorkspaceSave();
      targetController.createTab(url, { activate: true, pinned });
      return true;
    }

    // Read the drop plan from the drag session when the caller did
    // not pass one.
    const dropOnPage = options.dropOnPage !== undefined
      ? Boolean(options.dropOnPage)
      : true;
    let dropIndex = options.dropIndex;
    if (dropIndex === undefined || dropIndex === null) {
      dropIndex = undefined;
    }

    const [removed] = this.tabs.splice(index, 1);
    removed.controller = targetController;

    if (this.activeTabId === tabId) {
      const next = this.tabs[Math.min(index, this.tabs.length - 1)];
      this.activeTabId = next?.id || null;
    }
    if (!this.tabs.length) {
      this.activeTabId = null;
      this.createTab(INTERNAL_NEWTAB);
    }

    // Detach the live view from this window without destroying it.
    if (removed.view && removed.attached) {
      try { this.win.contentView.removeChildView(removed.view); } catch {}
      removed.attached = false;
    }
    this.attachActiveView();
    this.queueState();
    this.scheduleWorkspaceSave();

    // Place the tab in the target, keeping pinned tabs first.
    const pinnedCount = targetController.tabs.filter((entry) => entry.pinned).length;
    const before = targetController.tabs.length;
    let minIndex = removed.pinned ? 0 : pinnedCount;
    let maxIndex = removed.pinned ? pinnedCount : before;
    let desired = typeof dropIndex === 'number' ? dropIndex : (dropOnPage ? before : before);
    desired = Math.max(minIndex, Math.min(maxIndex, desired));
    targetController.tabs.splice(desired, 0, removed);

    targetController.activeTabId = removed.id;

    if (removed.view) {
      try {
        targetController.win.contentView.addChildView(removed.view);
        removed.attached = true;
      } catch {}
    }
    targetController.attachActiveView();
    targetController.queueState();
    targetController.scheduleWorkspaceSave();
    return true;
  }

  togglePin(tabId) {
    const tab = this.tabs.find((entry) => entry.id === tabId);
    if (!tab) return;
    tab.pinned = !tab.pinned;
    this.tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    this.queueState();
    this.scheduleWorkspaceSave();
  }

  toggleMute(tabId) {
    const tab = this.tabs.find((entry) => entry.id === tabId);
    if (!tab?.view) return;
    tab.muted = !tab.muted;
    tab.view.webContents.setAudioMuted(tab.muted);
    this.queueState();
  }

  duplicateTab(tabId) {
    const tab = this.tabs.find((entry) => entry.id === tabId);
    if (!tab) return;
    this.createTab(tab.url, { activate: true, pinned: tab.pinned, groupId: tab.groupId });
  }

  reopenClosed() {
    const tab = this.closedTabs.pop();
    if (tab) this.createTab(tab.url, { activate: true, pinned: tab.pinned, groupId: tab.groupId });
  }

  destroyView(tab) {
    if (!tab?.view) return;
    if (tab.attached) {
      try {
        this.win.contentView.removeChildView(tab.view);
      } catch {
        // Window may be closing.
      }
      tab.attached = false;
    }
    try {
      tab.view.webContents.close();
    } catch {
      // Already closed.
    }
    tab.view = null;
  }

  async pollAudibleTabs() {
    // No work when the window is hidden or minimized.
    try {
      if (this.win?.isDestroyed() || this.win?.isMinimized() || !this.win?.isVisible()) return;
    } catch {}
    let changed = false;
    for (const tab of this.tabs) {
      if (!tab.view) continue;
      let audible = false;
      try { audible = tab.view.webContents.isCurrentlyAudible(); } catch { continue; }
      if (audible !== tab.audible) {
        tab.audible = audible;
        changed = true;
      }
      let mutedNow = tab.muted;
      try { mutedNow = tab.view.webContents.isAudioMuted(); } catch {}
      if (tab.muted !== mutedNow) {
        tab.muted = mutedNow;
        changed = true;
      }
      // Video check (part 2). Only the tab you can see gets a page
      // check; it runs at most once every ~5 s with the sound check.
      // YouTube watch pages count at once by address. Other pages
      // count only when a video element is playing (not paused, with
      // a real size). Failures mean "no video", never an error.
      const isActiveVisible = tab === this.activeTab() && tab.visible;
      if (isActiveVisible) {
        let hasVideo = false;
        let videoKind = null;
        const url = String(tab.url || '');
        let host = '';
        try { host = new URL(url).hostname.toLowerCase(); } catch {}
        const isYouTubeHost = host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' || host === 'm.youtube.com';
        let isWatch = false;
        try {
          const u = new URL(url);
          isWatch = isYouTubeHost && (u.pathname === '/watch' || u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/live/'));
        } catch {}
        if (isWatch) {
          hasVideo = true;
          videoKind = 'youtube';
        } else if (tab.view && !tab.view.webContents.isDestroyed()) {
          try {
            const found = await tab.view.webContents.executeJavaScript(`(() => {
              try {
                const vids = Array.from(document.querySelectorAll('video'));
                for (const v of vids) {
                  if (v.paused || v.ended) continue;
                  const r = v.getBoundingClientRect();
                  if (r.width < 80 || r.height < 45) continue;
                  return true;
                }
                return false;
              } catch { return false; }
            })()`, true);
            hasVideo = Boolean(found);
            videoKind = found ? 'video' : null;
          } catch {}
        }
        if (tab.hasVideo !== hasVideo || tab.videoKind !== videoKind) {
          tab.hasVideo = hasVideo;
          tab.videoKind = videoKind;
          changed = true;
        }
      } else if (tab.hasVideo || tab.videoKind) {
        tab.hasVideo = false;
        tab.videoKind = null;
        changed = true;
      }
    }
    if (changed) this.queueState();
  }

  suspendInactiveTabs() {
    if (!this.store.settings.performance.tabSuspension) return;
    const minutes = Number(this.store.settings.performance.suspendAfterMinutes) || 30;
    const cutoff = Date.now() - minutes * 60_000;
    const activeDownloads = this.downloads
      .list(this.profileId)
      .some((item) => ['progressing', 'paused'].includes(item.state));
    if (activeDownloads) return;
    for (const tab of this.tabs) {
      if (
        tab.id === this.activeTabId ||
        !tab.view ||
        tab.view.webContents.isCurrentlyAudible() ||
        tab.lastActive > cutoff
      ) {
        continue;
      }
      tab.view.webContents
        .executeJavaScript('window.scrollY')
        .then((scrollY) => {
          tab.scrollY = Number(scrollY) || 0;
        })
        .catch(() => {})
        .finally(() => {
          if (tab.id === this.activeTabId) return;
          this.destroyView(tab);
          tab.suspended = true;
          this.queueState();
        });
    }
  }

  nextTab(direction) {
    if (this.tabs.length < 2) return;
    const index = this.tabs.findIndex((tab) => tab.id === this.activeTabId);
    const next = (index + direction + this.tabs.length) % this.tabs.length;
    this.activateTab(this.tabs[next].id);
  }

  // ----- navigation --------------------------------------------------------

  goBack() {
    const tab = this.activeTab();
    if (this.settingsGoBack() || this.internalGoBack()) return;
    if (tab?.view?.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
      this.queueState();
    }
  }

  goForward() {
    const tab = this.activeTab();
    if (this.settingsGoForward() || this.internalGoForward()) return;
    if (tab?.view?.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
      this.queueState();
    }
  }

  reloadTab(tab) {
    if (!tab || isInternalTab(tab)) {
      // Internal pages are renderer-drawn; reload sends a fresh state with a
      // reload token so the page resets.
      if (tab && isInternalPageUrl(tab.url)) {
        tab.reloadToken = (tab.reloadToken || 0) + 1;
        this.queueState();
      }
      return;
    }
    if (!tab.view) {
      // Suspended tab with a real address: load it again in place.
      this.navigateTab(tab, tab.url);
      return;
    }
    tab.view.webContents.reload();
    this.queueState();
  }

  reload() {
    this.reloadTab(this.activeTab());
  }

  stop() {
    this.activeTab()?.view?.webContents.stop();
  }

  home() {
    const tab = this.activeTab();
    if (!tab) return;
    const home = this.store.settings.general.homepage || INTERNAL_NEWTAB;
    this.navigateTab(tab, home);
  }

  // ----- workspaces -------------------------------------------------------

  loadWorkspaceState() {
    const saved = this.store.getWorkspaces();
    let list = [];
    let activeId = null;
    if (Array.isArray(saved)) list = saved;
    else if (saved && Array.isArray(saved.list)) {
      list = saved.list;
      activeId = saved.activeId;
    }
    if (!list.length) {
      list = [
        {
          id: uid('ws'),
          name: 'Personal',
          color: this.store.settings.appearance.themes[this.store.settings.appearance.themeSlot]?.accent || '#B9A3FF',
          createdAt: Date.now(),
          tabs: [],
          groups: [],
        },
      ];
    }
    this.workspaces = list.map((workspace) => ({
      id: workspace.id || uid('ws'),
      name: workspace.name || 'Workspace',
      color: workspace.color || '#B9A3FF',
      createdAt: workspace.createdAt || Date.now(),
      tabs: Array.isArray(workspace.tabs) ? workspace.tabs : [],
      groups: Array.isArray(workspace.groups) ? workspace.groups : [],
      tileLayout: workspace.tileLayout || null,
    }));
    this.activeWorkspaceId = this.workspaces.some((workspace) => workspace.id === activeId)
      ? activeId
      : this.workspaces[0].id;
    const current = this.workspaces.find((workspace) => workspace.id === this.activeWorkspaceId);
    this.groups = current.groups.map((group) => ({ ...group }));
    const restore = this.store.settings.general.startupMode === 'continue';
    if (this.initialTab) {
      // A detached tab opens alone in its new window. Do not restore
      // the saved session tabs, or the new window would show them too.
      const init = this.initialTab;
      this.initialTab = null;
      this.createTab(init.url || INTERNAL_NEWTAB, { activate: true, pinned: Boolean(init.pinned) });
      return;
    }
    if (restore && current.tabs.length) {
      for (const snapshot of current.tabs) {
        this.createTab(snapshot.url, {
          activate: false,
          pinned: snapshot.pinned,
          groupId: snapshot.groupId,
        });
      }
      this.activeTabId = this.tabs[0].id;
      if (current.tileLayout && Array.isArray(current.tileLayout.indices)) {
        const ids = current.tileLayout.indices
          .map((index) => this.tabs[index]?.id)
          .filter(Boolean);
        if (ids.length >= 2) {
          this.tileLayout = { mode: current.tileLayout.mode || 'columns', tabs: ids, ratio: current.tileLayout.ratio, ratio2: current.tileLayout.ratio2, centerW: current.tileLayout.centerW, centerH: current.tileLayout.centerH };
        }
      }
      this.attachActiveView();
    } else {
      this.createTab(INTERNAL_NEWTAB);
    }
  }

  currentWorkspace() {
    return this.workspaces.find((workspace) => workspace.id === this.activeWorkspaceId);
  }

  saveWorkspaceSnapshot() {
    if (this.isPrivate) return;
    const workspace = this.currentWorkspace();
    if (!workspace) return;
    workspace.tabs = this.tabs
      .filter((tab) => tab.url && tab.url !== INTERNAL_NEWTAB)
      .map((tab) => ({
        url: tab.url,
        title: tab.title,
        pinned: tab.pinned,
        groupId: tab.groupId,
      }));
    workspace.groups = this.groups.map((group) => ({ ...group }));
    const savedTabs = this.tabs.filter((tab) => tab.url && tab.url !== INTERNAL_NEWTAB);
    if (this.tileLayout && Array.isArray(this.tileLayout.tabs)) {
      const indices = this.tileLayout.tabs
        .map((id) => savedTabs.findIndex((tab) => tab.id === id))
        .filter((index) => index >= 0);
      workspace.tileLayout = indices.length >= 2
        ? { mode: this.tileLayout.mode, indices, ratio: this.tileLayout.ratio, ratio2: this.tileLayout.ratio2, centerW: this.tileLayout.centerW, centerH: this.tileLayout.centerH }
        : null;
    } else {
      workspace.tileLayout = null;
    }
    this.store.saveWorkspaces({ activeId: this.activeWorkspaceId, list: this.workspaces });
  }

  scheduleWorkspaceSave() {
    clearTimeout(this.workspaceSaveTimer);
    this.workspaceSaveTimer = setTimeout(() => this.saveWorkspaceSnapshot(), 1200);
  }

  switchWorkspace(workspaceId) {
    if (workspaceId === this.activeWorkspaceId) return;
    const target = this.workspaces.find((workspace) => workspace.id === workspaceId);
    if (!target) return;
    this.saveWorkspaceSnapshot();
    for (const tab of [...this.tabs]) this.destroyView(tab);
    this.tabs = [];
    this.closedTabs = [];
    this.activeWorkspaceId = workspaceId;
    this.groups = target.groups.map((group) => ({ ...group }));
    if (target.tabs.length) {
      for (const snapshot of target.tabs) {
        this.createTab(snapshot.url, {
          activate: false,
          pinned: snapshot.pinned,
          groupId: snapshot.groupId,
        });
      }
      this.activeTabId = this.tabs[0].id;
    } else {
      this.createTab(INTERNAL_NEWTAB);
    }
    this.attachActiveView();
    this.queueState();
    if (!this.isPrivate) {
      this.store.saveWorkspaces({ activeId: this.activeWorkspaceId, list: this.workspaces });
    }
  }

  createWorkspace(name, color) {
    const workspace = {
      id: uid('ws'),
      name: String(name || 'New workspace').slice(0, 60),
      color: color || '#B9A3FF',
      createdAt: Date.now(),
      tabs: [],
      groups: [],
    };
    this.saveWorkspaceSnapshot();
    this.workspaces.push(workspace);
    if (!this.isPrivate) {
      this.store.saveWorkspaces({ activeId: this.activeWorkspaceId, list: this.workspaces });
    }
    this.queueState();
    return workspace;
  }

  renameWorkspace(workspaceId, name, color) {
    const workspace = this.workspaces.find((item) => item.id === workspaceId);
    if (!workspace) return;
    workspace.name = String(name || workspace.name).slice(0, 60);
    if (color) workspace.color = color;
    this.saveWorkspaceSnapshot();
    this.queueState();
  }

  deleteWorkspace(workspaceId) {
    if (this.workspaces.length <= 1) throw new Error('Keep at least one workspace.');
    if (workspaceId === this.activeWorkspaceId) {
      const next = this.workspaces.find((item) => item.id !== workspaceId);
      this.switchWorkspace(next.id);
    }
    this.workspaces = this.workspaces.filter((workspace) => workspace.id !== workspaceId);
    if (!this.isPrivate) {
      this.store.saveWorkspaces({ activeId: this.activeWorkspaceId, list: this.workspaces });
    }
    this.queueState();
  }

  createGroup(name, color) {
    const group = {
      id: uid('group'),
      name: String(name || 'New group').slice(0, 50),
      color: color || '#B9A3FF',
    };
    this.groups.push(group);
    const tab = this.activeTab();
    if (tab) tab.groupId = group.id;
    this.queueState();
    this.scheduleWorkspaceSave();
    return group;
  }

  updateGroup(groupId, update) {
    const group = this.groups.find((item) => item.id === groupId);
    if (!group) return;
    if (update.name) group.name = String(update.name).slice(0, 50);
    if (update.color) group.color = update.color;
    this.queueState();
    this.scheduleWorkspaceSave();
  }

  assignGroup(tabId, groupId) {
    const tab = this.tabs.find((item) => item.id === tabId);
    if (!tab) return;
    tab.groupId = groupId || null;
    this.queueState();
    this.scheduleWorkspaceSave();
  }

  // ----- shortcuts --------------------------------------------------------

  handleShortcut(input) {
    if (!input || input.type !== 'keyDown') return false;
    const key = String(input.key || '').toLowerCase();
    const code = String(input.code || '').toLowerCase();
    const ctrl = input.control || input.meta;
    const shift = input.shift;
    const alt = input.alt;

    if (key === 'f12' || (ctrl && shift && key === 'i')) {
      this.openDevTools();
      return true;
    }
    if (key === 'f11') {
      this.win.setFullScreen(!this.win.isFullScreen());
      return true;
    }
    if (ctrl && !shift && key === 't') {
      this.createTab(INTERNAL_NEWTAB, { activate: true });
      return true;
    }
    if (ctrl && !shift && key === 'w') {
      if (this.activeTabId) this.closeTab(this.activeTabId);
      return true;
    }
    if (ctrl && shift && key === 't') {
      this.reopenClosed();
      return true;
    }
    if (ctrl && !shift && key === 'l') {
      this.send('shortcut', { action: 'focus-address' });
      return true;
    }
    if (ctrl && !shift && key === 'r') {
      this.reload();
      return true;
    }
    if (key === 'f5') {
      this.reload();
      return true;
    }
    if (ctrl && !shift && key === 'd') {
      this.send('shortcut', { action: 'bookmark-page' });
      return true;
    }
    if (ctrl && !shift && key === 'h') {
      this.openManagerTab(INTERNAL_HISTORY);
      return true;
    }
    if (ctrl && !shift && key === 'j') {
      this.openManagerTab(INTERNAL_DOWNLOADS);
      return true;
    }
    if (ctrl && !shift && key === ',') {
      this.openSettingsTab('general');
      return true;
    }
    if (ctrl && shift && key === 'n') {
      this.onNewPrivate?.();
      return true;
    }
    if (ctrl && key === 'tab') {
      this.nextTab(shift ? -1 : 1);
      return true;
    }
    if (alt && (key === 'arrowleft' || key === 'left' || code === 'arrowleft')) {
      this.goBack();
      return true;
    }
    if (alt && (key === 'arrowright' || key === 'right' || code === 'arrowright')) {
      this.goForward();
      return true;
    }
    if (key === 'escape') {
      this.stop();
      this.send('shortcut', { action: 'escape' });
      return false;
    }
    if (ctrl && shift && key === 'delete') {
      this.send('shortcut', { action: 'open-privacy' });
      return true;
    }
    return false;
  }

  // ----- context menu / devtools -----------------------------------------

  showContextMenu(tab, params) {
    const template = [];
    if (params.linkURL) {
      template.push(
        {
          label: 'Open link in new tab',
          click: () => this.createTab(params.linkURL, { activate: true }),
        },
        { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) },
        { type: 'separator' },
      );
    }
    if (params.srcURL && params.mediaType === 'image') {
      template.push(
        { label: 'Open image in new tab', click: () => this.createTab(params.srcURL, { activate: true }) },
        { label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) },
        { type: 'separator' },
      );
    }
    if (params.selectionText) {
      template.push(
        { role: 'copy' },
        {
          label: 'Search for selection',
          click: () => this.createTab(params.selectionText, { activate: true }),
        },
        { type: 'separator' },
      );
    }
    if (params.isEditable) {
      template.push(
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
      );
    }
    template.push(
      { label: 'Back', enabled: tab.view?.webContents.navigationHistory.canGoBack(), click: () => this.goBack() },
      { label: 'Forward', enabled: tab.view?.webContents.navigationHistory.canGoForward(), click: () => this.goForward() },
      { label: 'Reload', click: () => this.reloadTab(tab) },
      { type: 'separator' },
      { label: 'Inspect element', click: () => tab.view?.webContents.inspectElement(params.x, params.y) },
    );
    Menu.buildFromTemplate(template).popup({ window: this.win });
  }

  openDevTools() {
    const tab = this.activeTab();
    if (tab?.view) tab.view.webContents.openDevTools({ mode: 'detach' });
    else this.win.webContents.openDevTools({ mode: 'detach' });
  }

  // ----- reading mode -----------------------------------------------------

  async toggleReader() {
    const tab = this.activeTab();
    if (!tab?.view || isInternalTab(tab)) return false;
    const contents = tab.view.webContents;
    if (tab.reader) {
      await contents.executeJavaScript(
        `(() => { document.getElementById('__dusk-reader')?.remove(); document.documentElement.style.overflow=''; })()`,
      );
      tab.reader = false;
      this.queueState();
      return false;
    }
    const ok = await contents.executeJavaScript(`(() => {
      const source = document.querySelector('article') || document.querySelector('main') || document.body;
      if (!source || source.innerText.trim().length < 400) return false;
      const clone = source.cloneNode(true);
      clone.querySelectorAll('script,style,nav,aside,footer,header,form,iframe,button,.ad,.ads,[role="navigation"]').forEach((n) => n.remove());
      const title = document.title || '';
      const root = document.createElement('div');
      root.id = '__dusk-reader';
      root.innerHTML = '<div class="__dusk-reader-bg"></div><main class="__dusk-reader-page"><div class="__dusk-reader-controls"><button data-font="-">A−</button><button data-font="+">A＋</button><button data-theme="dark">Dark</button><button data-theme="sepia">Sepia</button><button data-close>Close</button></div><h1>' + title.replace(/</g,'&lt;') + '</h1><div class="__dusk-reader-content">' + clone.innerHTML + '</div></main>';
      const style = document.createElement('style');
      style.id = '__dusk-reader-style';
      style.textContent = \`
        #__dusk-reader { position:fixed; inset:0; z-index:2147483647; overflow:auto; font-family: Inter, Segoe UI, system-ui, sans-serif; }
        .__dusk-reader-bg { position:fixed; inset:0; background:#1a1a1a; }
        .__dusk-reader-page { position:relative; max-width:760px; margin:0 auto; padding:64px 32px 120px; color:#efefef; font-size:20px; line-height:1.75; }
        .__dusk-reader-page h1 { font-size:2.2em; line-height:1.2; margin:0 0 32px; }
        .__dusk-reader-page img { max-width:100%; height:auto; border-radius:12px; }
        .__dusk-reader-page a { color:#c9b4ff; }
        .__dusk-reader-page pre { overflow:auto; background:#252525; padding:16px; border-radius:12px; }
        .__dusk-reader-page blockquote { border-left:3px solid #8f7bc4; margin-left:0; padding-left:20px; color:#c9c9c9; }
        .__dusk-reader-controls { position:fixed; top:20px; right:20px; display:flex; gap:8px; }
        .__dusk-reader-controls button { background:#303030; color:#f2f2f2; border:0; border-radius:10px; padding:8px 12px; cursor:pointer; }
        #__dusk-reader.sepia .__dusk-reader-bg { background:#f4ecd8; }
        #__dusk-reader.sepia .__dusk-reader-page { color:#3d3427; }
        #__dusk-reader.sepia .__dusk-reader-controls button { background:#e4d8bf; color:#3d3427; }
        #__dusk-reader.light .__dusk-reader-bg { background:#ffffff; }
        #__dusk-reader.light .__dusk-reader-page { color:#222222; }
        #__dusk-reader.light .__dusk-reader-controls button { background:#ececec; color:#222; }
      \`;
      document.head.appendChild(style);
      document.body.appendChild(root);
      document.documentElement.style.overflow = 'hidden';
      let size = 20;
      root.querySelector('[data-close]').addEventListener('click', () => {
        root.remove(); style.remove(); document.documentElement.style.overflow='';
      });
      root.querySelectorAll('[data-font]').forEach((button) => button.addEventListener('click', () => {
        size += button.dataset.font === '+' ? 2 : -2;
        size = Math.max(14, Math.min(32, size));
        root.querySelector('.__dusk-reader-page').style.fontSize = size + 'px';
      }));
      root.querySelectorAll('[data-theme]').forEach((button) => button.addEventListener('click', () => {
        root.classList.remove('light','sepia');
        root.classList.add(button.dataset.theme === 'sepia' ? 'sepia' : 'light');
      }));
      return true;
    })()`);
    tab.reader = Boolean(ok);
    this.queueState();
    return tab.reader;
  }

  // ----- password autofill ------------------------------------------------

  async autofill(tab) {
    if (!tab?.view) return 0;
    const entries = this.passwords.forOrigin(tab.url);
    if (!entries.length) return 0;
    const entry = entries[0];
    const result = await tab.view.webContents.executeJavaScript(`(() => {
      const user = ${JSON.stringify(entry.username)};
      const pass = ${JSON.stringify(entry.password)};
      const visible = (el) => el && el.offsetParent !== null;
      const inputs = [...document.querySelectorAll('input')].filter(visible);
      const password = inputs.find((el) => el.type === 'password');
      if (!password) return 0;
      const userInput = inputs.find((el) => el.type !== 'password' && ['text','email','tel',''].includes((el.type || '').toLowerCase()));
      if (userInput) {
        userInput.focus();
        userInput.value = user;
        userInput.dispatchEvent(new Event('input', { bubbles: true }));
        userInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      password.focus();
      password.value = pass;
      password.dispatchEvent(new Event('input', { bubbles: true }));
      password.dispatchEvent(new Event('change', { bubbles: true }));
      return 1;
    })()`);
    return Number(result) || 0;
  }

  // ----- privacy ----------------------------------------------------------

  async privacySnapshot() {
    const [cacheSize, cookies] = await Promise.all([
      this.session.getCacheSize().catch(() => 0),
      this.session.cookies.get({}).catch(() => []),
    ]);
    const domains = [...new Set(cookies.map((cookie) => cookie.domain.replace(/^\./, '')))].sort();
    return {
      cacheBytes: cacheSize,
      cookieCount: cookies.length,
      domains,
      historyCount: this.store.history.length,
      downloadsCount: this.downloads.list(this.profileId).length,
      passwordCount: this.passwords.count(),
      permissions: permissionRows(this.store),
      trackingProtection: this.store.settings.privacy.trackingProtection,
      blockThirdPartyCookies: this.store.settings.privacy.blockThirdPartyCookies,
      blockPopups: this.store.settings.privacy.blockPopups,
      private: this.isPrivate,
    };
  }

  async clearData(payload = {}) {
    const items = new Set(payload.items || ['history', 'cookies', 'cache', 'downloads', 'passwords', 'permissions']);
    const range = payload.range || 'all';
    const since =
      range === 'hour'
        ? Date.now() - 3_600_000
        : range === 'day'
          ? Date.now() - 86_400_000
          : range === 'week'
            ? Date.now() - 7 * 86_400_000
            : range === 'month'
              ? Date.now() - 28 * 86_400_000
              : 0;
    const results = {};

    if (items.has('history')) {
      this.store.clearHistory(since);
      results.history = true;
    }
    if (items.has('cookies')) {
      await this.session.clearStorageData({ storages: ['cookies'] });
      results.cookies = true;
    }
    if (items.has('cache')) {
      await this.session.clearCache();
      results.cache = true;
    }
    if (items.has('downloads')) {
      if (since) {
        const state = this.downloads.profiles.get(this.profileId);
        if (state) {
          state.items = state.items.filter(
            (item) => ['progressing', 'paused'].includes(item.state) || item.startedAt >= since,
          );
          state.store.saveDownloads(state.items);
          this.downloads.notify(this.profileId);
        }
      } else {
        this.downloads.clear(this.profileId);
      }
      results.downloads = true;
    }
    if (items.has('passwords')) {
      this.passwords.clear();
      results.passwords = true;
    }
    if (items.has('permissions')) {
      this.store.updateSettings({ privacy: { permissions: {} } });
      results.permissions = true;
    }
    if (items.has('siteData')) {
      await this.session.clearStorageData({
        storages: ['localstorage', 'indexdb', 'websql', 'serviceworkers', 'shadercache', 'cachestorage'],
      });
      results.siteData = true;
    }
    if (items.has('autofill')) {
      await this.session.clearStorageData({ storages: ['shadercache'] });
      results.autofill = false;
    }
    this.send('privacy-changed', await this.privacySnapshot());
    this.send('settings-changed', this.store.settings);
    return results;
  }

  async clearSiteData(origin) {
    let normalized = '';
    try {
      normalized = new URL(origin.includes('://') ? origin : `https://${origin}`).origin;
    } catch {
      throw new Error('Enter a valid website.');
    }
    const cookies = await this.session.cookies.get({ url: normalized }).catch(() => []);
    for (const cookie of cookies) {
      const scheme = cookie.secure ? 'https' : 'http';
      const host = cookie.domain.replace(/^\./, '');
      await this.session.cookies.remove(`${scheme}://${host}${cookie.path || '/'}`, cookie.name).catch(() => {});
    }
    await this.session.clearStorageData({ origin: normalized }).catch(() => {});
    this.send('privacy-changed', await this.privacySnapshot());
    return true;
  }

  async clearPrivateData() {
    try {
      await this.session.clearStorageData();
      await this.session.clearCache();
      await this.session.clearAuthCache();
    } catch (error) {
      console.error('[private] Could not clear temporary session:', error.message);
    }
  }

  // ----- dialogs and backups ---------------------------------------------

  async exportBookmarks() {
    const result = await dialog.showSaveDialog(this.win, {
      title: 'Export bookmarks',
      defaultPath: 'dusk-bookmarks.html',
      filters: [{ name: 'Bookmark HTML', extensions: ['html', 'htm'] }],
    });
    if (result.canceled || !result.filePath) return false;
    fs.writeFileSync(result.filePath, bookmarkHtml(this.store.listBookmarks()), 'utf8');
    return true;
  }

  // Bookmarks with folder "New tab shortcuts" are the new-tab tiles.
  // Keep both stores in sync so a tile and its bookmark stay one item.
  syncBookmarkRemoved(bookmark) {
    const shortcuts = [...(this.store.settings.appearance?.newTab?.shortcuts || [])];
    const index = shortcuts.findIndex((item) => item.id === bookmark.id);
    if (index < 0) return;
    shortcuts.splice(index, 1);
    this.store.updateSettings({ appearance: { newTab: { shortcuts } } });
    this.send('settings-changed', this.store.settings);
  }

  syncBookmarkToShortcut(bookmark) {
    if (!bookmark) return;
    const shortcuts = [...(this.store.settings.appearance?.newTab?.shortcuts || [])];
    if (bookmark.folder === 'New tab shortcuts') {
      const existing = shortcuts.find((item) => item.id === bookmark.id || item.url === bookmark.url);
      const next = existing
        ? { ...existing, id: bookmark.id, title: bookmark.title, url: bookmark.url }
        : { id: bookmark.id, title: bookmark.title, url: bookmark.url };
      const index = shortcuts.findIndex((item) => item.id === bookmark.id || item.url === bookmark.url);
      if (index >= 0) shortcuts[index] = next;
      else shortcuts.push(next);
    } else {
      const index = shortcuts.findIndex((item) => item.id === bookmark.id);
      if (index >= 0) shortcuts.splice(index, 1);
    }
    this.store.updateSettings({ appearance: { newTab: { shortcuts } } });
    this.send('settings-changed', this.store.settings);
  }

  syncShortcutBookmarks(payload) {
    const nextShortcuts = payload?.appearance?.newTab?.shortcuts;
    if (!Array.isArray(nextShortcuts)) return;
    const current = this.store.settings.appearance?.newTab?.shortcuts || [];
    const nextUrls = new Set(nextShortcuts.map((item) => item.url));
    const removed = current.filter((item) => !nextShortcuts.some((next) => next.id === item.id || next.url === item.url));
    for (const item of removed) {
      const bookmark = this.store.bookmarks.find((entry) => entry.id === item.id && entry.folder === 'New tab shortcuts');
      if (bookmark) this.store.removeBookmark(bookmark.id);
    }
    for (const item of nextShortcuts) {
      const bookmark = this.store.bookmarks.find((entry) => entry.id === item.id || entry.url === item.url);
      if (bookmark) {
        if (bookmark.folder !== 'New tab shortcuts' || bookmark.title !== item.title || bookmark.url !== item.url) {
          this.store.updateBookmark(bookmark.id, { title: item.title, url: item.url, folder: 'New tab shortcuts' });
        }
      } else {
        this.store.bookmarks.unshift({
          id: String(item.id || `bm-${crypto.randomUUID()}`).startsWith('bm-') ? String(item.id) : `bm-${crypto.randomUUID()}`,
          title: String(item.title || item.url || 'Untitled').slice(0, 500),
          url: String(item.url || ''),
          folder: 'New tab shortcuts',
          createdAt: Date.now(),
        });
        this.store.saveBookmarks?.();
      }
    }
    this.send('bookmarks-changed', this.store.listBookmarks());
  }

  async importBookmarks() {
    const result = await dialog.showOpenDialog(this.win, {
      title: 'Import bookmarks',
      properties: ['openFile'],
      filters: [{ name: 'Bookmark HTML', extensions: ['html', 'htm'] }],
    });
    if (result.canceled || !result.filePaths[0]) return 0;
    const html = fs.readFileSync(result.filePaths[0], 'utf8');
    const items = parseBookmarkHtml(html);
    let added = 0;
    for (const item of items) {
      const before = this.store.bookmarks.length;
      this.store.addBookmark({ ...item, folder: 'Imported' });
      if (this.store.bookmarks.length > before) added += 1;
    }
    this.send('bookmarks-changed', this.store.listBookmarks());
    return added;
  }

  async exportThemes() {
    const result = await dialog.showSaveDialog(this.win, {
      title: 'Export Dusk themes',
      defaultPath: 'dusk-themes.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    fs.writeFileSync(
      result.filePath,
      JSON.stringify(
        { format: 'dusk-themes-v1', themes: this.store.settings.appearance.themes },
        null,
        2,
      ),
      'utf8',
    );
    return true;
  }

  async importThemes() {
    const result = await dialog.showOpenDialog(this.win, {
      title: 'Import Dusk themes',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const json = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
    const incoming = Array.isArray(json) ? json : json.themes;
    if (!Array.isArray(incoming) || !incoming.length) throw new Error('This file has no themes.');
    const themes = incoming.slice(0, 3).map((theme, index) => ({
      id: String(theme.id || `imported-${index}`),
      name: String(theme.name || `Imported ${index + 1}`).slice(0, 60),
      background: String(theme.background || '#171717'),
      surface: String(theme.surface || '#202020'),
      toolbar: String(theme.toolbar || '#252525'),
      tab: String(theme.tab || '#1d1d1d'),
      tabActive: String(theme.tabActive || '#303030'),
      tabInactive: String(theme.tabInactive || theme.tab || '#1d1d1d'),
      address: String(theme.address || '#2b2b2b'),
      addressText: String(theme.addressText || theme.text || '#F2F2F2'),
      button: String(theme.button || theme.elevated || '#383838'),
      buttonText: String(theme.buttonText || theme.text || '#F2F2F2'),
      danger: String(theme.danger || '#FF8D85'),
      success: String(theme.success || '#8FD6A5'),
      card: String(theme.card || '#303030'),
      elevated: String(theme.elevated || '#383838'),
      hover: String(theme.hover || '#353535'),
      selected: String(theme.selected || '#3a3149'),
      border: String(theme.border || '#383838'),
      text: String(theme.text || '#F2F2F2'),
      textSecondary: String(theme.textSecondary || '#AAAAAA'),
      textMuted: String(theme.textMuted || '#777777'),
      accent: String(theme.accent || '#B9A3FF'),
      accentText: String(theme.accentText || '#17121f'),
    }));
    const current = this.store.settings.appearance.themes;
    const merged = [...themes, ...current].slice(0, 3);
    this.store.updateSettings({ appearance: { themes: merged, themeSlot: 0 } });
    this.send('settings-changed', this.store.settings);
    return merged;
  }

  async exportBackup() {
    const result = await dialog.showSaveDialog(this.win, {
      title: 'Export Dusk local backup',
      defaultPath: 'dusk-backup.json',
      filters: [{ name: 'Dusk backup', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    const settings = structuredClone(this.store.settings);
    settings.extensions = { installed: [] };
    const backup = {
      format: 'dusk-backup-v1',
      createdAt: Date.now(),
      appVersion: app.getVersion(),
      bookmarks: this.store.listBookmarks(),
      settings,
      workspaces: { activeId: this.activeWorkspaceId, list: this.workspaces },
      note: 'Passwords are not included in this backup.',
    };
    fs.writeFileSync(result.filePath, JSON.stringify(backup, null, 2), 'utf8');
    return true;
  }

  async importBackup() {
    const result = await dialog.showOpenDialog(this.win, {
      title: 'Import Dusk local backup',
      properties: ['openFile'],
      filters: [{ name: 'Dusk backup', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths[0]) return false;
    const backup = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
    if (backup.format !== 'dusk-backup-v1') throw new Error('This is not a Dusk backup file.');
    const confirmation = await dialog.showMessageBox(this.win, {
      type: 'warning',
      buttons: ['Cancel', 'Import and replace'],
      defaultId: 0,
      cancelId: 0,
      title: 'Replace local browser data?',
      message: 'Import replaces bookmarks, settings, themes and workspaces for this profile.',
      detail: 'Passwords are not changed. Export a backup of the current data first if you need it.',
    });
    if (confirmation.response !== 1) return false;
    if (Array.isArray(backup.bookmarks)) this.store.replaceBookmarks(backup.bookmarks);
    if (backup.settings) {
      const settings = backup.settings;
      settings.extensions = { installed: this.store.settings.extensions?.installed || [] };
      this.store.updateSettings(settings);
    }
    if (backup.workspaces?.list) {
      this.store.saveWorkspaces(backup.workspaces);
    }
    this.send('settings-changed', this.store.settings);
    this.send('bookmarks-changed', this.store.listBookmarks());
    this.send('reload-state-requested', true);
    return true;
  }

  async chooseDownloadFolder() {
    const result = await dialog.showOpenDialog(this.win, {
      title: 'Choose download folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  }

    async installCrxDialog(crxPath) {
    let source = crxPath;
    if (!source) {
      const result = await dialog.showOpenDialog(this.win, {
        title: 'Load CRX extension',
        filters: [
          { name: 'CRX extension', extensions: ['crx'] },
          { name: 'ZIP archive', extensions: ['zip'] },
        ],
        properties: ['openFile'],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      source = result.filePaths[0];
    }
    const extension = await installCrxExtension(this.session, this.store, source);
    this.loadedExtensions = listInstalledExtensions(this.session, this.store);
    this.send('extensions-changed', this.loadedExtensions);
    return extension;
  }

    async installExtensionDialog(dir) {
    let sourceDir = dir;
    if (!sourceDir) {
      const result = await dialog.showOpenDialog(this.win, {
        title: 'Load unpacked Chromium extension',
        properties: ['openDirectory'],
        buttonLabel: 'Load extension',
      });
      if (result.canceled || !result.filePaths[0]) return null;
      sourceDir = result.filePaths[0];
    }
    const extension = await installUnpackedExtension(this.session, this.store, sourceDir);
    this.loadedExtensions = listInstalledExtensions(this.session, this.store);
    this.send('extensions-changed', this.loadedExtensions);
    return extension;
  }

  // ----- search suggestions ----------------------------------------------

  async suggest(query) {
    const settings = this.store.settings;
    if (!settings.privacy.searchSuggestions) return [];
    const engine = getSearchEngine(settings);
    if (!engine.suggestUrl) return [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const url = engine.suggestUrl.replace('{query}', encodeURIComponent(query));
      const response = await net.fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return [];
      const data = await response.json();
      if (Array.isArray(data) && Array.isArray(data[1])) {
        return data[1].map(String).slice(0, 8);
      }
      if (Array.isArray(data)) {
        if (Array.isArray(data[0]?.phrase)) return [];
        return data
          .map((item) => (typeof item === 'string' ? item : item?.phrase || item?.t))
          .filter(Boolean)
          .slice(0, 8);
      }
      if (Array.isArray(data?.s)) return data.s.map((item) => item.t).filter(Boolean).slice(0, 8);
      return [];
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  // ----- performance ------------------------------------------------------

  performanceSnapshot() {
    const metrics = app.getAppMetrics();
    const processes = metrics.map((metric) => ({
      pid: metric.pid,
      type: metric.type,
      name: metric.name || metric.serviceName || '',
      cpu: metric.cpu?.percentCPUUsage ?? 0,
      memoryMB: Math.round(((metric.memory?.workingSetSize || 0) / 1024) * 10) / 10,
    }));
    const totalMemoryMB = processes.reduce((sum, item) => sum + item.memoryMB, 0);
    return {
      processes,
      totalMemoryMB,
      tabs: this.tabs.length,
      suspendedTabs: this.tabs.filter((tab) => tab.suspended).length,
      activeViews: this.tabs.filter((tab) => tab.view).length,
      uptime: Math.round(process.uptime()),
      chromeVersion: process.versions.chrome,
      electronVersion: process.versions.electron,
    };
  }

  // ----- inbound IPC ------------------------------------------------------

  async handle(method, payload = {}) {
    switch (method) {
      case 'bootstrap':
        return {
          state: this.state(),
          settings: this.store.settings,
          bookmarks: this.store.listBookmarks(),
          extensionList: listInstalledExtensions(this.session, this.store),
          downloads: this.downloads.list(this.profileId),
          profiles: this.profiles.list(),
          performance: this.performanceSnapshot(),
          platform: process.platform,
          versions: {
            app: app.getVersion(),
            chrome: process.versions.chrome,
            electron: process.versions.electron,
            node: process.versions.node,
          },
          isPrivate: this.isPrivate,
          profileId: this.profileId,
          musicApps: this.publicMusicApps(),
        };
      case 'music-apps:get':
        return this.publicMusicApps();
      case 'music-apps:check':
        return this.checkMusicApps(true);
      case 'music-apps:refresh':
        return this.refreshMusicRunning();
      case 'music-apps:open': {
        const entry = findMusicApp(this.musicApps, String(payload.id || ''));
        if (!entry) throw new Error('That music app is not installed.');
        // Fix 2: the sidebar click opens the web player inside
        // Dusk. The desktop app is never brought to the front.
        if (!entry.webUrl) {
          return launchMusicApp(entry);
        }
        this.showMusicPlayer(entry.webUrl);
        this.panelCovered = true;
        this.attachActiveView();
        this.refreshMusicRunning().catch(() => {});
        return { status: 'panel', message: `${entry.name} web player open in Dusk.` };
      }
      case 'music-apps:open-desktop': {
        const entry = findMusicApp(this.musicApps, String(payload.id || ''));
        if (!entry) throw new Error('That music app is not installed.');
        const result = await launchMusicApp(entry);
        if (result.status === 'opened') {
          await sleep(450);
          try { this.win.focus(); } catch {}
        }
        this.refreshMusicRunning().catch(() => {});
        return result;
      }
      case 'music-apps:media-toggle':
        return sendMediaToggle();
      case 'music-apps:media-next':
        return sendMediaNext();
      case 'music-apps:web': {
        const entry = findMusicApp(this.musicApps, String(payload.id || ''));
        if (!entry?.webUrl) throw new Error('That app has no web player.');
        this.showMusicPlayer(entry.webUrl);
        this.panelCovered = true;
        this.attachActiveView();
        return { status: 'panel', message: `${entry.name} web player open in Dusk.` };
      }
      case 'music-panel:bounds': {
        if (payload.rect) {
          this.childBounds = {
            x: Math.round(Number(payload.rect.x ?? payload.rect.left) || 0),
            y: Math.round(Number(payload.rect.y ?? payload.rect.top) || 0),
            width: Math.max(0, Math.round(Number(payload.rect.width) || 0)),
            height: Math.max(0, Math.round(Number(payload.rect.height) || 0)),
          };
        } else {
          this.childBounds = null;
        }
        this.syncChildView();
        return true;
      }
      case 'music-panel:hide':
        this.destroyChildView();
        return true;
      case 'music-panel:minimize':
        this.childOpen = false;
        this.syncChildView();
        return true;
      case 'music-panel:restore':
        this.childOpen = true;
        this.syncChildView();
        return true;
      case 'music-panel:status':
        return { hasView: Boolean(this.childView), kind: this.childKind || null };
      case 'music-panel:reload':
        if (this.childView && this.childUrl) {
          try { this.childView.webContents.loadURL(this.childUrl).catch(() => {}); } catch {}
        }
        return true;
      case 'playlist-player:show': {
        const src = String(payload.src || '');
        if (!/^https?:\/\//i.test(src)) throw new Error('That video link is not valid.');
        this.showPlaylistVideo(src);
        this.panelCovered = true;
        this.attachActiveView();
        return true;
      }
      case 'playlist-player:bounds': {
        if (payload.rect) {
          this.childBounds = {
            x: Math.round(Number(payload.rect.x ?? payload.rect.left) || 0),
            y: Math.round(Number(payload.rect.y ?? payload.rect.top) || 0),
            width: Math.max(0, Math.round(Number(payload.rect.width) || 0)),
            height: Math.max(0, Math.round(Number(payload.rect.height) || 0)),
          };
        } else {
          this.childBounds = null;
        }
        this.syncChildView();
        return true;
      }
      case 'playlist-player:hide':
        this.hideChildView();
        return true;
      case 'state:get':
        return this.state();
      case 'content:bounds':
        this.contentBounds = {
          x: Math.max(0, Math.round(payload.x || 0)),
          y: Math.max(0, Math.round(payload.y || 0)),
          width: Math.max(0, Math.round(payload.width || 0)),
          height: Math.max(0, Math.round(payload.height || 0)),
        };
        this.attachActiveView();
        return true;
      case 'ui:theme':
        return this.applyThemeBackground(payload.background, payload.toolbar);
      case 'ui:overlay':
        this.panelCovered = Boolean(payload.active);
        this.attachActiveView();
        return true;
      case 'ui:tile-drag':
        this.tileDragActive = Boolean(payload.active);
        this.attachActiveView();
        return true;
      case 'tabs:set-tile-layout':
        return this.setTileLayout(payload.mode, payload.tabIds, payload.ratio);
      case 'tabs:set-tile-ratio':
        if (this.tileLayout) {
          if (payload.ratio !== undefined) this.tileLayout.ratio = Math.min(0.85, Math.max(0.15, Number(payload.ratio) || 0.5));
          if (payload.ratio2 !== undefined) this.tileLayout.ratio2 = Math.min(0.85, Math.max(0.15, Number(payload.ratio2) || 0.5));
          if (payload.centerW !== undefined) this.tileLayout.centerW = Math.min(0.85, Math.max(0.3, Number(payload.centerW) || 0.6));
          if (payload.centerH !== undefined) this.tileLayout.centerH = Math.min(0.85, Math.max(0.3, Number(payload.centerH) || 0.6));
          this.attachActiveView();
          this.queueState();
          this.scheduleWorkspaceSave();
        }
        return this.tileLayout;
      case 'tabs:clear-tile-layout':
        return this.clearTileLayout();
      case 'tabs:untile':
        return this.untileTab(payload.tabId);
      case 'window:minimize':
        this.win.minimize();
        return true;
      case 'window:maximize':
        this.win.isMaximized() ? this.win.unmaximize() : this.win.maximize();
        return this.windowState();
      case 'window:close':
        this.win.close();
        return true;
      case 'window:fullscreen':
        this.win.setFullScreen(Boolean(payload.value));
        return this.windowState();
      case 'window:new-private':
        this.onNewPrivate?.();
        return true;
      case 'settings:update':
        this.syncShortcutBookmarks(payload);
        this.store.updateSettings(payload);
        this.send('settings-changed', this.store.settings);
        return this.store.settings;
      case 'shortcuts:pick-picture':
        return this.pickShortcutPicture();
      case 'profiles:switch':
        return this.switchProfile(payload.id);
      case 'profiles:manage':
        if (this.onManageProfiles) return this.onManageProfiles();
        throw new Error('Profile manager is not available.');
      case 'profiles:set-name': {
        const updated = this.profiles.rename(payload.id, payload.name);
        setTimeout(() => this.send('state', this.state()), 0);
        return updated;
      }
      case 'profiles:pick-avatar': {
        const result = await dialog.showOpenDialog(this.win, {
          title: 'Choose a profile picture',
          properties: ['openFile'],
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'] }],
        });
        const source = result.canceled ? '' : result.filePaths[0];
        if (!source) return '';
        const id = String(payload.id || this.profileId);
        if (id === 'guest') throw new Error('Guest has no saved picture.');
        const avatar = this.copyPictureToProfile(source);
        const updated = this.profiles.setAvatar(id, avatar);
        setTimeout(() => this.send('state', this.state()), 0);
        return updated;
      }
      case 'profiles:set-account': {
        const updated = this.profiles.setAccount(payload.id, payload.account);
        return updated;
      }
      case 'profiles:sign-out': {
        const updated = this.profiles.setAccount(payload.id, '');
        this.profiles.setAccountVerified(payload.id, false);
        setTimeout(() => this.send('state', this.state()), 0);
        return updated;
      }
      case 'accounts:smtp:get': {
        const mail = accounts.readMailSettings(app.getPath('userData'), safeStorage);
        return { senderEmail: mail.senderEmail, hasPassword: Boolean(mail.appPassword || accounts.mailServerUrl(app.getPath('userData'))) };
      }
      case 'accounts:smtp:set': {
        const mail = accounts.readMailSettings(app.getPath('userData'), safeStorage);
        return { senderEmail: accounts.DEFAULT_SENDER_EMAIL, hasPassword: Boolean(mail.appPassword || accounts.mailServerUrl(app.getPath('userData'))) };
      }
      case 'accounts:google:start': {
        const email = String(payload.email || '').trim();
        if (!email) throw new Error('Enter an email first.');
        const secret = accounts.generateTotpSecret();
        const qrDataUrl = await accounts.buildTotpQrDataUrl(email, secret);
        if (!this._totpPending) this._totpPending = new Map();
        this._totpPending.set(email.toLowerCase(), secret);
        return { secret, qrDataUrl, manualKey: secret };
      }
      case 'accounts:google:verify': {
        const email = String(payload.email || '').trim();
        const code = String(payload.code || '').trim();
        const secret = this._totpPending?.get(email.toLowerCase());
        if (!secret) throw new Error('Start verification first.');
        if (!accounts.verifyTotp(secret, code)) throw new Error('That code did not match. Try again.');
        this._totpPending.delete(email.toLowerCase());
        const profileId = String(payload.id || this.profileId);
        this.profiles.setAccount(profileId, email);
        this.profiles.setAccountVerified(profileId, true, 'google');
        setTimeout(() => this.send('state', this.state()), 0);
        return { ok: true };
      }
      case 'accounts:email:start': {
        const email = String(payload.email || '').trim();
        if (!email) throw new Error('Enter an email first.');
        const serverUrl = accounts.mailServerUrl(app.getPath('userData'));
        if (serverUrl) {
          await accounts.requestEmailCode(serverUrl, email);
          return { sent: true };
        }
        const smtp = accounts.readMailSettings(app.getPath('userData'), safeStorage);
        if (!smtp.appPassword) {
          throw new Error('The Dusk sender mailbox is not set up yet. Verification codes cannot be sent right now.');
        }
        const code = accounts.generateEmailCode();
        await accounts.sendEmailCodeMail({ to: email, code, smtp });
        accounts.storeEmailCode(email, code);
        return { sent: true };
      }
      case 'accounts:email:verify': {
        const email = String(payload.email || '').trim();
        const code = String(payload.code || '').trim();
        const serverUrl = accounts.mailServerUrl(app.getPath('userData'));
        if (serverUrl) {
          await accounts.checkEmailCode(serverUrl, email, code);
        } else if (!accounts.verifyEmailCode(email, code)) {
          throw new Error('That code did not match or has expired.');
        }
        const profileId = String(payload.id || this.profileId);
        this.profiles.setAccount(profileId, email);
        this.profiles.setAccountVerified(profileId, true, 'email');
        setTimeout(() => this.send('state', this.state()), 0);
        return { ok: true };
      }
      case 'settings:reset':
        this.store.updateSettings(structuredClone((await import('../shared/defaults.mjs')).defaultSettings()));
        this.send('settings-changed', this.store.settings);
        return this.store.settings;
      case 'tabs:new':
        return this.serializeTab(this.createTab(payload.url || INTERNAL_NEWTAB, payload));
      case 'tabs:open-settings':
        return this.serializeTab(this.openSettingsTab(payload.section || 'general', { resetHistory: Boolean(payload.resetHistory) }));
      case 'tabs:open-manager':
        return this.serializeTab(this.openManagerTab(payload.url || INTERNAL_HISTORY, { resetHistory: Boolean(payload.resetHistory) }));
      case 'tabs:open-privacy':
        // Privacy dashboard lives at dusk://privacy in its own tab,
        // like Chrome settings pages. One privacy tab is reused.
        return this.serializeTab(this.openManagerTab(payload.url || INTERNAL_PRIVACY, { resetHistory: Boolean(payload.resetHistory) }));
      case 'site-icon:logo':
        return this.siteIcons ? await this.siteIcons.get(String(payload.url || '')) : null;
      case 'tabs:close':
        return this.closeTab(payload.tabId);
      case 'tabs:activate':
        return this.activateTab(payload.tabId);
      case 'tabs:move':
        return this.moveTab(payload.tabId, Number(payload.index));
      case 'tabs:detach':
        return this.detachTab(payload.tabId);
      case 'tabs:drag-begin':
        return this.onTabDragBegin ? this.onTabDragBegin(payload?.tabId) : false;
      case 'tabs:drag-hover':
        return this.onTabDragHover ? this.onTabDragHover(payload || {}) : false;
      case 'tabs:drag-end':
        return this.onTabDragEnd ? this.onTabDragEnd() : false;
      case 'tabs:transfer':
        return this.onTransferTab ? this.onTransferTab(payload || {}) : false;
      case 'tabs:duplicate':
        return this.duplicateTab(payload.tabId);
      case 'tabs:pin':
        return this.togglePin(payload.tabId);
      case 'tabs:mute':
        return this.toggleMute(payload.tabId);
      case 'tabs:reopen':
        return this.reopenClosed();
      case 'tabs:capture': {
        const image = await this.captureTabImage(payload.tabId);
        if (image && this.overlayState.kind === 'preview' && this.overlayState.tabId === payload.tabId) {
          this.sendOverlayCapture(payload.tabId, image);
        }
        return image;
      }
      case 'overlay:sync': {
        this.syncOverlayBounds();
        return true;
      }
      case 'overlay:show': {
        return this.showOverlay(payload.state || payload);
      }
      case 'overlay:hide': {
        return this.hideOverlay();
      }
      case 'overlay:focusable': {
        const want = Boolean(payload.focusable);
        if (this.overlayWin && !this.overlayWin.isDestroyed()) {
          if (want) {
            this.overlayWin.setFocusable(true);
            // Make the keyboard route real at once, not on the next
            // show. This is what makes typing in the Name field work.
            try { this.overlayWin.webContents.focus(); } catch {}
            try { this.overlayWin.focus(); } catch {}
          } else this.overlayWin.setFocusable(false);
        }
        return true;
      }
            case 'overlay:hover': {
        // Modal mode: the whole overlay window holds the mouse, so the
        // bookmark box stays open while the pointer moves off the star
        // into the box or anywhere else. Close comes from the backdrop
        // click, Escape, or a button (overlay.js sends dismiss then).
        if (this.overlayModalMode) return true;
        return this.setOverlayHover(Boolean(payload.hovered));
      }
      case 'overlay:modal-mode': {
        this.overlayModalMode = Boolean(payload.active);
        if (this.overlayWin && !this.overlayWin.isDestroyed()) {
          // When modal mode turns on, the window must ALSO be
          // focusable, before any key can land. Turning focusable on
          // here (not only at show time) covers the case where the
          // box was first shown with pass-through mouse events.
          if (this.overlayModalMode) {
            try { this.overlayWin.setFocusable(true); } catch {}
          }
          try { this.overlayWin.setIgnoreMouseEvents(!this.overlayModalMode, { forward: !this.overlayModalMode }); } catch {}
          if (this.overlayModalMode) {
            try { this.overlayWin.webContents.focus(); } catch {}
            try { this.overlayWin.focus(); } catch {}
          }
        }
        return true;
      }
      case 'overlay:handlers': {
        return this.setOverlayHandlers(payload.handlers || {});
      }
      case 'overlay:action': {
        return this.handleOverlayAction(payload.kind, payload.action, payload);
      }
      case 'overlay:field-change': {
        if (payload.kind === 'modal') {
          this.overlayFieldValues = this.overlayFieldValues || {};
          this.overlayFieldValues[payload.field] = payload.value;
        }
        this.dispatchOverlayEvent('onOverlayFieldChange', payload.kind, payload.field, payload.value);
        this.dispatchOverlayEvent('onTextInput', payload.kind, payload.value);
        return true;
      }
      case 'overlay:address-key': {
        return this.dispatchOverlayEvent('onOverlayAddressKey', payload.kind, payload.key);
      }
      case 'overlay:request-hide': {
        // The box is closing. Re-arm click-through in main at once,
        // before the renderer handles the dismiss. This is the main
        // guard against a dead app after click-outside, Escape, or a
        // Save/Cancel button.
        this.overlayOwedToClose = Date.now();
        this.resetOverlayIfIdle('request-hide');
        this.hideOverlay();
        this.overlayOwedToClose = 0;
        return this.dispatchOverlayEvent('onOverlayDismiss');
      }
      case 'overlay:panel-closed': {
        return this.dispatchOverlayEvent('onPanelClosed');
      }
      case 'overlay:focus-main': {
        try { this.win.focus(); } catch {}
        return true;
      }
      case 'nav:go':
        if (payload.tabId) {
          const tab = this.tabs.find((entry) => entry.id === payload.tabId);
          if (tab) this.navigateTab(tab, payload.input);
        } else {
          const tab = this.activeTab();
          if (tab) this.navigateTab(tab, payload.input);
        }
        return true;
      case 'nav:back':
        this.goBack();
        return true;
      case 'nav:forward':
        this.goForward();
        return true;
      case 'nav:reload':
        this.reload();
        return true;
      case 'nav:stop':
        this.stop();
        return true;
      case 'nav:home':
        this.home();
        return true;
      case 'nav:devtools':
        this.openDevTools();
        return true;
      case 'reader:toggle':
        return this.toggleReader();
      case 'find:open':
        this.send('shortcut', { action: 'open-find' });
        return true;
      case 'bookmarks:list':
        return this.store.listBookmarks();
      case 'bookmarks:add': {
        const bookmark = this.store.addBookmark(payload);
        this.syncBookmarkToShortcut(bookmark);
        this.send('bookmarks-changed', this.store.listBookmarks());
        return bookmark;
      }
      case 'bookmarks:update': {
        const bookmark = this.store.updateBookmark(payload.id, payload);
        if (bookmark) this.syncBookmarkToShortcut(bookmark);
        this.send('bookmarks-changed', this.store.listBookmarks());
        return bookmark;
      }
            case 'bookmarks:remove': {
        const removedBookmark = this.store.bookmarks.find((entry) => entry.id === payload.id);
        this.store.removeBookmark(payload.id);
        if (removedBookmark) this.syncBookmarkRemoved(removedBookmark);
        this.send('bookmarks-changed', this.store.listBookmarks());
        return true;
      }
      case 'bookmarks:export':
        return this.exportBookmarks();
      case 'bookmarks:import':
        return this.importBookmarks();
      case 'history:list':
        return this.store.history;
      case 'history:remove':
        this.store.removeHistory(payload.ids || []);
        return this.store.history;
      case 'history:clear':
        this.store.clearHistory(0);
        return this.store.history;
      case 'downloads:list':
        return this.downloads.list(this.profileId);
      case 'downloads:pause':
        this.downloads.pause(this.profileId, payload.id);
        return true;
      case 'downloads:resume':
        this.downloads.resume(this.profileId, payload.id);
        return true;
      case 'downloads:cancel':
        this.downloads.cancel(this.profileId, payload.id);
        return true;
      case 'downloads:open':
        return this.downloads.open(this.profileId, payload.id);
      case 'downloads:show':
        this.downloads.reveal(this.profileId, payload.id);
        return true;
      case 'downloads:scan':
        return await this.downloads.scan(this.profileId, payload.id);
      case 'downloads:retry':
        this.downloads.retry(this.profileId, payload.id);
        return true;
      case 'downloads:remove':
        this.downloads.remove(this.profileId, payload.id);
        return true;
      case 'downloads:clear':
        this.downloads.clear(this.profileId);
        return true;
      case 'downloads:choose-folder':
        return this.chooseDownloadFolder();
      case 'suggest':
        return this.suggest(String(payload.query || ''));
      case 'workspaces:switch':
        this.switchWorkspace(payload.id);
        return this.state();
      case 'workspaces:create':
        return this.createWorkspace(payload.name, payload.color);
      case 'workspaces:rename':
        this.renameWorkspace(payload.id, payload.name, payload.color);
        return this.state();
      case 'workspaces:delete':
        this.deleteWorkspace(payload.id);
        return this.state();
      case 'groups:create':
        return this.createGroup(payload.name, payload.color);
      case 'groups:update':
        this.updateGroup(payload.id, payload);
        return this.state();
      case 'groups:assign':
        this.assignGroup(payload.tabId, payload.groupId);
        return true;
      case 'privacy:snapshot':
        return this.privacySnapshot();
      case 'privacy:clear':
        return this.clearData(payload);
      case 'privacy:clear-site':
        return this.clearSiteData(payload.origin);
      case 'privacy:permissions':
        return permissionRows(this.store);
      case 'import:browsers':
        return listBrowsers();
      case 'import:run': {
        const ids = Array.isArray(payload?.browsers) ? payload.browsers : [];
        const want = {
          bookmarks: payload?.bookmarks !== false,
          history: payload?.history !== false,
          passwords: payload?.passwords !== false,
        };
        const results = [];
        for (const id of ids) {
          try {
            const data = readBrowser(String(id), want);
            const merged = mergeImport(this.store, this.passwords, data);
            merged.line = resultLine(merged);
            results.push(merged);
          } catch (error) {
            results.push({
              browser: String(id), name: String(id), bookmarks: 0, history: 0, passwords: 0,
              skippedPasswords: 0, firefoxPasswordNote: false,
              lines: [], errors: ['Dusk could not read that browser. Please try again.'],
              line: 'Dusk could not read that browser. Please try again.',
            });
          }
        }
        this.send('bookmarks-changed', this.store.listBookmarks());
        this.send('history-changed', this.store.history);
        try { this.send('passwords-changed', this.passwords.list()); } catch {}
        this.send('state', this.state());
        return results;
      }
      case 'passwords:list':
        return { available: this.passwords.available(), entries: this.passwords.list() };
      case 'passwords:add':
        return this.passwords.add(payload);
      case 'passwords:update':
        return this.passwords.update(payload.id, payload);
      case 'passwords:remove':
        this.passwords.remove(payload.id);
        return true;
      case 'passwords:clear':
        this.passwords.clear();
        return true;
      case 'passwords:reveal': {
        const entry = this.passwords.list().find((item) => item.id === payload.id);
        if (!entry) return null;
        const result = await dialog.showMessageBox(this.win, {
          type: 'warning',
          buttons: ['Cancel', 'Reveal password'],
          defaultId: 0,
          cancelId: 0,
          title: 'Reveal saved password?',
          message: `Show the password for ${entry.username}?`,
          detail: 'Anyone who can see your screen will be able to read it.',
        });
        if (result.response !== 1) return null;
        return this.passwords.reveal(payload.id);
      }
      case 'passwords:autofill':
        return this.autofill(this.activeTab());
      case 'extensions:list':
        return listInstalledExtensions(this.session, this.store);
            case 'extensions:install':
        return this.installExtensionDialog(payload.dir || null);
      case 'extensions:install-crx':
        return await this.installCrxDialog(payload.path || null);
      case 'extensions:remove':
        await removeExtension(this.session, this.store, payload.id);
        this.loadedExtensions = listInstalledExtensions(this.session, this.store);
        this.send('extensions-changed', this.loadedExtensions);
        return true;
      case 'extensions:enable':
        this.loadedExtensions = await setExtensionEnabled(
          this.session,
          this.store,
          payload.id,
          Boolean(payload.enabled),
        );
        this.send('extensions-changed', this.loadedExtensions);
        return this.loadedExtensions;
      case 'extensions:pin': {
        setExtensionPinned(this.store, payload.id, Boolean(payload.pinned));
        const list = listInstalledExtensions(this.session, this.store);
        this.loadedExtensions = list;
        this.send('extensions-changed', list);
        this.send('settings-changed', this.store.settings);
        return list;
      }
      case 'extensions:open':
        return this.openExtensionPage(payload.id);
      case 'themes:export':
        return this.exportThemes();
      case 'themes:import':
        return this.importThemes();
      case 'backup:export':
        return this.exportBackup();
      case 'backup:import':
        return this.importBackup();
      case 'profiles:list':
        return this.profiles.list();
      case 'profiles:create':
        return this.profiles.create(payload.name);
      case 'profiles:rename':
        return this.profiles.rename(payload.id, payload.name);
      case 'profiles:delete':
        await this.profiles.remove(payload.id);
        return this.profiles.list();
      case 'profiles:open':
        return this.onOpenProfile?.(payload.id);
      case 'performance:snapshot':
        return this.performanceSnapshot();
      case 'clipboard:write':
        clipboard.writeText(String(payload.text || ''));
        return true;
      case 'app:quit':
        app.quit();
        return true;
      default:
        throw new Error(`Unknown action: ${method}`);
    }
  }
}
