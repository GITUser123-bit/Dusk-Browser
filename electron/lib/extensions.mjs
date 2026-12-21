import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

function manifestFor(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  } catch {
    return null;
  }
}

function iconDataUrl(dir, manifest) {
  try {
    const icons = manifest?.icons || {};
    const keys = Object.keys(icons).sort((a, b) => Number(b) - Number(a));
    const rel = keys.map((key) => icons[key]).find(Boolean);
    if (!rel || String(rel).startsWith('data:')) return '';
    const file = path.join(dir, String(rel));
    if (!fs.existsSync(file)) return '';
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.svg' ? 'image/svg+xml' : '';
    if (!mime) return '';
    const bytes = fs.readFileSync(file);
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) return '';
    return `data:${mime};base64,${bytes.toString('base64')}`;
  } catch {
    return '';
  }
}

function manifestExtras(dir, id) {
  const manifest = dir ? manifestFor(dir) : null;
  const action = manifest?.action || {};
  const optionsPage = manifest?.options_page || manifest?.options_ui?.page || '';
  return {
    description: manifest?.description || '',
    permissions: Array.isArray(manifest?.permissions) ? manifest.permissions : [],
    hostPermissions: Array.isArray(manifest?.host_permissions) ? manifest.host_permissions : [],
    manifestVersion: manifest?.manifest_version || 3,
    iconUrl: iconDataUrl(dir, manifest),
    optionsUrl: optionsPage ? String(optionsPage) : '',
    actionPopup: typeof action?.default_popup === 'string' ? action.default_popup : '',
  };
}

export async function loadInstalledExtensions(session, store) {
  const installed = store.settings.extensions?.installed || [];
  const loaded = [];
  let idsChanged = false;
  for (const item of installed) {
    if (!item.enabled) continue;
    try {
      if (!fs.existsSync(item.path)) continue;
      const extension = await session.loadExtension(item.path, { allowFileAccess: true });
      // Chromium assigns its own ID when an extension loads. If the saved
      // record still holds an older or folder-based ID, save the real one
      // so lists, pins, and `chrome-extension://` pages all agree.
      if (item.id !== extension.id) { item.id = extension.id; idsChanged = true; }
      loaded.push({
        id: extension.id,
        name: extension.name,
        version: extension.version,
        path: item.path,
        enabled: true,
        ...manifestExtras(item.path, extension.id),
        manifestVersion: extension.manifest?.manifest_version || 3,
      });
    } catch (error) {
      console.error(`[extensions] Could not load ${item.name}:`, error.message);
    }
  }
  if (idsChanged) {
    const pinned = (Array.isArray(store.settings.extensions?.pinned) ? store.settings.extensions.pinned : [])
      .map((id) => installed.find((item) => item.id === id || item.prevId === id)?.id || id);
    store.updateSettings({ extensions: { installed, pinned: [...new Set(pinned)] } });
  }
  return loaded;
}

export async function installUnpackedExtension(session, store, sourceDir) {
  const manifest = manifestFor(sourceDir);
  if (!manifest?.name || !manifest?.manifest_version) {
    throw new Error('This folder does not contain a valid Chromium extension manifest.');
  }
  fs.mkdirSync(store.extensionsDir, { recursive: true });
  const safeName = String(manifest.name)
    .replace(/[^a-z0-9._-]+/gi, '-')
    .slice(0, 60);
  const target = path.join(store.extensionsDir, `${safeName}-${Date.now()}`);
  await fs.promises.cp(sourceDir, target, { recursive: true });
  const extension = await session.loadExtension(target, { allowFileAccess: true });
  const installed = store.settings.extensions?.installed || [];
  installed.push({
    id: extension.id,
    name: extension.name || manifest.name,
    version: extension.version || manifest.version || '0.0.0',
    path: target,
    enabled: true,
  });
  store.updateSettings({ extensions: { installed } });
  return {
    id: extension.id,
    name: extension.name || manifest.name,
    version: extension.version || manifest.version || '0.0.0',
    path: target,
    enabled: true,
    ...manifestExtras(target, extension.id),
  };
}

export async function installCrxExtension(session, store, crxPath) {
  const buffer = fs.readFileSync(crxPath);
  const marker = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  const offset = buffer.indexOf(marker);
  if (offset < 0) throw new Error('This is not a valid CRX or ZIP file.');
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dusk-crx-'));
  const zipPath = path.join(tempRoot, 'extension.zip');
  const extractDir = path.join(tempRoot, 'extracted');
  fs.writeFileSync(zipPath, buffer.subarray(offset));
  fs.mkdirSync(extractDir, { recursive: true });
  try {
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${extractDir}' -Force`],
      { windowsHide: true },
    );
  } catch {
    throw new Error('Could not unpack the CRX file.');
  }
  try {
    const extension = await installUnpackedExtension(session, store, extractDir);
    return extension;
  } finally {
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // Leave temp files if cleanup fails.
    }
  }
}

export function listExtensions(session) {
  return session.getAllExtensions().map((extension) => ({
    id: extension.id,
    name: extension.name,
    version: extension.version,
    path: extension.path,
    ...manifestExtras(extension.path, extension.id),
    manifestVersion: extension.manifest?.manifest_version || 3,
    description: extension.manifest?.description || '',
    permissions: Array.isArray(extension.manifest?.permissions)
      ? extension.manifest.permissions
      : [],
    hostPermissions: Array.isArray(extension.manifest?.host_permissions)
      ? extension.manifest.host_permissions
      : [],
    enabled: true,
  }));
}

export function listInstalledExtensions(session, store) {
  const pinned = Array.isArray(store.settings.extensions?.pinned) ? store.settings.extensions.pinned : [];
  // Match live extensions by ID first, then by path. A saved record can
  // hold a folder name as its ID while Chromium uses its own ID.
  const liveById = new Map(listExtensions(session).map((extension) => [extension.id, extension]));
  const normalize = (value) => String(value || '').replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
  const liveByPath = new Map([...liveById.values()].map((extension) => [normalize(extension.path), extension]));
  const installed = store.settings.extensions?.installed || [];
  return installed.map((item) => {
    const live = liveById.get(item.id) || liveByPath.get(normalize(item.path));
    if (live) return { ...live, enabled: true, pinned: pinned.includes(item.id) || pinned.includes(live.id) };
    const extras = manifestExtras(item.path, item.id);
    return {
      id: item.id,
      name: item.name || 'Extension',
      version: item.version || '0.0.0',
      path: item.path || '',
      enabled: Boolean(item.enabled),
      pinned: pinned.includes(item.id),
      ...extras,
    };
  });
}

export function setExtensionPinned(store, extensionId, pinned) {
  const installed = store.settings.extensions?.installed || [];
  if (!installed.some((extension) => extension.id === extensionId)) {
    throw new Error('Extension not found.');
  }
  const current = Array.isArray(store.settings.extensions?.pinned) ? [...store.settings.extensions.pinned] : [];
  const next = pinned ? (current.includes(extensionId) ? current : [...current, extensionId]) : current.filter((id) => id !== extensionId);
  store.updateSettings({ extensions: { installed, pinned: next } });
  return next;
}

export async function removeExtension(session, store, extensionId) {
  const installed = store.settings.extensions?.installed || [];
  const item = installed.find((extension) => extension.id === extensionId);
  try {
    session.removeExtension(extensionId);
  } catch {
    // Extension may already be unloaded.
  }
  if (item?.path) {
    await fs.promises.rm(item.path, { recursive: true, force: true });
  }
  const pinned = (Array.isArray(store.settings.extensions?.pinned) ? store.settings.extensions.pinned : []).filter((id) => id !== extensionId);
  store.updateSettings({
    extensions: { installed: installed.filter((extension) => extension.id !== extensionId), pinned },
  });
}

export async function setExtensionEnabled(session, store, extensionId, enabled) {
  const installed = store.settings.extensions?.installed || [];
  const item = installed.find((extension) => extension.id === extensionId);
  if (!item) throw new Error('Extension not found.');
  item.enabled = Boolean(enabled);
  store.updateSettings({ extensions: { installed } });
  if (enabled) {
    await session.loadExtension(item.path, { allowFileAccess: true });
  } else {
    try {
      session.removeExtension(extensionId);
    } catch {
      // Already unloaded.
    }
  }
  return listInstalledExtensions(session, store);
}
