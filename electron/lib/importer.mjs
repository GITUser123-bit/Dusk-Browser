// Import bookmarks, history and passwords from other browsers.
//
// Reads only. The other browser's files are never written to. Database
// files are copied to a temp folder first, because a running browser
// may lock them. Temp copies are deleted when the import ends.
//
// Chrome-family passwords: modern Chrome stores an AES key in the
// profile "Local State" file, encrypted with Windows DPAPI for the
// current user. Password blobs are AES-256-GCM with that key and a
// "v10"/"v20" prefix. Older entries are raw DPAPI blobs. If a password
// cannot be read, that entry is skipped and counted. Nothing crashes.
//
// Firefox passwords use NSS (logins.json + key4.db). Dusk does not fake
// that. Bookmarks and history are imported; the result line says
// Firefox passwords must be exported from Firefox itself.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const CHROME_EPOCH_US = 11644473600000000n; // 1601-01-01 in microseconds

function homeDir() {
  return os.homedir();
}
function localAppData() {
  return process.env.LOCALAPPDATA || path.join(homeDir(), 'AppData', 'Local');
}
function roamingAppData() {
  return process.env.APPDATA || path.join(homeDir(), 'AppData', 'Roaming');
}
function envOverrides() {
  try {
    const raw = process.env.DUSK_IMPORT_TEST_ROOT || '';
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
function profilesOf(userDataDir) {
  if (!fs.existsSync(userDataDir)) return [];
  const found = [];
  if (fs.existsSync(path.join(userDataDir, 'Default'))) found.push('Default');
  let entries = [];
  try { entries = fs.readdirSync(userDataDir); } catch { return found; }
  for (const name of entries.sort()) {
    if (/^Profile \d+$/.test(name) && fs.existsSync(path.join(userDataDir, name))) found.push(name);
  }
  return found;
}
function firefoxProfilesDir() {
  const dir = path.join(roamingAppData(), 'Mozilla', 'Firefox', 'Profiles');
  if (!fs.existsSync(dir)) return null;
  let entries = [];
  try { entries = fs.readdirSync(dir); } catch { return null; }
  const dirs = entries.filter((n) => {
    try { return fs.statSync(path.join(dir, n)).isDirectory(); } catch { return false; }
  });
  const preferred = dirs.find((n) => n.endsWith('.default-release')) || dirs.find((n) => n.endsWith('.default')) || dirs[0];
  return preferred ? path.join(dir, preferred) : null;
}

export function listBrowsers() {
  const test = envOverrides();
  const lap = test.localAppData || localAppData();
  const rap = test.appData || roamingAppData();
  const defs = [
    { id: 'chrome', name: 'Chrome', kind: 'chromium', userData: path.join(lap, 'Google', 'Chrome', 'User Data') },
    { id: 'edge', name: 'Edge', kind: 'chromium', userData: path.join(lap, 'Microsoft', 'Edge', 'User Data') },
    { id: 'brave', name: 'Brave', kind: 'chromium', userData: path.join(lap, 'BraveSoftware', 'Brave-Browser', 'User Data') },
    { id: 'opera', name: 'Opera', kind: 'opera', userData: path.join(rap, 'Opera Software', 'Opera Stable') },
    { id: 'firefox', name: 'Firefox', kind: 'firefox', userData: null },
  ];
  const out = [];
  for (const def of defs) {
    if (def.kind === 'firefox') {
      const dir = test.firefoxProfile || firefoxProfilesDir();
      const installed = Boolean(dir && fs.existsSync(dir));
      if (!installed && !test.firefoxProfile) {
        // Not installed: do not list it.
        if (!fs.existsSync(path.join(rap, 'Mozilla', 'Firefox'))) continue;
      }
      out.push({
        id: def.id, name: def.name, kind: def.kind, installed,
        profiles: installed ? [dir] : [],
        note: installed ? '' : 'No profile found',
      });
      continue;
    }
    if (def.kind === 'opera') {
      const userData = test.operaDir || def.userData;
      const installed = fs.existsSync(userData);
      if (!installed) continue;
      const hasData = ['Bookmarks', 'History', 'Login Data'].some((f) => fs.existsSync(path.join(userData, f)));
      out.push({
        id: def.id, name: def.name, kind: def.kind, installed: true,
        profiles: hasData ? [userData] : [],
        note: hasData ? '' : 'No profile found',
      });
      continue;
    }
    const userData = test[def.id + 'UserData'] || def.userData;
    const installed = fs.existsSync(userData);
    if (!installed) continue;
    const profiles = profilesOf(userData).map((p) => path.join(userData, p));
    out.push({
      id: def.id, name: def.name, kind: def.kind, installed: true,
      profiles,
      localState: path.join(userData, 'Local State'),
      note: profiles.length ? '' : 'No profile found',
    });
  }
  return out;
}

function browserDef(id) {
  return listBrowsers().find((b) => b.id === id) || null;
}

function makeTempDir() {
  const dir = path.join(os.tmpdir(), `dusk-import-${process.pid}-${Date.now()}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function copyToTemp(src, tmpDir, name) {
  const dest = path.join(tmpDir, name);
  fs.copyFileSync(src, dest);
  return dest;
}
function sqliteAll(file, sql, params = []) {
  // Node's built-in SQLite (node:sqlite) is available in Electron 45.
  // Loaded lazily so a missing module fails soft per-file, not at boot.
  let DatabaseSync;
  try {
    ({ DatabaseSync } = require('node:sqlite'));
  } catch {
    return null; // caller reports a short line; never crash
  }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const stmt = db.prepare(sql);
    return params.length ? stmt.all(...params) : stmt.all();
  } finally {
    try { db.close(); } catch {}
  }
}

function chromeTimeToMs(us) {
  try {
    const v = BigInt(Math.trunc(Number(us)));
    if (v <= 0n) return null;
    const ms = Number((v - CHROME_EPOCH_US) / 1000n);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  } catch {
    return null;
  }
}
function unixUsToMs(us) {
  try {
    const ms = Math.round(Number(us) / 1000);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  } catch {
    return null;
  }
}

// --- Windows DPAPI via a tiny PowerShell helper (no new packages). ---
let dpapiScript = null;
function dpapiDecrypt(base64) {
  if (!dpapiScript) {
    dpapiScript = path.join(os.tmpdir(), `dusk-dpapi-${process.pid}.ps1`);
    const ps = [
      'param([Parameter(Mandatory=$true)][string]$B64)',
      'Add-Type -AssemblyName System.Security',
      '$bytes = [Convert]::FromBase64String($B64)',
      'try {',
      '  $plain = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
      '  [Convert]::ToBase64String($plain)',
      '} catch { exit 3 }',
    ].join('\r\n');
    fs.writeFileSync(dpapiScript, ps, 'utf8');
  }
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', dpapiScript, '-B64', base64],
    { encoding: 'utf8', timeout: 6000, windowsHide: true },
  );
  return Buffer.from(String(out).trim(), 'base64');
}

function readChromiumKey(localStatePath, tmpDir) {
  try {
    if (!localStatePath || !fs.existsSync(localStatePath)) return null;
    const localState = JSON.parse(fs.readFileSync(localStatePath, 'utf8'));
    const encKey = localState?.os_crypt?.encrypted_key;
    if (!encKey) return null;
    const raw = Buffer.from(encKey, 'base64');
    // Strip the "DPAPI" prefix, then DPAPI-decrypt.
    const blob = raw.subarray(5).toString('base64');
    return dpapiDecrypt(blob); // 32-byte AES key
  } catch {
    return null;
  }
}

function asBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (typeof value === 'string') return Buffer.from(value, 'utf8');
  return null;
}
function decryptPasswordValue(rawValue, aesKey) {
  const value = asBuffer(rawValue);
  if (!value || !value.length) return null;
  const text = value.toString('utf8');
  if ((text.startsWith('v10') || text.startsWith('v20')) && aesKey && aesKey.length === 32) {
    try {
      const nonce = value.subarray(3, 15);
      const tag = value.subarray(value.length - 16);
      const cipher = value.subarray(15, value.length - 16);
      const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, nonce);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(cipher), decipher.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
  // Very old entries: raw DPAPI blob.
  try {
    return dpapiDecrypt(value.toString('base64')).toString('utf8');
  } catch {
    return null;
  }
}

function stripPad(buf) {
  if (!buf.length) return '';
  let end = buf.length;
  while (end > 0 && (buf[end - 1] === 0 || buf[end - 1] === 0x20)) end -= 1;
  return buf.subarray(0, end).toString('utf8');
}

function flattenBookmarks(node, folder, out) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'url' && node.url) {
    out.push({ title: String(node.name || node.url), url: String(node.url), folder });
    return;
  }
  const children = Array.isArray(node.children) ? node.children : [];
  for (const child of children) flattenBookmarks(child, folder, out);
}

function readChromiumBookmarks(profileDir, folderName) {
  const file = path.join(profileDir, 'Bookmarks');
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const roots = data?.roots || {};
  const out = [];
  const walkRoot = (node, label) => {
    if (!node) return;
    if (node.type === 'url' && node.url) {
      out.push({ title: String(node.name || node.url), url: String(node.url), folder: folderName });
      return;
    }
    // Folder roots: keep the folder name in the path ("From Chrome / Work").
    const base = node.name ? `${folderName} / ${node.name}` : folderName;
    for (const child of node.children || []) {
      if (child.type === 'url' && child.url) {
        out.push({ title: String(child.name || child.url), url: String(child.url), folder: base });
      } else {
        flattenBookmarks(child, base, out);
      }
    }
  };
  walkRoot(roots.bookmark_bar, 'Bookmarks bar');
  walkRoot(roots.other, 'Other bookmarks');
  walkRoot(roots.synced, 'Mobile bookmarks');
  return out;
}

function readChromiumHistory(profileDir, tmpDir) {
  const src = path.join(profileDir, 'History');
  if (!fs.existsSync(src)) return [];
  const copy = copyToTemp(src, tmpDir, `history-${crypto.randomUUID()}.db`);
  let rows = null;
  try {
    rows = sqliteAll(copy, 'SELECT url, title, CAST(last_visit_time AS TEXT) AS last_visit_time FROM urls WHERE last_visit_time > 0 ORDER BY last_visit_time DESC');
  } catch {
    rows = null;
  }
  if (!rows) return [];
  const out = [];
  for (const row of rows) {
    const url = String(row.url || '');
    if (!/^https?:/i.test(url)) continue;
    const time = chromeTimeToMs(row.last_visit_time);
    if (!time) continue;
    out.push({ url, title: String(row.title || url), time });
  }
  return out;
}

function readChromiumPasswords(profileDir, tmpDir, browser) {
  const src = path.join(profileDir, 'Login Data');
  if (!fs.existsSync(src)) return { entries: [], skipped: 0 };
  const copy = copyToTemp(src, tmpDir, `logins-${crypto.randomUUID()}.db`);
  let rows = null;
  try {
    rows = sqliteAll(copy, 'SELECT origin_url, username_value, password_value FROM logins WHERE username_value != \'\'');
  } catch {
    rows = null;
  }
  if (!rows) return { entries: [], skipped: 0, appBoundSkips: 0 };
  const aesKey = readChromiumKey(browser.localState, tmpDir);
  const entries = [];
  let skipped = 0;
  let appBoundSkips = 0;
  for (const row of rows) {
    const username = String(row.username_value || '');
    const blob = asBuffer(row.password_value);
    const isAppBound = blob && blob.length > 3 && blob.subarray(0, 3).toString('utf8') === 'v20';
    const plain = isAppBound ? null : decryptPasswordValue(row.password_value, aesKey);
    if (!username || !plain) {
      skipped += 1;
      if (isAppBound) appBoundSkips += 1;
      continue;
    }
    let origin = '';
    try { origin = new URL(String(row.origin_url || '')).origin; } catch { origin = ''; }
    if (!origin) { skipped += 1; continue; }
    entries.push({ origin, username, password: stripPad(Buffer.from(plain, 'utf8')) });
  }
  return { entries, skipped, appBoundSkips };
}

function readFirefox(profileDir, want, tmpDir) {
  const result = { bookmarks: [], history: [], passwordNote: '' };
  const places = path.join(profileDir, 'places.sqlite');
  if (!want.bookmarks && !want.history) return result;
  if (!fs.existsSync(places)) return result;
  const copy = copyToTemp(places, tmpDir, `places-${crypto.randomUUID()}.db`);
  if (want.bookmarks) {
    try {
      const rows = sqliteAll(copy,
        `SELECT p.url AS url, p.title AS title, b.title AS btitle
           FROM moz_bookmarks b JOIN moz_places p ON p.id = b.fk
          WHERE p.url LIKE 'http%' ORDER BY b.dateAdded`);
      for (const row of rows || []) {
        result.bookmarks.push({
          title: String(row.btitle || row.title || row.url),
          url: String(row.url),
          folder: 'From Firefox',
        });
      }
    } catch {}
  }
  if (want.history) {
    try {
      const rows = sqliteAll(copy,
        `SELECT p.url AS url, p.title AS title, CAST(MAX(v.visit_date) AS TEXT) AS t
           FROM moz_places p JOIN moz_historyvisits v ON v.place_id = p.id
          GROUP BY p.id ORDER BY t DESC`);
      for (const row of rows || []) {
        const url = String(row.url || '');
        if (!/^https?:/i.test(url)) continue;
        const time = unixUsToMs(row.t);
        if (!time) continue;
        const hist = result.history.find((h) => h.url === url);
        if (hist) { if (time > hist.time) hist.time = time; continue; }
        result.history.push({ url, title: String(row.title || url), time });
      }
    } catch {}
  }
  return result;
}

// Reads one browser. Returns plain data only (no writes to Dusk here),
// so the caller can merge safely and never leave a half state.
export function readBrowser(id, want) {
  const browser = browserDef(id);
  if (!browser || !browser.profiles.length) {
    return { browser: id, name: browser?.name || id, error: 'That browser has no profile on this computer.', bookmarks: [], history: [], passwords: [], skippedPasswords: 0, appBoundSkips: 0, firefoxPasswordNote: false };
  }
  const tmpDir = makeTempDir();
  const folderName = `From ${browser.name}`;
  const bookmarks = [];
  const history = [];
  const passwords = [];
  let skippedPasswords = 0;
  let appBoundSkips = 0;
  let firefoxPasswordNote = false;
  try {
    if (browser.kind === 'firefox') {
      for (const profile of browser.profiles) {
        const part = readFirefox(profile, want, tmpDir);
        bookmarks.push(...part.bookmarks);
        history.push(...part.history);
      }
      firefoxPasswordNote = Boolean(want.passwords);
    } else {
      for (const profile of browser.profiles) {
        if (want.bookmarks) {
          try { bookmarks.push(...readChromiumBookmarks(profile, folderName)); } catch {}
        }
        if (want.history) {
          try { history.push(...readChromiumHistory(profile, tmpDir)); } catch {}
        }
        if (want.passwords) {
          try {
            const part = readChromiumPasswords(profile, tmpDir, browser);
            passwords.push(...part.entries);
            skippedPasswords += part.skipped;
            appBoundSkips += part.appBoundSkips || 0;
          } catch {}
        }
      }
    }
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    try { if (dpapiScript) fs.rmSync(dpapiScript, { force: true }); } catch {}
  }
  return {
    browser: id,
    name: browser.name,
    bookmarks,
    history,
    passwords,
    skippedPasswords,
    appBoundSkips,
    firefoxPasswordNote,
  };
}

// Merge imported data into Dusk's store. Duplicates are skipped by
// address (bookmarks/history) and by origin+username (passwords).
// Returns counts and short, plain result lines.
export function mergeImport(store, passwordManager, data) {
  const result = {
    browser: data.browser,
    name: data.name,
    bookmarks: 0,
    history: 0,
    passwords: 0,
    skippedPasswords: data.skippedPasswords || 0,
    appBoundSkips: data.appBoundSkips || 0,
    firefoxPasswordNote: Boolean(data.firefoxPasswordNote),
    lines: [],
    errors: data.error ? [data.error] : [],
  };
  if (data.error) return result;

  // Bookmarks: skip addresses Dusk already has.
  const knownUrls = new Set((store.bookmarks || []).map((b) => b.url));
  const newBookmarks = [];
  for (const item of data.bookmarks || []) {
    const url = String(item.url || '');
    if (!url || knownUrls.has(url)) continue;
    knownUrls.add(url);
    newBookmarks.push({
      id: `bm-${crypto.randomUUID()}`,
      title: String(item.title || url).slice(0, 500),
      url,
      folder: String(item.folder || `From ${data.name}`).slice(0, 120),
      createdAt: Date.now(),
    });
  }
  if (newBookmarks.length) {
    store.bookmarks = [...newBookmarks, ...(store.bookmarks || [])];
    store.saveBookmarks();
    result.bookmarks = newBookmarks.length;
  }

  // History: keep the real visit time. Skip rows Dusk already has at
  // the same address and time (within 2 seconds).
  const knownHist = new Set((store.history || []).map((h) => `${h.url}|${Math.round(h.time / 2000)}`));
  const newHistory = [];
  for (const item of data.history || []) {
    const url = String(item.url || '');
    const time = Number(item.time || 0);
    if (!/^https?:/i.test(url) || !time) continue;
    const key = `${url}|${Math.round(time / 2000)}`;
    if (knownHist.has(key)) continue;
    knownHist.add(key);
    newHistory.push({ id: `h-${crypto.randomUUID()}`, url, title: String(item.title || url).slice(0, 500), time });
  }
  if (newHistory.length) {
    store.history = [...newHistory, ...(store.history || [])]
      .sort((a, b) => b.time - a.time)
      .slice(0, 10000);
    // Write through the store's own history file.
    try {
      const text = JSON.stringify(store.history, null, 2);
      const file = store.historyFile;
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, text, 'utf8');
      fs.renameSync(tmp, file);
    } catch {}
    result.history = newHistory.length;
  }

  // Passwords: stored the same way Dusk stores them (safeStorage vault).
  for (const item of data.passwords || []) {
    try {
      const before = passwordManager.entries.length;
      passwordManager.add({ origin: item.origin, username: item.username, password: item.password });
      if (passwordManager.entries.length > before) result.passwords += 1;
      // Duplicate (origin+username already saved): Dusk updated it in
      // place. A repeat import must not report it as skipped.
    } catch {
      result.skippedPasswords += 1;
    }
  }

  if (result.firefoxPasswordNote) {
    result.lines.push('Firefox passwords must be exported from Firefox itself. Dusk cannot read them safely.');
  }
  if (result.appBoundSkips > 0) {
    result.lines.push(`${result.name} keeps some passwords in a newer protected form. Dusk skipped ${result.appBoundSkips} password${result.appBoundSkips === 1 ? '' : 's'} it cannot read yet.`);
  }
  if (result.skippedPasswords > 0) {
    result.lines.push(`Skipped ${result.skippedPasswords} password${result.skippedPasswords === 1 ? '' : 's'} Dusk could not read.`);
  }
  return result;
}

export function resultLine(result) {
  const parts = [];
  if (result.bookmarks) parts.push(`${result.bookmarks} bookmark${result.bookmarks === 1 ? '' : 's'}`);
  if (result.history) parts.push(`${result.history} history item${result.history === 1 ? '' : 's'}`);
  if (result.passwords) parts.push(`${result.passwords} password${result.passwords === 1 ? '' : 's'}`);
  if (!parts.length) return `Nothing new to import from ${result.name}.`;
  return `Imported ${parts.join(', ')} from ${result.name}.`;
}
