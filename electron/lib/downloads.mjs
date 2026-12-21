import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { app, dialog, Notification, shell } from 'electron';
import { isDangerousDownload } from './urls.mjs';

function safeFilename(name) {
  const base = path.basename(String(name || 'download'))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 180);
  return base || 'download';
}

function uniquePath(directory, filename) {
  const parsed = path.parse(filename);
  let candidate = path.join(directory, filename);
  let index = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(directory, `${parsed.name} (${index})${parsed.ext}`);
    index += 1;
  }
  return candidate;
}

export class DownloadManager {
  constructor() {
    this.profiles = new Map();
    this.attached = new WeakSet();
    this.listeners = new Map();
  }

  stateFor(profileId, store) {
    if (!this.profiles.has(profileId)) {
      const saved = store.getDownloads().map((item) => ({
        ...item,
        state: ['progressing', 'paused'].includes(item.state) ? 'interrupted' : item.state,
      }));
      this.profiles.set(profileId, { items: saved, refs: new Map(), session: null, store });
    }
    const state = this.profiles.get(profileId);
    state.store = store;
    return state;
  }

  attach(session, profileId, store) {
    const state = this.stateFor(profileId, store);
    state.session = session;
    if (this.attached.has(session)) return;
    this.attached.add(session);

    session.on('will-download', async (event, item) => {
      const settings = state.store.settings.downloads;
      const filename = safeFilename(item.getFilename());
      const directory = settings.directory || app.getPath('downloads');
      const dangerous = isDangerousDownload(filename);
      const profileState = this.stateFor(profileId, state.store);
      const record = {
        id: crypto.randomUUID(),
        url: item.getURL(),
        filename,
        savePath: '',
        state: 'progressing',
        totalBytes: item.getTotalBytes(),
        receivedBytes: item.getReceivedBytes(),
        startedAt: Date.now(),
        endedAt: 0,
        canResume: item.canResume(),
        mimeType: item.getMimeType(),
        danger: dangerous,
      };
      profileState.items.unshift(record);
      profileState.refs.set(record.id, item);
      this.notify(profileId);

      try {
        if (settings.askWhereToSave) {
          item.setSaveDialogOptions({
            title: 'Save file',
            defaultPath: path.join(directory, filename),
          });
        } else {
          fs.mkdirSync(directory, { recursive: true });
          item.setSavePath(uniquePath(directory, filename));
        }
      } catch (error) {
        console.error('[downloads] Could not set save path:', error.message);
      }

      item.on('updated', () => {
        record.totalBytes = item.getTotalBytes();
        record.receivedBytes = item.getReceivedBytes();
        record.canResume = item.canResume();
        record.savePath = item.getSavePath() || record.savePath;
        if (item.isPaused()) record.state = 'paused';
        else if (!item.isDone()) record.state = 'progressing';
        this.notify(profileId);
      });

      item.once('done', (_event, status) => {
        record.savePath = item.getSavePath() || record.savePath;
        record.receivedBytes = item.getReceivedBytes();
        record.endedAt = Date.now();
        record.state =
          status === 'completed'
            ? 'completed'
            : status === 'cancelled'
              ? 'cancelled'
              : 'failed';
        if (status === 'completed' && record.savePath) {
          // Remove the Windows mark-of-the-web so Explorer does not warn.
          try {
            fs.unlinkSync(`${record.savePath}:Zone.Identifier`);
          } catch {
            // The stream may not exist; ignore.
          }
        }
        profileState.refs.delete(record.id);
        state.store.saveDownloads(profileState.items);
        this.notify(profileId);
        if (status === 'completed' && state.store.settings.downloads.notifications && Notification.isSupported()) {
          const notification = new Notification({
            title: 'Download complete',
            body: filename,
            silent: false,
          });
          notification.on('click', () => shell.openPath(record.savePath));
          notification.show();
        }
      });

      if (dangerous) {
        setTimeout(async () => {
          try {
            item.pause();
          } catch {
            // The item may already be paused or finished.
          }
          const result = await dialog.showMessageBox({
            type: 'warning',
            buttons: ['Cancel download', 'Keep file'],
            defaultId: 0,
            cancelId: 0,
            title: 'Potentially dangerous file',
            message: `“${filename}” can run code on your computer.`,
            detail:
              'Only keep this file if you trust the website that provided it. Dusk does not scan downloaded files.',
          });
          if (result.response === 0) {
            try {
              item.cancel();
            } catch {
              // Download already stopped.
            }
          } else {
            try {
              item.resume();
            } catch {
              // Cannot resume; Chromium may restart it.
            }
          }
        }, 200);
      }
    });
  }

  subscribe(profileId, listener) {
    if (!this.listeners.has(profileId)) this.listeners.set(profileId, new Set());
    this.listeners.get(profileId).add(listener);
    return () => this.listeners.get(profileId)?.delete(listener);
  }

  notify(profileId) {
    for (const listener of this.listeners.get(profileId) || []) listener(this.list(profileId));
  }

  list(profileId) {
    return (this.profiles.get(profileId)?.items || []).map(({ ...item }) => item);
  }

  pause(profileId, itemId) {
    const state = this.profiles.get(profileId);
    const item = state?.refs.get(itemId);
    if (item?.canPause()) item.pause();
  }

  resume(profileId, itemId) {
    const state = this.profiles.get(profileId);
    const item = state?.refs.get(itemId);
    if (item?.canResume()) item.resume();
  }

  cancel(profileId, itemId) {
    const state = this.profiles.get(profileId);
    const item = state?.refs.get(itemId);
    if (item) item.cancel();
  }

  open(profileId, itemId) {
    const item = this.profiles.get(profileId)?.items.find((entry) => entry.id === itemId);
    if (item?.savePath) return shell.openPath(item.savePath);
    return null;
  }

  reveal(profileId, itemId) {
    const item = this.profiles.get(profileId)?.items.find((entry) => entry.id === itemId);
    if (item?.savePath) shell.showItemInFolder(item.savePath);
  }

  async scan(profileId, itemId) {
    const item = this.profiles.get(profileId)?.items.find((entry) => entry.id === itemId);
    if (!item?.savePath) return { result: 'error' };
    const candidates = [
      path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Windows Defender', 'MpCmdRun.exe'),
    ];
    const executable = candidates.find((candidate) => fs.existsSync(candidate));
    if (!executable) return { result: 'error' };
    return await new Promise((resolve) => {
      let finished = false;
      const child = spawn(executable, ['-Scan', '-ScanType', '3', '-File', item.savePath], {
        windowsHide: true,
      });
      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        try {
          child.kill();
        } catch {
          // Ignore kill errors.
        }
        resolve({ result: 'error' });
      }, 120000);
      child.on('close', (code) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (code === 0) resolve({ result: 'clean' });
        else if (code === 2) resolve({ result: 'threat' });
        else resolve({ result: 'error' });
      });
      child.on('error', () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve({ result: 'error' });
      });
    });
  }

  retry(profileId, itemId) {
    const state = this.profiles.get(profileId);
    const item = state?.items.find((entry) => entry.id === itemId);
    if (!item || !state?.session) return;
    state.session.downloadURL(item.url);
  }

  remove(profileId, itemId) {
    const state = this.profiles.get(profileId);
    if (!state) return;
    state.items = state.items.filter((item) => item.id !== itemId);
    state.store.saveDownloads(state.items);
    this.notify(profileId);
  }

  clear(profileId) {
    const state = this.profiles.get(profileId);
    if (!state) return;
    state.items = state.items.filter((item) => ['progressing', 'paused'].includes(item.state));
    state.store.saveDownloads(state.items);
    this.notify(profileId);
  }
}
