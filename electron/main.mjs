import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, session, screen, components, safeStorage } from 'electron';
import { ProfileService } from './lib/profiles.mjs';
import { DownloadManager } from './lib/downloads.mjs';
import { BrowserController } from './lib/browser-controller.mjs';
import * as accounts from './lib/accounts.mjs';

app.setName('Dusk Browser');
app.setAppUserModelId('com.dusk.browser');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

// Windows shows this .ico in the taskbar, Alt-Tab and title bar. The
// packaged exe carries its own icon; in dev the window icon must be set
// explicitly, or Windows shows the Electron icon.
export function resolveIconIco() {
  const rel = app.isPackaged
    ? path.join(process.resourcesPath, 'build', 'icon.ico')
    : path.join(app.getAppPath(), 'build', 'icon.ico');
  if (fs.existsSync(rel)) return rel;
  return path.join(app.getAppPath(), 'build', 'icon.ico');
}

// One data folder in dev and in the installed app: %APPDATA%\Dusk Browser.
// app.getPath('userData') follows the exe name, which is "Electron" in dev,
// so pin it. Old installs that used the Electron folder keep working:
// if the Dusk folder has no profile yet but the old one does, use the old one.
function resolveUserDataPath() {
  const dusk = path.join(app.getPath('appData'), 'Dusk Browser');
  const legacy = path.join(app.getPath('appData'), 'Electron');
  const has = (dir) => {
    try { return fs.existsSync(path.join(dir, 'profiles', 'default', 'settings.json')); } catch { return false; }
  };
  if (!has(dusk) && has(legacy)) return legacy;
  return dusk;
}
const userDataPath = resolveUserDataPath();

// Hardware acceleration is a startup setting. Read the default profile before
// Chromium starts so the choice can be applied honestly.
if (!process.env.DUSK_SMOKE) {
  try {
    const settings = JSON.parse(
      fs.readFileSync(path.join(userDataPath, 'profiles', 'default', 'settings.json'), 'utf8'),
    );
    if (settings?.performance?.hardwareAcceleration === false) app.disableHardwareAcceleration();
  } catch {
    // First launch: hardware acceleration stays on.
  }
}


let profileService;
let downloadManager;
let tray;
const controllers = new Map();
let activeTabDrag = null;
let pickerWindow = null;
const pickerTotpPending = new Map();
const pickerVerified = new Map();
const STARTED_AT = Date.now();

function pickerMailSettings() {
  return accounts.readMailSettings(userDataPath, safeStorage);
}

function pickerMailServerUrl() {
  return accounts.mailServerUrl(userDataPath);
}

function pickerSend(message) {
  if (pickerWindow && !pickerWindow.isDestroyed()) {
    pickerWindow.webContents.send('dusk:picker-event', message);
  }
}

function openPickerWindow() {
  if (pickerWindow && !pickerWindow.isDestroyed()) {
    pickerWindow.show();
    pickerWindow.focus();
    pickerSend({ type: 'picker-state', payload: profileService.pickerState() });
    return pickerWindow;
  }
  pickerWindow = new BrowserWindow({
    width: 980,
    height: 640,
    minWidth: 720,
    minHeight: 520,
    show: false,
    frame: false,
    roundedCorners: true,
    backgroundColor: '#171717',
    icon: resolveIconIco(),
    title: 'Pick your space',
    webPreferences: {
      preload: path.join(app.getAppPath(), 'electron', 'profile-picker-preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  pickerWindow.setMenu(null);
  pickerWindow.webContents.on('did-finish-load', () => {
    pickerSend({ type: 'picker-state', payload: profileService.pickerState() });
    // Dusk mark: the real icon-64 bytes from the packaged build folder
    // (copies live under build/ in both dev and installed app). Sent as
    // a data URL so the picker never depends on a relative file path.
    try {
      const iconPath = app.isPackaged
        ? path.join(process.resourcesPath, 'build', 'icon-64.png')
        : path.join(app.getAppPath(), 'build', 'icon-64.png');
      const bytes = fs.readFileSync(iconPath);
      pickerSend({ type: 'picker-icon', payload: 'data:image/png;base64,' + bytes.toString('base64') });
    } catch {}
    pickerWindow?.show();
    pickerWindow?.focus();
  });
  pickerWindow.loadFile(path.join(app.getAppPath(), 'electron', 'profile-picker.html'));
  pickerWindow.on('closed', () => { pickerWindow = null; });
  return pickerWindow;
}

function closePickerWindow() {
  if (pickerWindow && !pickerWindow.isDestroyed()) {
    try { pickerWindow.close(); } catch {}
  }
  pickerWindow = null;
}

async function handlePicker(method, payload = {}) {
  switch (method) {
    case 'picker:state':
      return profileService.pickerState();
    case 'picker:create': {
      const account = typeof payload.account === 'string' ? payload.account.trim() : '';
      let verifiedType = '';
      if (account) {
        const proof = pickerVerified.get(account.toLowerCase());
        if (!proof || proof.expires < Date.now()) {
          if (proof) pickerVerified.delete(account.toLowerCase());
          throw new Error('Verify the email first.');
        }
        verifiedType = proof.type;
        pickerVerified.delete(account.toLowerCase());
      }
      const created = profileService.create(payload.name, {
        avatar: typeof payload.avatar === 'string' ? payload.avatar : '',
        account,
      });
      if (account) profileService.setAccountVerified(created.id, true, verifiedType);
      pickerSend({ type: 'picker-state', payload: profileService.pickerState() });
      return created;
    }
    case 'picker:accounts:google:start': {
      const email = String(payload.email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email first.');
      if (!accounts.isGoogleEmail(email)) throw new Error('Google Authenticator is only for Gmail accounts.');
      const secret = accounts.generateTotpSecret();
      const qrDataUrl = await accounts.buildTotpQrDataUrl(email, secret);
      pickerTotpPending.set(email.toLowerCase(), secret);
      return { secret, qrDataUrl, manualKey: secret };
    }
    case 'picker:accounts:google:verify': {
      const email = String(payload.email || '').trim();
      const code = String(payload.code || '').trim();
      const secret = pickerTotpPending.get(email.toLowerCase());
      if (!secret) throw new Error('Start verification first.');
      if (!accounts.verifyTotp(secret, code)) throw new Error('That code did not match. Try again.');
      pickerTotpPending.delete(email.toLowerCase());
      pickerVerified.set(email.toLowerCase(), { type: 'google', expires: Date.now() + 10 * 60 * 1000 });
      return { ok: true };
    }
    case 'picker:accounts:email:start': {
      const email = String(payload.email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email first.');
      const serverUrl = accounts.mailServerUrl(userDataPath);
      if (serverUrl) {
        await accounts.requestEmailCode(serverUrl, email);
        return { sent: true };
      }
      const smtp = pickerMailSettings();
      if (!smtp.appPassword) {
        throw new Error('The Dusk sender mailbox is not set up yet. Verification codes cannot be sent right now.');
      }
      const code = accounts.generateEmailCode();
      await accounts.sendEmailCodeMail({ to: email, code, smtp });
      accounts.storeEmailCode(email, code);
      return { sent: true };
    }
    case 'picker:accounts:email:verify': {
      const email = String(payload.email || '').trim();
      const code = String(payload.code || '').trim();
      const serverUrl = accounts.mailServerUrl(userDataPath);
      if (serverUrl) {
        await accounts.checkEmailCode(serverUrl, email, code);
      } else if (!accounts.verifyEmailCode(email, code)) {
        throw new Error('That code did not match or has expired.');
      }
      pickerVerified.set(email.toLowerCase(), { type: 'email', expires: Date.now() + 10 * 60 * 1000 });
      return { ok: true };
    }
    case 'picker:rename': {
      const renamed = profileService.rename(payload.id, payload.name);
      pickerSend({ type: 'picker-state', payload: profileService.pickerState() });
      return renamed;
    }
    case 'picker:set-avatar': {
      const updated = profileService.setAvatar(payload.id, payload.avatar);
      pickerSend({ type: 'picker-state', payload: profileService.pickerState() });
      return updated;
    }
    case 'picker:set-show-on-startup': {
      const value = profileService.setShowOnStartup(Boolean(payload.value));
      pickerSend({ type: 'picker-state', payload: profileService.pickerState() });
      return value;
    }
    case 'picker:delete': {
      // Ask first: the picker modal already confirmed.
      await profileService.remove(payload.id);
      pickerSend({ type: 'picker-state', payload: profileService.pickerState() });
      return profileService.list();
    }
    case 'picker:open-profile': {
      const id = String(payload.id || 'default');
      if (!profileService.get(id) || !profileService.list().some((p) => p.id === id)) {
        throw new Error('That profile is gone. Pick another space.');
      }
      closePickerWindow();
      createWindow({ profileId: id, initialUrl: firstUrlFromArgv(process.argv) });
      return true;
    }
    case 'picker:open-guest': {
      closePickerWindow();
      createWindow({ profileId: 'guest', isPrivate: true });
      return true;
    }
    default:
      throw new Error(`Unknown picker action: ${method}`);
  }
}

function findController(sender) {
  for (const controller of controllers.values()) {
    if (controller.owns(sender)) return controller;
  }
  return null;
}

function findControllerByWindowId(id) {
  for (const controller of controllers.values()) {
    if (!controller.closed && controller.win.id === id) return controller;
  }
  return null;
}

function startTabDrag(source, tabId) {
  if (activeTabDrag) endTabDrag(activeTabDrag.sourceId ? findControllerByWindowId(activeTabDrag.sourceId) : null);
  const session = { sourceId: source.win.id, tabId, targetId: null, dropIndex: null, dropOnPage: true, timer: null, active: true };
  activeTabDrag = session;
  session.timer = setInterval(() => {
    if (!session.active) return;
    let point;
    try { point = screen.getCursorScreenPoint(); } catch { return; }
    let target = null;
    for (const c of controllers.values()) {
      if (c.closed || c.win.id === session.sourceId) continue;
      const b = c.win.getBounds();
      if (point.x >= b.x && point.x <= b.x + b.width && point.y >= b.y && point.y <= b.y + b.height) { target = c; break; }
    }
    if (target) {
      if (session.targetId && session.targetId !== target.win.id) {
        const prev = findControllerByWindowId(session.targetId);
        prev?.send('tab-drag-leave', {});
      }
      session.targetId = target.win.id;
      try { target.win.moveTop(); } catch {}
      target.send('tab-drag-over', { screenX: point.x, screenY: point.y, sourceWindowId: session.sourceId });
    } else {
      if (session.targetId) {
        const prev = findControllerByWindowId(session.targetId);
        prev?.send('tab-drag-leave', {});
      }
      session.targetId = null;
      session.dropIndex = null;
      session.dropOnPage = true;
    }
  }, 60);
}

function endTabDrag(source) {
  const session = activeTabDrag;
  if (!session) return;
  if (source && session.sourceId !== source.win.id) return;
  if (session.timer) clearInterval(session.timer);
  if (session.targetId) {
    const target = findControllerByWindowId(session.targetId);
    target?.send('tab-drag-leave', {});
  }
  activeTabDrag = null;
}

function createWindow({ profileId = 'default', isPrivate = false, initialUrl = null, windowSize = null, initialTab = null } = {}) {
  const id = `${profileId}:${isPrivate ? 'private' : 'normal'}:${Date.now()}:${Math.random()}`;
  // Remember the last profile opened, so "Show on startup" off goes
  // straight to it. Guest opens are never remembered.
  if (!isPrivate && profileId && profileId !== 'guest') profileService?.markOpened(profileId);
  const controller = new BrowserController({
    userDataPath,
    profileId,
    isPrivate,
    downloads: downloadManager,
    profiles: profileService,
    windowSize,
    initialTab,
    onNewPrivate: () => createWindow({ profileId, isPrivate: true }),
    onStateChange: (_win, alive) => {
      if (!alive) {
        controllers.delete(id);
        if (controllers.size === 0 && tray) {
          // Windows close behavior is handled by window-all-closed below.
        }
      }
    },
  });
  controller.onOpenProfile = (nextProfileId) => createWindow({ profileId: nextProfileId });
  controller.onSwitchProfile = (nextProfileId) => {
    createWindow({ profileId: nextProfileId });
    setTimeout(() => { try { controller.win.close(); } catch {} }, 120);
    return true;
  };
  controller.onManageProfiles = () => { openPickerWindow(); return true; };
  controller.onDetachTab = (payload) => {
    try {
      createWindow({
        profileId: payload.profileId || profileId,
        isPrivate: Boolean(payload.isPrivate),
        windowSize: payload.size || null,
        initialTab: payload.url ? { url: payload.url, pinned: Boolean(payload.pinned) } : null,
      });
      return true;
    } catch {
      return false;
    }
  };
  controller.onTabDragBegin = (tabId) => { startTabDrag(controller, tabId); return true; };
  controller.onTabDragEnd = () => { endTabDrag(controller); return true; };
  controller.onTabDragHover = (payload) => {
    if (activeTabDrag && activeTabDrag.targetId === controller.win.id) {
      activeTabDrag.dropIndex = payload?.dropIndex ?? activeTabDrag.dropIndex;
      activeTabDrag.dropOnPage = Boolean(payload?.dropOnPage);
    }
    return true;
  };
  controller.onTransferTab = (payload) => {
    const targetId = payload?.targetWindowId || activeTabDrag?.targetId;
    const target = findControllerByWindowId(targetId);
    if (!target || target.closed) return false;
    const opts = {
      dropIndex: payload?.dropIndex ?? activeTabDrag?.dropIndex,
      dropOnPage: payload?.dropOnPage ?? activeTabDrag?.dropOnPage ?? true,
    };
    return controller.transferTab(payload?.tabId, target, opts);
  };
  controllers.set(id, controller);
  if (initialUrl) {
    setTimeout(() => {
      try {
        controller.createTab(initialUrl, { activate: true });
      } catch {
        // The shell may still be loading.
      }
    }, 500);
  }
  return controller;
}

function firstUrlFromArgv(argv) {
  return argv.find((arg) => /^https?:\/\//i.test(arg)) || null;
}

function buildTray() {
  const iconPath = resolveIconIco();
  if (!fs.existsSync(iconPath)) return;
  const image = nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 });
  tray = new Tray(image);
  tray.setToolTip('Dusk Browser');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Open Dusk',
        click: () => {
          const first = [...controllers.values()].find((controller) => !controller.closed);
          if (first) {
            first.win.show();
            first.win.focus();
          } else {
            createWindow({});
          }
        },
      },
      {
        label: 'New private window',
        click: () => createWindow({ profileId: 'default', isPrivate: true }),
      },
      { type: 'separator' },
      {
        label: 'Quit Dusk',
        click: () => app.quit(),
      },
    ]),
  );
  tray.on('double-click', () => {
    const first = [...controllers.values()].find((controller) => !controller.closed);
    first?.win.show();
  });
}

function findOverlayController(sender) {
  for (const controller of controllers.values()) {
    if (controller.overlayWin && !controller.overlayWin.isDestroyed() && controller.overlayWin.webContents === sender) {
      return controller;
    }
  }
  return null;
}

function registerIpc() {
  ipcMain.handle('dusk:invoke', async (event, method, payload) => {
    const controller = findController(event.sender);
    if (!controller) throw new Error('This window cannot control the browser.');
    return controller.handle(String(method), payload ?? {});
  });
  ipcMain.handle('dusk:picker-invoke', async (_event, method, payload) => handlePicker(String(method), payload ?? {}));
  ipcMain.handle('dusk:overlay-invoke', async (event, method, payload) => {
    const controller = findOverlayController(event.sender);
    if (!controller) throw new Error('Unknown overlay window.');
    return controller.handle(String(method), payload ?? {});
  });
}

async function runSmokeTest() {
  const started = Date.now();
  const window = new BrowserWindow({
    show: false,
    icon: resolveIconIco(),
    width: 900,
    height: 600,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await window.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(
        '<!doctype html><title>Dusk Smoke</title><style>#mark{color:rgb(185,163,255);border-radius:8px}</style><h1 id="mark">Dusk Chromium</h1>',
      ),
  );
  const result = await window.webContents.executeJavaScript(`(() => ({
    title: document.title,
    text: document.querySelector('#mark')?.textContent,
    color: getComputedStyle(document.querySelector('#mark')).color,
    radius: getComputedStyle(document.querySelector('#mark')).borderRadius,
    chrome: navigator.userAgent.includes('Chrome')
  }))()`);
  const metrics = app.getAppMetrics();
  console.log(
    'SMOKE_RESULT ' +
      JSON.stringify({
        ok:
          result.title === 'Dusk Smoke' &&
          result.text === 'Dusk Chromium' &&
          result.color === 'rgb(185, 163, 255)' &&
          result.chrome,
        result,
        chromium: process.versions.chrome,
        electron: process.versions.electron,
        memoryMB: metrics.reduce(
          (sum, item) => sum + Math.round((item.memory?.workingSetSize || 0) / 1024),
          0,
        ),
        elapsedMs: Date.now() - started,
      }),
  );
  window.destroy();
  app.exit(0);
}

app.on('second-instance', (_event, argv) => {
  const first = [...controllers.values()].find((controller) => !controller.closed);
  if (first) {
    if (first.win.isMinimized()) first.win.restore();
    first.win.show();
    first.win.focus();
    const url = firstUrlFromArgv(argv);
    if (url) first.createTab(url, { activate: true });
  }
});

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

app.whenReady().then(async () => {
  if (process.env.DUSK_SMOKE !== '1') {
    try { await components.whenReady(); } catch (e) { console.error('[dusk] components.whenReady failed', e); }
  }
  if (process.env.DUSK_SMOKE === '1') {
    runSmokeTest().catch((error) => {
      console.error('SMOKE_RESULT ' + JSON.stringify({ ok: false, error: error.message }));
      app.exit(1);
    });
    return;
  }

  profileService = new ProfileService(userDataPath);
  downloadManager = new DownloadManager();
  registerIpc();
  // Fast start (item 7) and the startup picker (item 9): time to the
  // first visible window is measured from process start. The picker is
  // a tiny local page and shows almost at once; the full browser loads
  // behind it only after a profile is picked. When "Show on startup"
  // is off, the last profile opens straight away.
  const launchUrl = firstUrlFromArgv(process.argv);
  const wantPicker = process.env.DUSK_FORCE_PICKER === '1'
    || (!launchUrl && process.env.DUSK_NO_PICKER !== '1' && profileService.showOnStartup);
  if (wantPicker) {
    openPickerWindow();
  } else {
    createWindow({
      profileId: launchUrl || process.env.DUSK_NO_PICKER === '1' ? 'default' : profileService.startupProfileId(),
      initialUrl: launchUrl,
    });
  }
  console.log(`[dusk-start] first-window-requested at ${Date.now() - STARTED_AT}ms (picker=${wantPicker})`);
  buildTray();

  app.on('activate', () => {
    if (![...controllers.values()].some((controller) => !controller.closed)) createWindow({});
  });
});

app.on('window-all-closed', () => {
  // The picker is a window too. With no browser window open after the
  // picker closes (chooser picked nothing), quit so the user is not
  // left with just a tray icon and no way to know Dusk is running.
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  tray?.destroy();
});
