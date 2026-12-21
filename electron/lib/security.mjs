import { dialog } from 'electron';
import { isTrackerHost, isThirdParty } from './tracking-list.mjs';

const PERMISSION_LABELS = {
  media: 'use your camera or microphone',
  geolocation: 'know your location',
  notifications: 'show notifications',
  'clipboard-read': 'read your clipboard',
  'clipboard-sanitized-write': 'write to your clipboard',
  midi: 'use MIDI devices',
  midiSysex: 'use MIDI devices',
  pointerLock: 'lock your pointer',
  fullscreen: 'enter full screen',
  'display-capture': 'capture your screen',
  'speaker-selection': 'choose an audio output',
  'idle-detection': 'know when you are active',
  'storage-access': 'use cookies in a third-party context',
  'top-level-storage-access': 'use cookies in a third-party context',
  openExternal: 'open an external application',
};

function permissionKey(origin, permission, details = {}) {
  const media = Array.isArray(details.mediaTypes) ? details.mediaTypes.join('+') : '';
  return `${origin}|${permission}|${media}`;
}

function permissionLabel(permission, details = {}) {
  if (permission === 'media') {
    const types = Array.isArray(details.mediaTypes) ? details.mediaTypes.join(' and ') : 'media';
    return `use your ${types}`;
  }
  return PERMISSION_LABELS[permission] || permission;
}

function safeOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export function configureSession({ ses, store, getWindow, profileId }) {
  if (ses.__duskConfigured) return;
  ses.__duskConfigured = true;
  try { ses.setCacheSize(50 * 1024 * 1024); } catch {}

  ses.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    const origin = safeOrigin(webContents?.getURL() || details.requestingUrl || '');
    if (!origin || origin === 'null') {
      callback(false);
      return;
    }
    if (permission === 'fullscreen') {
      callback(true);
      return;
    }
    const key = permissionKey(origin, permission, details);
    const stored = store.settings.privacy.permissions?.[key];
    if (stored === 'allow') {
      callback(true);
      return;
    }
    if (stored === 'block') {
      callback(false);
      return;
    }

    const parent = getWindow?.();
    const options = {
      type: 'question',
      buttons: ['Block', 'Allow once', 'Always allow'],
      defaultId: 0,
      cancelId: 0,
      title: 'Website permission',
      message: `${new URL(origin).hostname} wants to ${permissionLabel(permission, details)}.`,
      detail: 'Only allow this if you trust the website.',
    };
    const prompt = parent
      ? dialog.showMessageBox(parent, options)
      : dialog.showMessageBox(options);
    prompt
      .then((result) => {
        if (result.response === 2) {
          const permissions = { ...(store.settings.privacy.permissions || {}) };
          permissions[key] = 'allow';
          store.updateSettings({ privacy: { permissions } });
        }
        callback(result.response > 0);
      })
      .catch(() => callback(false));
  });

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details = {}) => {
    if (permission === 'fullscreen') return true;
    const key = permissionKey(requestingOrigin, permission, details);
    return store.settings.privacy.permissions?.[key] === 'allow';
  });

  ses.webRequest.onBeforeRequest((details, callback) => {
    const settings = store.settings;
    if (settings.privacy.trackingProtection !== 'off') {
      try {
        const url = new URL(details.url);
        if (isTrackerHost(url.hostname)) {
          callback({ cancel: true });
          return;
        }
      } catch {
        // Ignore malformed URLs.
      }
    }
    if (settings.privacy.httpsOnly && details.resourceType === 'mainFrame') {
      try {
        const url = new URL(details.url);
        if (
          url.protocol === 'http:' &&
          url.hostname !== 'localhost' &&
          !/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)
        ) {
          url.protocol = 'https:';
          callback({ redirectURL: url.toString() });
          return;
        }
      } catch {
        // Ignore malformed URLs.
      }
    }
    callback({});
  });

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    if (store.settings.privacy.doNotTrack) headers.DNT = '1';
    if (
      store.settings.privacy.blockThirdPartyCookies &&
      details.resourceType !== 'mainFrame' &&
      isThirdParty(details.url, details.referrer)
    ) {
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'cookie') delete headers[key];
      }
    }
    callback({ requestHeaders: headers });
  });

  ses.webRequest.onHeadersReceived((details, callback) => {
    const settings = store.settings;
    if (
      settings.privacy.blockThirdPartyCookies &&
      details.resourceType !== 'mainFrame' &&
      isThirdParty(details.url, details.referrer)
    ) {
      const responseHeaders = { ...details.responseHeaders };
      for (const key of Object.keys(responseHeaders)) {
        if (key.toLowerCase() === 'set-cookie') delete responseHeaders[key];
      }
      callback({ responseHeaders });
      return;
    }
    callback({});
  });
}

export function permissionRows(store) {
  return Object.entries(store.settings.privacy.permissions || {}).map(([key, value]) => {
    const [origin, permission] = key.split('|');
    return { key, origin, permission, value };
  });
}
