import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { app } from 'electron';

// Music apps for the sidebar (part 3). Detection runs once at start
// (after first paint, off the UI thread) and again only when the
// user asks, in Settings. Found apps are cached in the controller
// and pushed to the shell as one small list. Nothing here scans on
// page loads.
//
// Order matters to the user: Spotify, Apple Music / iTunes,
// Amazon Music, YouTube Music. An app shows in the sidebar
// only when it is found on this PC.

const MUSIC_APPS = [
  {
    id: 'spotify',
    name: 'Spotify',
    match: ['spotify'],
    exeNames: ['Spotify.exe'],
    processNames: ['Spotify'],
    webUrl: 'https://open.spotify.com',
    knownPaths: [
      () => process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Spotify', 'Spotify.exe'),
      () => process.env.APPDATA && path.join(process.env.APPDATA, 'Spotify', 'Spotify.exe'),
      () => process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Spotify', 'Spotify.exe'),
      () => process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Spotify', 'Spotify.exe'),
    ],
    packagePrefixes: ['SpotifyAB.SpotifyMusic'],
  },
];

function runFile(file, args, timeoutMs = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      resolve(error ? '' : String(stdout || ''));
    });
  });
}

function exists(p) {
  if (!p) return false;
  try { return fs.existsSync(p); } catch { return false; }
}

// Windows Store (MSIX) copies live under LocalAppData\Packages\<name>_...\App.
function findPackageExe(prefixes, exeNames) {
  const base = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Packages');
  if (!base || !prefixes.length) return null;
  let dirs = [];
  try { dirs = fs.readdirSync(base); } catch { return null; }
  for (const dir of dirs) {
    if (!prefixes.some((prefix) => dir.toLowerCase().startsWith(prefix.toLowerCase()))) continue;
    for (const exeName of exeNames) {
      const candidate = path.join(base, dir, 'App', exeName);
      if (exists(candidate)) return candidate;
    }
  }
  return null;
}

// Read the uninstall list with reg.exe. Fast and quiet; any failure
// just leaves the path checks and shortcut checks to do the work.
async function registryEntries() {
  const roots = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  ];
  const entries = [];
  for (const root of roots) {
    const out = await runFile('reg.exe', ['query', root, '/s', '/v', 'DisplayName'], 6000);
    let current = null;
    for (const rawLine of out.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (/^HKEY_/i.test(line)) {
        if (current) entries.push(current);
        current = { key: line, name: '' };
        continue;
      }
      const m = line.match(/^DisplayName\s+REG_SZ\s+(.+)$/i);
      if (m && current) current.name = m[1].trim();
    }
    if (current) entries.push(current);
  }
  // Second pass for icon / location values of matching entries only.
  for (const entry of entries) {
    if (!entry.name) continue;
    const lower = entry.name.toLowerCase();
    if (!MUSIC_APPS.some((spec) => spec.match.some((needle) => lower.includes(needle)))) continue;
    const out = await runFile('reg.exe', ['query', entry.key], 4000);
    for (const rawLine of out.split(/\r?\n/)) {
      const line = rawLine.trim();
      let m = line.match(/^DisplayIcon\s+REG_SZ\s+(.+)$/i);
      if (m) entry.icon = m[1].trim().replace(/,\s*-?\d+\s*$/, '');
      m = line.match(/^InstallLocation\s+REG_SZ\s+(.+)$/i);
      if (m) entry.location = m[1].trim();
    }
  }
  return entries.filter((entry) => entry.name);
}

function shortcutMatches() {
  const roots = [];
  if (process.env.APPDATA) roots.push(path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  if (process.env.ProgramData) roots.push(path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  const found = new Map();
  const walk = (dir) => {
    let items = [];
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const item of items) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.isFile() && item.name.toLowerCase().endsWith('.lnk')) {
        const lower = item.name.toLowerCase();
        for (const spec of MUSIC_APPS) {
          if (spec.match.some((needle) => lower.includes(needle)) && !found.has(spec.id)) {
            found.set(spec.id, full);
          }
        }
      }
    }
  };
  roots.forEach(walk);
  return found;
}

async function runningProcessNames() {
  const out = await runFile('tasklist.exe', ['/fo', 'csv', '/nh'], 6000);
  const names = new Set();
  for (const line of out.split(/\r?\n/)) {
    const m = line.trim().match(/^"([^"]+)"/);
    if (m) names.add(m[1].toLowerCase().replace(/\.exe$/, ''));
  }
  return names;
}

async function iconDataUrl(exePath) {
  if (!exePath) return null;
  try {
    const image = await app.getFileIcon(exePath, { size: 64 });
    if (image && !image.isEmpty()) return image.toDataURL();
  } catch { /* renderer uses a letter tile instead */ }
  return null;
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function powershell(script, timeoutMs = 10000) {
  const out = await runFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    timeoutMs,
  );
  return out;
}

export async function detectMusicApps() {
  const [entries, shortcuts] = await Promise.all([registryEntries(), Promise.resolve(shortcutMatches())]);
  const running = await runningProcessNames();
  const results = [];
  for (const spec of MUSIC_APPS) {
    let exePath = null;
    for (const make of spec.knownPaths) {
      const candidate = make();
      if (candidate && exists(candidate)) { exePath = candidate; break; }
    }
    if (!exePath) exePath = findPackageExe(spec.packagePrefixes, spec.exeNames);

    const lowerEntries = entries.filter((entry) =>
      spec.match.some((needle) => entry.name.toLowerCase().includes(needle)));
    const regEntry = lowerEntries[0] || null;
    if (!exePath && regEntry) {
      const iconPath = regEntry.icon && exists(regEntry.icon) ? regEntry.icon : null;
      if (iconPath) exePath = iconPath;
      if (!exePath && regEntry.location) {
        for (const exeName of spec.exeNames) {
          const candidate = path.join(regEntry.location, exeName);
          if (exists(candidate)) { exePath = candidate; break; }
        }
      }
    }
    const shortcut = shortcuts.get(spec.id) || null;
    const found = Boolean(exePath || regEntry || shortcut);
    if (!found) continue;
    const iconSource = exePath || (regEntry && regEntry.icon && exists(regEntry.icon) ? regEntry.icon : null);
    results.push({
      id: spec.id,
      name: spec.name,
      webUrl: spec.webUrl,
      exePath,
      shortcutPath: exePath ? null : shortcut,
      icon: await iconDataUrl(iconSource),
      running: spec.processNames.some((name) => running.has(name.toLowerCase())),
    });
  }
  return results;
}

export async function refreshRunningState(apps) {
  if (!apps || !apps.length) return apps || [];
  const running = await runningProcessNames();
  const byId = new Map(MUSIC_APPS.map((spec) => [spec.id, spec]));
  return apps.map((entry) => {
    const spec = byId.get(entry.id);
    return {
      ...entry,
      running: spec ? spec.processNames.some((name) => running.has(name.toLowerCase())) : entry.running,
    };
  });
}

export function findMusicApp(apps, id) {
  return (apps || []).find((entry) => entry.id === id) || null;
}

// Open the app minimized (never maximized, never a second copy).
// If it already runs, bring its window forward instead. The caller
// puts the Dusk window back in front after a fresh open.
export async function launchMusicApp(entry) {
  if (!entry) return { status: 'missing', message: 'That app is not installed.' };
  const spec = MUSIC_APPS.find((item) => item.id === entry.id);
  const runningNow = await refreshRunningState([entry]);
  if (runningNow[0]?.running) {
    const names = (spec?.processNames || []).map(psQuote).join(',');
    await powershell([
      'Add-Type -Namespace DuskWin -Name Win32 -MemberDefinition "[DllImport(""user32.dll"")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport(""user32.dll"")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);"',
      `$p = Get-Process -ErrorAction SilentlyContinue | Where-Object { @(${names}) -contains $_.ProcessName -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1`,
      'if ($p) { [void][DuskWin.Win32]::ShowWindow($p.MainWindowHandle, 9); [void][DuskWin.Win32]::SetForegroundWindow($p.MainWindowHandle) }',
    ].join('; '));
    return { status: 'focused', message: `${entry.name} is already open.` };
  }
  const target = entry.exePath || entry.shortcutPath;
  if (!target) return { status: 'missing', message: `Dusk found ${entry.name} but not its program file.` };
  await powershell(`Start-Process -FilePath ${psQuote(target)} -WindowStyle Minimized`);
  // Some apps (Spotify) ignore the minimized start flag and show
  // their window anyway. Catch the new window a few times and
  // minimize it, so it never sits on top of Dusk. Best effort only.
  const names = (spec?.processNames || []).map(psQuote).join(',');
  if (names) {
    await powershell([
      'Add-Type -Namespace DuskWin2 -Name Win322 -MemberDefinition "[DllImport(""user32.dll"")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);"',
      `$deadline = (Get-Date).AddSeconds(4)`,
      'while ((Get-Date) -lt $deadline) {',
      `  $p = Get-Process -ErrorAction SilentlyContinue | Where-Object { @(${names}) -contains $_.ProcessName -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1`,
      '  if ($p) { [void][DuskWin2.Win322]::ShowWindow($p.MainWindowHandle, 6); break }',
      '  Start-Sleep -Milliseconds 200',
      '}',
    ].join('; '), 8000).catch(() => {});
  }
  return { status: 'opened', message: `${entry.name} opened minimized.` };
}

// One safe system media key (play / pause toggle). Windows routes
// it to the active media session, so it can also reach a playing
// web page. That is the normal Windows behaviour for media keys.
export async function sendMediaToggle() {
  await powershell([
    'Add-Type -Namespace DuskKeys -Name Keys -MemberDefinition "[DllImport(""user32.dll"")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);"',
    '[DuskKeys.Keys]::keybd_event(0xB3, 0, 0, [UIntPtr]::Zero)',
    'Start-Sleep -Milliseconds 70',
    '[DuskKeys.Keys]::keybd_event(0xB3, 0, 2, [UIntPtr]::Zero)',
  ].join('; '), 12000);
  return { status: 'sent', message: 'Play / pause sent.' };
}

// Next track media key.
export async function sendMediaNext() {
  await powershell([
    'Add-Type -Namespace DuskKeys -Name Keys -MemberDefinition "[DllImport(""user32.dll"")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);"',
    '[DuskKeys.Keys]::keybd_event(0xB0, 0, 0, [UIntPtr]::Zero)',
    '[DuskKeys.Keys]::keybd_event(0xB0, 0, 2, [UIntPtr]::Zero)',
  ].join("; "), 5000);
  return { status: "sent", message: "Next song sent." };
}

export { MUSIC_APPS };
