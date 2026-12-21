import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defaultSettings, deepMerge } from '../shared/defaults.mjs';

export function id(prefix = '') {
  return prefix + crypto.randomUUID();
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function atomicWrite(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(temp, file);
  } catch (error) {
    console.error(`[data] Could not write ${file}:`, error.message);
  }
}

// Repeated saves (history titles, settings drags) are coalesced.
// A write happens at most 8 times a second per file, and a flush
// on close writes anything still owed. This stops a fast loop
// from turning into constant disk work.
const WRITE_MIN_GAP_MS = 120;
const pendingWrites = new Map(); // file -> { value, timer, last }

function scheduleWrite(file, value) {
  const now = Date.now();
  const entry = pendingWrites.get(file);
  if (entry) {
    entry.value = value;
    const wait = Math.max(0, WRITE_MIN_GAP_MS - (now - entry.last));
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => flushWrite(file), wait);
    return;
  }
  pendingWrites.set(file, { value, timer: null, last: now });
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(temp, file);
  } catch (error) {
    console.error(`[data] Could not write ${file}:`, error.message);
  }
}

function flushWrite(file) {
  const entry = pendingWrites.get(file);
  if (!entry) return;
  pendingWrites.delete(file);
  if (entry.timer) clearTimeout(entry.timer);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(entry.value, null, 2), 'utf8');
    fs.renameSync(temp, file);
  } catch (error) {
    console.error(`[data] Could not write ${file}:`, error.message);
  }
}

export function flushAllWrites() {
  for (const file of [...pendingWrites.keys()]) flushWrite(file);
}

export class DataStore {
  constructor(userDataPath, profileId) {
    this.profileId = profileId;
    this.dir = path.join(userDataPath, 'profiles', profileId);
    fs.mkdirSync(this.dir, { recursive: true });
    this.settingsFile = path.join(this.dir, 'settings.json');
    this.bookmarksFile = path.join(this.dir, 'bookmarks.json');
    this.historyFile = path.join(this.dir, 'history.json');
    this.workspacesFile = path.join(this.dir, 'workspaces.json');
    this.downloadsFile = path.join(this.dir, 'downloads.json');
    this.passwordFile = path.join(this.dir, 'passwords.enc');
    this.extensionsDir = path.join(this.dir, 'extensions');

    const saved = readJson(this.settingsFile, {});
    this.settings = deepMerge(defaultSettings(), saved);
    this.bookmarks = readJson(this.bookmarksFile, []);
    if (Array.isArray(this.bookmarks) && this.bookmarks.length > 5000) this.bookmarks.length = 5000;
    this.history = readJson(this.historyFile, []);
    if (Array.isArray(this.history) && this.history.length > 10000) this.history.length = 10000;
    if (Array.isArray(this.downloads)) this.downloads = this.downloads.slice(-200);
    this.workspaces = readJson(this.workspacesFile, []);
    this.downloads = readJson(this.downloadsFile, []);
    this.saveSettings();
  }

  saveSettings(flush = false) {
    if (flush) flushWrite(this.settingsFile);
    else scheduleWrite(this.settingsFile, this.settings);
  }

  flush() {
    flushWrite(this.settingsFile);
    flushWrite(this.bookmarksFile);
    flushWrite(this.historyFile);
    flushWrite(this.workspacesFile);
    flushWrite(this.downloadsFile);
  }

  updateSettings(update) {
    this.settings = deepMerge(this.settings, update);
    this.saveSettings();
    return this.settings;
  }

  listBookmarks() {
    return [...this.bookmarks].sort((a, b) => b.createdAt - a.createdAt);
  }

  addBookmark(data) {
    const existing = this.bookmarks.find((bookmark) => bookmark.url === data.url);
    if (existing) return existing;
    const bookmark = {
      id: id('bm-'),
      title: String(data.title || data.url || 'Untitled').slice(0, 500),
      url: String(data.url || ''),
      folder: String(data.folder || 'Favorites').slice(0, 120),
      createdAt: Date.now(),
    };
    this.bookmarks.unshift(bookmark);
    if (this.bookmarks.length > 5000) this.bookmarks.length = 5000;
    scheduleWrite(this.bookmarksFile, this.bookmarks);
    return bookmark;
  }

  updateBookmark(bookmarkId, update) {
    const bookmark = this.bookmarks.find((item) => item.id === bookmarkId);
    if (!bookmark) return null;
    Object.assign(bookmark, {
      title: update.title !== undefined ? String(update.title).slice(0, 500) : bookmark.title,
      url: update.url !== undefined ? String(update.url) : bookmark.url,
      folder: update.folder !== undefined ? String(update.folder).slice(0, 120) : bookmark.folder,
    });
    scheduleWrite(this.bookmarksFile, this.bookmarks);
    return bookmark;
  }

  removeBookmark(bookmarkId) {
    this.bookmarks = this.bookmarks.filter((item) => item.id !== bookmarkId);
    scheduleWrite(this.bookmarksFile, this.bookmarks);
  }

  saveBookmarks() {
    scheduleWrite(this.bookmarksFile, this.bookmarks);
  }

  replaceBookmarks(bookmarks) {
    this.bookmarks = bookmarks;
    scheduleWrite(this.bookmarksFile, this.bookmarks);
  }

  addHistory(entry) {
    const url = String(entry.url || '');
    if (!/^https?:/i.test(url) && !/^dusk:\/\/(settings|history|bookmarks|downloads|extensions)\b/i.test(url)) return;
    const last = this.history[0];
    if (last && last.url === url && Date.now() - last.time < 5000) return;
    this.history.unshift({
      id: id('h-'),
      url,
      title: String(entry.title || url).slice(0, 500),
      time: Date.now(),
    });
    if (this.history.length > 10000) this.history.length = 10000;
    scheduleWrite(this.historyFile, this.history);
  }

  updateHistoryTitle(url, title) {
    if (!url || !title) return;
    const entry = this.history.find((item) => item.url === url);
    if (entry) {
      entry.title = String(title).slice(0, 500);
      scheduleWrite(this.historyFile, this.history);
    }
  }

  removeHistory(ids) {
    const set = new Set(ids);
    this.history = this.history.filter((item) => !set.has(item.id));
    scheduleWrite(this.historyFile, this.history);
  }

  clearHistory(since = 0) {
    this.history = since ? this.history.filter((item) => item.time < since) : [];
    scheduleWrite(this.historyFile, this.history);
  }

  getWorkspaces() {
    return this.workspaces;
  }

  saveWorkspaces(workspaces) {
    this.workspaces = workspaces;
    scheduleWrite(this.workspacesFile, this.workspaces);
  }

  getDownloads() {
    return this.downloads;
  }

  saveDownloads(downloads) {
    this.downloads = downloads.slice(-200);
    scheduleWrite(this.downloadsFile, this.downloads);
  }
}
