import fs from 'node:fs';
import crypto from 'node:crypto';
import { safeStorage } from 'electron';

function normalizeOrigin(value) {
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}

export class PasswordManager {
  constructor(store) {
    this.store = store;
    this.file = store.passwordFile;
    this.entries = this.load();
  }

  available() {
    return safeStorage.isEncryptionAvailable();
  }

  load() {
    if (!fs.existsSync(this.file)) return [];
    try {
      const encrypted = fs.readFileSync(this.file);
      const json = safeStorage.decryptString(encrypted);
      return JSON.parse(json);
    } catch (error) {
      console.error('[passwords] Could not read encrypted vault:', error.message);
      return [];
    }
  }

  persist() {
    if (!this.available()) {
      throw new Error('Operating-system encrypted storage is not available on this device.');
    }
    const encrypted = safeStorage.encryptString(JSON.stringify(this.entries));
    fs.mkdirSync(this.store.dir, { recursive: true });
    fs.writeFileSync(this.file, encrypted, { mode: 0o600 });
  }

  list() {
    return this.entries.map(({ password, ...entry }) => ({ ...entry }));
  }

  count() {
    return this.entries.length;
  }

  add(data) {
    const origin = normalizeOrigin(data.origin);
    if (!origin) throw new Error('Enter a valid website address.');
    if (!data.username || !data.password) throw new Error('A username and password are required.');
    const existing = this.entries.find(
      (entry) => entry.origin === origin && entry.username === data.username,
    );
    if (existing) {
      existing.password = String(data.password);
      existing.label = String(data.label || existing.label || origin);
      existing.updatedAt = Date.now();
      this.persist();
      return this.list().find((entry) => entry.id === existing.id);
    }
    const entry = {
      id: crypto.randomUUID(),
      origin,
      label: String(data.label || origin).slice(0, 120),
      username: String(data.username).slice(0, 300),
      password: String(data.password).slice(0, 2000),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.entries.push(entry);
    this.persist();
    return this.list().find((item) => item.id === entry.id);
  }

  update(entryId, data) {
    const entry = this.entries.find((item) => item.id === entryId);
    if (!entry) return null;
    if (data.username) entry.username = String(data.username).slice(0, 300);
    if (data.password) entry.password = String(data.password).slice(0, 2000);
    if (data.label) entry.label = String(data.label).slice(0, 120);
    if (data.origin) {
      const origin = normalizeOrigin(data.origin);
      if (!origin) throw new Error('Enter a valid website address.');
      entry.origin = origin;
    }
    entry.updatedAt = Date.now();
    this.persist();
    return this.list().find((item) => item.id === entry.id);
  }

  remove(entryId) {
    this.entries = this.entries.filter((entry) => entry.id !== entryId);
    this.persist();
  }

  clear() {
    this.entries = [];
    if (fs.existsSync(this.file)) fs.rmSync(this.file, { force: true });
  }

  reveal(entryId) {
    const entry = this.entries.find((item) => item.id === entryId);
    return entry ? entry.password : null;
  }

  forOrigin(url) {
    const origin = normalizeOrigin(url);
    return this.entries.filter((entry) => entry.origin === origin);
  }
}
