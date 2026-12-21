// Owner-only setup for the Dusk sender mailbox (duskbrowser@gmail.com).
// Run from the project folder:
//   npx electron set-sender-password.mjs "Google App Password"
// The password is encrypted with Windows secure storage (safeStorage) and saved in
// %APPDATA%\Dusk Browser\profiles\default\settings.json (and any other profile that
// already has a saved password is cleared, so only this one is used).
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const overrideIndex = process.argv.indexOf('--settings');
const overridePath = overrideIndex > -1 ? process.argv[overrideIndex + 1] : '';
const password = String(args[0] || '').replace(/\s+/g, '');

async function run() {
  if (!password) {
    console.log('Usage: npx electron set-sender-password.mjs "Google App Password for duskbrowser@gmail.com"');
    return;
  }
  if (!safeStorage.isEncryptionAvailable()) {
    console.log('Windows secure storage is not available. Nothing changed.');
    return;
  }
  const userData = path.join(app.getPath('appData'), 'Dusk Browser');
  const settingsPath = overridePath || path.join(userData, 'profiles', 'default', 'settings.json');
  const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  settings.mail = {
    senderEmail: 'duskbrowser@gmail.com',
    appPassword: safeStorage.encryptString(password).toString('base64'),
  };
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  console.log(`Saved the app password (${password.length} characters) for duskbrowser@gmail.com.`);
  if (!overridePath) {
    const profilesDir = path.join(userData, 'profiles');
    try {
      for (const entry of fs.readdirSync(profilesDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === 'default') continue;
        const file = path.join(profilesDir, entry.name, 'settings.json');
        if (!fs.existsSync(file)) continue;
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!data.mail) continue;
        data.mail = { senderEmail: 'duskbrowser@gmail.com', appPassword: '' };
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
      }
    } catch {}
  }
}

app.whenReady().then(run).catch((error) => {
  console.error('Failed:', error && error.message);
}).finally(() => {
  setTimeout(() => app.quit(), 100);
});
