import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const COLORS = ['#B9A3FF', '#8ADDD2', '#FFB38A', '#A8D58A', '#F29AC8', '#8CB8FF'];

/**
 * Picker state. Lives in profiles.json next to the profile list:
 * - showOnStartup: true → the picker opens at every launch.
 *   false → the last opened profile opens straight away.
 * - lastProfileId: the most recently opened profile.
 * Kept in the registry file (not per-profile settings) because the
 * picker runs before any profile is chosen.
 */
export class ProfileService {
  constructor(userDataPath) {
    this.userDataPath = userDataPath;
    this.dir = path.join(userDataPath, 'profiles');
    this.registryFile = path.join(userDataPath, 'profiles.json');
    fs.mkdirSync(this.dir, { recursive: true });
    this.raw = this.read();
    this.profiles = Array.isArray(this.raw.profiles) ? this.raw.profiles : (Array.isArray(this.raw) ? this.raw : []);
    this.showOnStartup = typeof this.raw.showOnStartup === 'boolean' ? this.raw.showOnStartup : true;
    this.lastProfileId = typeof this.raw.lastProfileId === 'string' ? this.raw.lastProfileId : null;
    if (!this.profiles.length) {
      this.profiles = [
        {
          id: 'default',
          name: 'Personal',
          color: COLORS[0],
          createdAt: Date.now(),
        },
      ];
      this.write();
    } else {
      // Make sure the new fields exist on disk for older registries.
      this.write();
    }
  }

  read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.registryFile, 'utf8'));
      if (Array.isArray(parsed)) return { profiles: parsed };
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  write() {
    const payload = {
      profiles: this.profiles,
      showOnStartup: this.showOnStartup,
      lastProfileId: this.lastProfileId,
    };
    fs.writeFileSync(this.registryFile, JSON.stringify(payload, null, 2), 'utf8');
  }

  /** Picker data for the startup screen. */
  pickerState() {
    return {
      profiles: this.list(),
      showOnStartup: this.showOnStartup,
      lastProfileId: this.lastProfileId,
    };
  }

  setShowOnStartup(value) {
    this.showOnStartup = Boolean(value);
    this.write();
    return this.showOnStartup;
  }

  /** Remember the profile that just opened, so "off" opens it again. */
  markOpened(profileId) {
    if (!profileId || profileId === 'guest') return;
    this.lastProfileId = profileId;
    this.write();
  }

  /** The profile to open straight away when the picker is off. */
  startupProfileId() {
    if (this.lastProfileId && this.profiles.some((p) => p.id === this.lastProfileId)) {
      return this.lastProfileId;
    }
    return 'default';
  }

  list() {
    return this.profiles.map((profile) => ({ ...profile }));
  }

  get(profileId) {
    return this.profiles.find((profile) => profile.id === profileId) || this.profiles[0];
  }

  create(name, extras = {}) {
    const profile = {
      id: `profile-${crypto.randomUUID()}`,
      name: String(name || 'New profile').slice(0, 60),
      color: extras.color || COLORS[this.profiles.length % COLORS.length],
      avatar: typeof extras.avatar === 'string' ? extras.avatar.slice(0, 500) : '',
      account: typeof extras.account === 'string' ? extras.account.slice(0, 120) : '',
      createdAt: Date.now(),
    };
    this.profiles.push(profile);
    fs.mkdirSync(path.join(this.dir, profile.id), { recursive: true });
    this.write();
    return { ...profile };
  }

  rename(profileId, name) {
    const profile = this.profiles.find((item) => item.id === profileId);
    if (!profile) return null;
    profile.name = String(name || profile.name).slice(0, 60);
    this.write();
    return { ...profile };
  }

  /** Change the avatar: a colour letter tile, or a picture path/URL. */
  setAvatar(profileId, avatar) {
    const profile = this.profiles.find((item) => item.id === profileId);
    if (!profile) return null;
    profile.avatar = typeof avatar === 'string' ? avatar.slice(0, 500) : '';
    this.write();
    return { ...profile };
  }

  /** Optional linked account note (Gmail or any account). Dusk never
   *  signs in for the user; this is only a label on the profile. */
  setAccount(profileId, account) {
    const profile = this.profiles.find((item) => item.id === profileId);
    if (!profile) return null;
    profile.account = typeof account === 'string' ? account.slice(0, 120) : '';
    this.write();
    return { ...profile };
  }

  setAccountVerified(profileId, verified, type = '') {
    const profile = this.profiles.find((item) => item.id === profileId);
    if (!profile) return null;
    profile.accountVerified = Boolean(verified);
    if (type) profile.accountType = String(type).slice(0, 20);
    this.write();
    return { ...profile };
  }

  async remove(profileId) {
    if (profileId === 'default') throw new Error('The default profile cannot be deleted.');
    const profile = this.profiles.find((item) => item.id === profileId);
    if (!profile) return;
    this.profiles = this.profiles.filter((item) => item.id !== profileId);
    this.write();
    await fs.promises.rm(path.join(this.dir, profileId), { recursive: true, force: true });
  }
}
