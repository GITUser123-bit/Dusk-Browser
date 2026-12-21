import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import nodemailer from 'nodemailer';
import { buildVerificationEmail } from '../../dusk-mail-server/template.js';

const pendingEmailCodes = new Map(); // email -> { code, expires }
export const DEFAULT_SENDER_EMAIL = 'duskbrowser@gmail.com';
// Trusted Dusk mail server (Google Apps Script web app on duskbrowser@gmail.com).
// Set this to the deployed web app URL (ends with /exec). While it is empty the
// app falls back to sending directly from this PC.
export const DEFAULT_MAIL_SERVER_URL =
  'https://script.google.com/macros/s/AKfycbwPr4_MLUhSisignxxiOo5Ljs9eziROsBDaLHeo13ikAkr2eBPBa6bdDPTKBHjuaoz5Bg/exec';
export const MAIL_SERVER_KEY = 'dusk-verify-2026';
const EMAIL_LOGO_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dusk-mail-server', 'logo.png');

// Dusk sends codes from one fixed mailbox. The app password is saved once (encrypted
// with safeStorage) in any profile's settings.json. Scan all profiles to find it.
export function readMailSettings(userDataPath, safeStorage, defaultSender = DEFAULT_SENDER_EMAIL) {
  const profilesDir = path.join(userDataPath, 'profiles');
  const files = [path.join(profilesDir, 'default', 'settings.json')];
  try {
    for (const entry of fs.readdirSync(profilesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(profilesDir, entry.name, 'settings.json');
      if (!files.includes(file)) files.push(file);
    }
  } catch {}
  let serverUrl = '';
  for (const settingsPath of files) {
    try {
      const data = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      const mail = data?.mail || {};
      const senderEmail = String(mail.senderEmail || '').trim() || defaultSender;
      const profileServer = String(mail.serverUrl || '').trim();
      if (profileServer && !serverUrl) serverUrl = profileServer;
      let appPassword = mail.appPassword || '';
      if (!appPassword) continue;
      try {
        if (safeStorage?.isEncryptionAvailable() && /^[A-Za-z0-9+/=]+$/.test(appPassword) && appPassword.length > 40) {
          appPassword = safeStorage.decryptString(Buffer.from(appPassword, 'base64'));
        }
      } catch {}
      return { senderEmail, appPassword, serverUrl: profileServer || serverUrl };
    } catch {}
  }
  return { senderEmail: defaultSender, appPassword: '', serverUrl };
}

export function mailServerUrl(userDataPath) {
  const fromEnv = String(process.env.DUSK_MAIL_SERVER_URL || '').trim();
  if (fromEnv) return fromEnv;
  if (DEFAULT_MAIL_SERVER_URL) return DEFAULT_MAIL_SERVER_URL;
  if (userDataPath) {
    try {
      return readMailSettings(userDataPath, null).serverUrl || '';
    } catch {}
  }
  return '';
}

async function postMailServer(serverUrl, payload) {
  let response;
  try {
    response = await fetch(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, key: MAIL_SERVER_KEY }),
      redirect: 'follow',
    });
  } catch {
    throw new Error('Could not reach the Dusk mail server. Check your internet connection and try again.');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {}
  if (!data || typeof data !== 'object') {
    throw new Error('The Dusk mail server did not answer. Try again in a moment.');
  }
  return data;
}

export async function requestEmailCode(serverUrl, email) {
  const data = await postMailServer(serverUrl, { action: 'send', email });
  if (!data.ok) throw new Error(data.error || 'Could not send the code. Try again in a moment.');
  return data;
}

export async function checkEmailCode(serverUrl, email, code) {
  const data = await postMailServer(serverUrl, { action: 'verify', email, code });
  if (!data.ok) throw new Error(data.error || 'That code did not match or has expired.');
  return data;
}

export function isGoogleEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return e.endsWith('@gmail.com') || e.endsWith('@googlemail.com');
}

export function generateTotpSecret() {
  const buf = crypto.randomBytes(20);
  return base32Encode(buf);
}

export function base32Encode(buf) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of buf) bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    out += alphabet[parseInt(bits.slice(i, i + 5), 2)];
  }
  // pad
  while (out.length % 8 !== 0) out += '=';
  return out.replace(/=+$/, '');
}

export function base32Decode(str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(str || '').toUpperCase().replace(/=+$/, '').replace(/\s/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function totpCode(secret, time = Date.now(), step = 30, digits = 6) {
  const key = base32Decode(secret);
  const counter = Math.floor(time / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const code = binary % 10 ** digits;
  return String(code).padStart(digits, '0');
}

export function verifyTotp(secret, code, skewSteps = 1) {
  const now = Date.now();
  const clean = String(code || '').trim();
  if (!/^\d{6}$/.test(clean)) return false;
  for (let i = -skewSteps; i <= skewSteps; i++) {
    const t = now + i * 30 * 1000;
    if (totpCode(secret, t) === clean) return true;
  }
  return false;
}

export function generateEmailCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function storeEmailCode(email, code, ttlMs = 10 * 60 * 1000) {
  pendingEmailCodes.set(String(email).toLowerCase(), { code, expires: Date.now() + ttlMs });
}

export function verifyEmailCode(email, code) {
  const entry = pendingEmailCodes.get(String(email).toLowerCase());
  if (!entry) return false;
  if (Date.now() > entry.expires) {
    pendingEmailCodes.delete(String(email).toLowerCase());
    return false;
  }
  if (entry.code !== String(code).trim()) return false;
  pendingEmailCodes.delete(String(email).toLowerCase());
  return true;
}

export async function buildTotpQrDataUrl(email, secret) {
  const issuer = 'Dusk Browser';
  const label = `${issuer}:${email}`;
  const otpauth = `otpauth://totp/${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  return QRCode.toDataURL(otpauth, { width: 220, margin: 1 });
}

export function smtpSettingsFor(email) {
  const domain = String(email || '').split('@')[1]?.toLowerCase() || '';
  if (domain === 'gmail.com' || domain === 'googlemail.com') return { host: 'smtp.gmail.com', port: 587, secure: false };
  if (domain === 'outlook.com' || domain === 'hotmail.com' || domain === 'live.com') return { host: 'smtp.office365.com', port: 587, secure: false };
  if (domain === 'yahoo.com') return { host: 'smtp.mail.yahoo.com', port: 465, secure: true };
  return { host: `smtp.${domain}`, port: 587, secure: false };
}

export async function sendEmailCodeMail({ to, code, smtp }) {
  if (!smtp || !smtp.senderEmail || !smtp.appPassword) {
    throw new Error('The Dusk sender mailbox is not set up yet. Verification codes cannot be sent right now.');
  }
  const inferred = smtpSettingsFor(smtp.senderEmail);
  const transporter = nodemailer.createTransport({
    host: smtp.host || inferred.host,
    port: smtp.port || inferred.port,
    secure: smtp.secure ?? inferred.secure,
    auth: { user: smtp.senderEmail, pass: smtp.appPassword },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
  let logo = '';
  try { logo = fs.readFileSync(EMAIL_LOGO_PATH).toString('base64'); } catch {}
  const mail = buildVerificationEmail({ code, minutes: 10 });
  try {
    return await transporter.sendMail({
      from: { name: 'Dusk Browser', address: smtp.senderEmail },
      to,
      replyTo: smtp.senderEmail,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: {
        'List-Unsubscribe': `<mailto:${smtp.senderEmail}?subject=unsubscribe>`,
        'X-Auto-Response-Suppress': 'All',
      },
      attachments: logo
        ? [{ filename: 'dusk-logo.png', content: logo, encoding: 'base64', contentType: 'image/png', cid: 'dusklogo', disposition: 'inline' }]
        : [],
    });
  } catch (error) {
    const detail = error && error.message ? ' ' + error.message : '';
    throw new Error('Could not send the code. The Dusk sender mailbox may be offline.' + detail);
  }
}
