import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FileUp,
  FolderOpen,
  Gauge,
  Import as ImportIcon,
  Globe2,
  KeyRound,
  Layout,
  Monitor,
  Moon,
  Music,
  Palette,
  Pencil,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  BrowserState,
  DownloadItem,
  ExtensionInfo,
  MusicApp,
  PasswordEntry,
  PerformanceSnapshot,
  Profile,
  Settings as SettingsType,
  Theme,
} from '../types';
import { invoke } from '../lib/api';
import {
  DEFAULT_DUSK_THEME,
  THEME_PRESETS,
  hexToRgb,
  isHex,
  normalizeHex,
  rgbToHex,
  shade,
} from '../lib/theme';
import { formatBytes, hostFromUrl, plural } from '../lib/format';
import { Logo } from '../components/Logo';
import { ImportPanel } from './ImportPanel';
import { Badge, Select, TextInput, Toggle } from '../components/ui';

type SectionId =
  | 'general'
  | 'appearance'
  | 'privacy'
  | 'performance'
  | 'downloads'
  | 'extensions'
  | 'passwords'
  | 'profiles'
  | 'shortcuts'
  | 'import'
  | 'advanced';

type Props = {
  settings: SettingsType;
  state: BrowserState;
  profiles: Profile[];
  extensions: ExtensionInfo[];
  downloads: DownloadItem[];
  versions: { app: string; chrome: string; electron: string; node: string };
  url: string;
  reloadToken?: number;
  onUpdate: (patch: Record<string, unknown>) => void;
  onPrivacy: () => void;
  onDownloads: () => void;
  onExtensions: (extensions: ExtensionInfo[]) => void;
  onProfiles: (profiles: Profile[]) => void;
  onBookmarksRefresh: () => Promise<void> | void;
  onDataRefresh: () => Promise<void> | void;
};

const SECTIONS: { id: SectionId; label: string; icon: React.ElementType; keywords: string }[] = [
  { id: 'general', label: 'General', icon: Settings, keywords: 'startup homepage search engine language import bookmarks' },
  { id: 'appearance', label: 'Appearance', icon: Palette, keywords: 'theme color dark light system font tabs layout toolbar radius sidebar new tab background' },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck, keywords: 'tracking cookies permissions https popups suggestions safe browsing data' },
  { id: 'performance', label: 'Performance', icon: Gauge, keywords: 'memory cpu tab suspension hardware acceleration background processes' },
  { id: 'downloads', label: 'Downloads', icon: Download, keywords: 'folder save notifications files' },
  { id: 'extensions', label: 'Extensions', icon: Puzzle, keywords: 'unpacked chrome web store permissions' },
  { id: 'passwords', label: 'Passwords', icon: KeyRound, keywords: 'vault autofill credentials encryption dpapi' },
  { id: 'profiles', label: 'Profiles', icon: Users, keywords: 'profile local person window' },
  { id: 'import', label: 'Import', icon: ImportIcon, keywords: 'import chrome edge firefox brave opera bookmarks history passwords bring' },
  { id: 'shortcuts', label: 'Shortcuts', icon: SlidersHorizontal, keywords: 'keyboard keys hotkeys' },
  { id: 'advanced', label: 'Advanced', icon: SlidersHorizontal, keywords: 'backup reset about update developer external services default browser' },
];

const SHORTCUTS = [
  ['Ctrl + T', 'New tab'],
  ['Ctrl + W', 'Close tab'],
  ['Ctrl + Shift + T', 'Reopen closed tab'],
  ['Ctrl + L', 'Focus address bar'],
  ['Ctrl + R', 'Reload page'],
  ['Ctrl + D', 'Bookmark page'],
  ['Ctrl + H', 'History'],
  ['Ctrl + J', 'Downloads'],
  ['Ctrl + Shift + N', 'Private window'],
  ['Ctrl + Tab', 'Next tab'],
  ['Ctrl + Shift + Tab', 'Previous tab'],
  ['Alt + Left', 'Back'],
  ['Alt + Right', 'Forward'],
  ['F11', 'Fullscreen'],
  ['F12', 'Developer tools'],
];

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  value = value || '#000000';
  const [hex, setHex] = useState(value);
  const rgb = hexToRgb(value);

  useEffect(() => setHex(value), [value]);

  const commitHex = (text: string) => {
    const normalized = normalizeHex(text);
    if (normalized) onChange(normalized);
    else setHex(value);
  };

  return (
    <div className="color-field">
      <span className="color-field-label">{label}</span>
      <div className="color-line">
        <label className="color-swatch" style={{ background: value }} aria-label={`Choose ${label}`}>
          <input type="color" value={value} onChange={(event) => onChange(event.target.value.toUpperCase())} />
        </label>
        <input
          className="color-hex"
          value={hex}
          onChange={(event) => setHex(event.target.value)}
          onBlur={() => commitHex(hex)}
          onKeyDown={(event) => event.key === 'Enter' && commitHex(hex)}
          aria-label={`${label} HEX`}
        />
        <input
          className="color-rgb"
          value={`${rgb.r}, ${rgb.g}, ${rgb.b}`}
          onChange={(event) => {
            const parts = event.target.value.split(',').map((part) => Number(part.trim()));
            if (parts.length === 3 && parts.every((part) => Number.isFinite(part) && part >= 0 && part <= 255)) {
              onChange(rgbToHex(parts[0], parts[1], parts[2]));
            }
          }}
          aria-label={`${label} RGB`}
        />
      </div>
    </div>
  );
}

function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="settings-heading">
      <h2>{title}</h2>
      {subtitle && <p>{subtitle}</p>}
    </header>
  );
}

function Row({
  title,
  description,
  children,
  stacked = false,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  stacked?: boolean;
}) {
  return (
    <div className={`setting-row ${stacked ? 'is-stacked' : ''}`}>
      <div className="setting-copy">
        <strong>{title}</strong>
        {description && <span>{description}</span>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function Card({ title, description, icon: Icon, children }: { title: string; description?: string; icon?: React.ElementType; children: React.ReactNode }) {
  return (
    <section className="settings-card">
      <header className="card-heading">
        <div>
          <h3>{title}</h3>
          {description && <p>{description}</p>}
        </div>
        {Icon && <Icon size={18} />}
      </header>
      <div className="card-body">{children}</div>
    </section>
  );
}

export function SettingsPanel({
  settings,
  state,
  profiles: initialProfiles,
  extensions: initialExtensions,
  downloads,
  versions,
  url,
  reloadToken = 0,
  onUpdate,
  onPrivacy,
  onDownloads,
  onExtensions,
  onProfiles,
  onBookmarksRefresh,
  onDataRefresh,
}: Props) {
  const sectionFromUrl = (): SectionId => {
    const match = /^dusk:\/\/settings\/(\w+)/i.exec(url || '');
    const found = match?.[1]?.toLowerCase() || '';
    if (found === 'security') return 'general';
    return SECTIONS.some((item) => item.id === found) ? (found as SectionId) : 'general';
  };
  const [section, setSectionState] = useState<SectionId>(sectionFromUrl);
  const setSection = (next: SectionId) => {
    setSectionState(next);
    const target = next === 'general' ? 'dusk://settings' : `dusk://settings/${next}`;
    if (target !== url) invoke('tabs:open-settings', { section: next }).catch(() => {});
  };
  const [search, setSearch] = useState('');
  const [profiles, setProfiles] = useState(initialProfiles);
  const [extensions, setExtensions] = useState(initialExtensions);
  const [performance, setPerformance] = useState<PerformanceSnapshot | null>(null);
  const [passwordState, setPasswordState] = useState<{ available: boolean; entries: PasswordEntry[] }>({
    available: false,
    entries: [],
  });
  const [passwordSearch, setPasswordSearch] = useState('');
  const [passwordModal, setPasswordModal] = useState<'add' | 'edit' | null>(null);
  const [passwordDraft, setPasswordDraft] = useState({ id: '', origin: '', label: '', username: '', password: '' });
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [profileName, setProfileName] = useState('');
  const [musicAppsList, setMusicAppsList] = useState<MusicApp[] | null>(null);
  const [musicChecking, setMusicChecking] = useState(false);
  const [musicNote, setMusicNote] = useState('');
  const [message, setMessage] = useState('');
  const [engineDraft, setEngineDraft] = useState({ name: '', searchUrl: '' });
  const [customEngineOpen, setCustomEngineOpen] = useState(false);
  const themeFileRef = useRef<HTMLInputElement>(null);
  const newTabFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSectionState(sectionFromUrl());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    if (reloadToken > 0) setSectionState(sectionFromUrl());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadToken]);

  useEffect(() => {
    setExtensions(initialExtensions);
  }, [initialExtensions]);

  useEffect(() => {
    setProfiles(initialProfiles);
  }, [initialProfiles]);

  useEffect(() => {
    if (section === 'passwords') {
      invoke<{ available: boolean; entries: PasswordEntry[] }>('passwords:list').then(setPasswordState).catch(() => {});
    }
    if (section === 'performance' || section === 'advanced') {
      invoke<PerformanceSnapshot>('performance:snapshot').then(setPerformance).catch(() => {});
    }
    if (section === 'extensions') {
      invoke<ExtensionInfo[]>('extensions:list').then(setExtensions).catch(() => {});
    }
    if (section === 'appearance') {
      invoke<MusicApp[]>('music-apps:get').then((items) => setMusicAppsList(Array.isArray(items) ? items : [])).catch(() => setMusicAppsList([]));
    }
  }, [section]);

  const setAppearance = (patch: Record<string, unknown>) => onUpdate({ appearance: patch });
  const setGeneral = (patch: Record<string, unknown>) => onUpdate({ general: patch });
  const setPrivacy = (patch: Record<string, unknown>) => onUpdate({ privacy: patch });
  const setPerformanceSettings = (patch: Record<string, unknown>) => onUpdate({ performance: patch });
  const setDownloadSettings = (patch: Record<string, unknown>) => onUpdate({ downloads: patch });
  const setNewTab = (patch: Record<string, unknown>) => setAppearance({ newTab: patch });

  const themes = (settings.appearance.themes.length ? settings.appearance.themes : [DEFAULT_DUSK_THEME]).map((t) => ({ ...DEFAULT_DUSK_THEME, ...t }));
  const themeIndex = Math.min(settings.appearance.themeSlot, themes.length - 1);
  const theme = themes[themeIndex];

  const updateTheme = (patch: Partial<Theme>) => {
    const next = themes.map((item, index) => (index === themeIndex ? { ...item, ...patch } : item));
    setAppearance({ themes: next, themeSlot: themeIndex });
  };

  const applyPreset = (preset: (typeof THEME_PRESETS)[number]) => {
    updateTheme({
      background: preset.background,
      surface: preset.surface,
      toolbar: shade(preset.surface, 5),
      tab: shade(preset.background, 5),
      tabActive: shade(preset.surface, 16),
      tabInactive: shade(preset.background, 5),
      address: shade(preset.surface, 12),
      addressText: '#F2F2F2',
      button: shade(preset.surface, 26),
      buttonText: '#F2F2F2',
      danger: '#FF8D85',
      success: '#8FD6A5',
      card: shade(preset.surface, 16),
      elevated: shade(preset.surface, 26),
      hover: shade(preset.surface, 22),
      selected: shade(preset.surface, 30),
      border: shade(preset.surface, 34),
      accent: preset.accent,
    });
  };

  const duplicateTheme = () => {
    const nextSlot = (themeIndex + 1) % Math.max(3, themes.length);
    const next = [...themes];
    next[nextSlot] = { ...theme, id: `${theme.id}-copy-${Date.now()}`, name: `${theme.name} copy` };
    setAppearance({ themes: next, themeSlot: nextSlot });
  };

  const resetTheme = () => {
    updateTheme({ ...DEFAULT_DUSK_THEME, id: theme.id, name: theme.name });
  };

  // Default button: puts colours back to the default for the current
  // mode. Light and System-following colours are made by the app, so
  // resetting there means restoring the stored slot to the Dusk
  // default and staying in the mode. The palettes stay hidden outside
  // Custom mode (Rajni's rule); the mode's own colours rule there.
  const mode = settings.appearance.mode;
  const resetModeDefaults = () => {
    resetTheme();
  };

  const chooseBackground = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setMessage('Choose an image smaller than 8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setNewTab({ background: String(reader.result || '') });
    reader.readAsDataURL(file);
  };

  const addCustomEngine = () => {
    if (!engineDraft.name.trim() || !engineDraft.searchUrl.includes('{query}')) return;
    const engine = {
      id: `custom-${Date.now()}`,
      name: engineDraft.name.trim(),
      searchUrl: engineDraft.searchUrl.trim(),
      suggestUrl: '',
    };
    setGeneral({ customEngines: [...settings.general.customEngines, engine], searchEngine: engine.id });
    setEngineDraft({ name: '', searchUrl: '' });
    setCustomEngineOpen(false);
  };

  const refreshPasswords = async () => {
    const data = await invoke<{ available: boolean; entries: PasswordEntry[] }>('passwords:list');
    setPasswordState(data);
  };

  const savePassword = async () => {
    if (!passwordDraft.origin || !passwordDraft.username || (!passwordDraft.password && passwordModal === 'add')) return;
    if (passwordModal === 'edit') {
      await invoke('passwords:update', { ...passwordDraft });
    } else {
      await invoke('passwords:add', { ...passwordDraft });
    }
    setPasswordModal(null);
    setPasswordDraft({ id: '', origin: '', label: '', username: '', password: '' });
    await refreshPasswords();
  };

  const revealPassword = async (id: string) => {
    if (revealed[id]) {
      setRevealed((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }
    const password = await invoke<string | null>('passwords:reveal', { id }).catch(() => null);
    if (password) setRevealed((current) => ({ ...current, [id]: password }));
  };

  const createProfile = async () => {
    if (!profileName.trim()) return;
    const profile = await invoke<Profile>('profiles:create', { name: profileName.trim() });
    const next = [...profiles, profile];
    setProfiles(next);
    onProfiles(next);
    setProfileName('');
    await invoke('profiles:open', { id: profile.id });
  };

  const renameProfile = async (profile: Profile) => {
    const name = window.prompt('Profile name', profile.name);
    if (!name?.trim()) return;
    const updated = await invoke<Profile>('profiles:rename', { id: profile.id, name: name.trim() });
    const next = profiles.map((item) => (item.id === updated.id ? updated : item));
    setProfiles(next);
    onProfiles(next);
  };

  const deleteProfile = async (profile: Profile) => {
    if (profile.id === 'default' || profile.id === state.profile.id) return;
    if (!window.confirm(`Delete profile “${profile.name}” and all of its local browsing data?`)) return;
    const next = await invoke<Profile[]>('profiles:delete', { id: profile.id });
    setProfiles(next);
    onProfiles(next);
  };

  const chooseDownloadFolder = async () => {
    const directory = await invoke<string | null>('downloads:choose-folder');
    if (directory) setDownloadSettings({ directory });
  };

  const refreshPerformance = () =>
    invoke<PerformanceSnapshot>('performance:snapshot').then(setPerformance).catch(() => {});

  const filteredSections = SECTIONS.filter((item) =>
    (item.label + ' ' + item.keywords).toLowerCase().includes(search.trim().toLowerCase()),
  );

  const visiblePasswords = passwordState.entries.filter((entry) =>
    (entry.origin + entry.label + entry.username).toLowerCase().includes(passwordSearch.toLowerCase()),
  );

  return (
    <div className="settings-page" data-testid="settings-page">
      <header className="settings-page-header">
        <div>
          <h1>Settings</h1>
          <p>Changes apply immediately and are stored in this local profile.</p>
        </div>
        <div className="settings-page-actions">
          <div className="settings-search">
            <Search size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
            />
            {search && (
              <button onClick={() => setSearch('')} aria-label="Clear settings search">
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="settings-page-scroll">
      <div className="settings-layout">
        <nav className="settings-nav">
          {filteredSections.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={`settings-nav-item ${section === item.id ? 'is-active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
                <ChevronRight size={13} />
              </button>
            );
          })}
          {!filteredSections.length && <p className="settings-no-results">No settings match.</p>}
          <div className="settings-nav-note">
            <ShieldCheck size={14} />
            Local profile
            <small>No account needed</small>
          </div>
        </nav>

        <div className="settings-content">
          {message && (
            <p className="inline-message success">
              {message}
              <button onClick={() => setMessage('')} aria-label="Dismiss">
                <X size={13} />
              </button>
            </p>
          )}

          {section === 'general' && (
            <>
              <SectionTitle title="General" subtitle="Startup, search and language." />
              <Card title="Startup and home" icon={Settings}>
                <Row title="On startup" description="Choose what each normal window opens with.">
                  <Select
                      value={settings.general.startupMode}
                      onChange={(value) => setGeneral({ startupMode: value })} label="Open Dusk start"
                    >
                    <option value="newtab">Open Dusk start</option>
                    <option value="continue">Continue where you left off</option>
                    <option value="homepage">Open my homepage</option>
                  </Select>
                </Row>
                <Row title="Homepage" description="Used by the Home button.">
                  <div className="inline-form">
                    <TextInput
                      value={settings.general.homepage}
                      onChange={(event) => setGeneral({ homepage: event.target.value })}
                      placeholder="dusk://newtab"
                    />
                    <button className="mini-button" onClick={() => setGeneral({ homepage: 'dusk://newtab' })}>
                      Start page
                    </button>
                  </div>
                </Row>
              </Card>

              <Card title="Search" description="The address bar and start page use this engine." icon={Search}>
                <Row title="Default search engine">
                  <Select
                      value={settings.general.searchEngine}
                      onChange={(value) => setGeneral({ searchEngine: value })} label="DuckDuckGo"
                    >
                    <option value="duckduckgo">DuckDuckGo</option>
                    <option value="google">Google</option>
                    <option value="bing">Bing</option>
                    <option value="brave">Brave Search</option>
                    <option value="ecosia">Ecosia</option>
                    {settings.general.customEngines.map((engine) => (
                      <option key={engine.id} value={engine.id}>
                        {engine.name}
                      </option>
                    ))}
                  </Select>
                </Row>
                <p className="fine-print">
                  Search engines receive the query you submit and may also receive your IP address. Dusk does not proxy
                  searches.
                </p>
                {settings.general.customEngines.length > 0 && (
                  <div className="custom-engine-list">
                    {settings.general.customEngines.map((engine) => (
                      <div key={engine.id} className="custom-engine-row">
                        <Globe2 size={14} />
                        <span>
                          <strong>{engine.name}</strong>
                          <small>{engine.searchUrl}</small>
                        </span>
                        <button
                          className="icon-button"
                          aria-label="Remove engine"
                          onClick={() =>
                            setGeneral({
                              customEngines: settings.general.customEngines.filter((item) => item.id !== engine.id),
                              searchEngine: settings.general.searchEngine === engine.id ? 'duckduckgo' : settings.general.searchEngine,
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <button className="button secondary" onClick={() => setCustomEngineOpen((open) => !open)}>
                  <Plus size={15} /> Add custom engine
                </button>
                {customEngineOpen && (
                  <div className="inline-engine-form">
                    <TextInput
                      value={engineDraft.name}
                      placeholder="Name"
                      onChange={(event) => setEngineDraft({ ...engineDraft, name: event.target.value })}
                    />
                    <TextInput
                      value={engineDraft.searchUrl}
                      placeholder="https://example.com/search?q={query}"
                      onChange={(event) => setEngineDraft({ ...engineDraft, searchUrl: event.target.value })}
                    />
                    <button className="button primary" onClick={addCustomEngine} disabled={!engineDraft.name || !engineDraft.searchUrl.includes('{query}')}>
                      Add
                    </button>
                  </div>
                )}
              </Card>

              <Card title="Language and imports" icon={Globe2}>
                <Row title="Interface language" description="Dusk currently ships with an English interface.">
                  <Select value="en-US" onChange={() => undefined} label="English (United States)" disabled>
                    <option value="en-US">English (United States)</option>
                  </Select>
                </Row>
                <Row title="Bookmarks" description="Import bookmarks from Chrome, Edge, Firefox or another browser using HTML.">
                  <div className="button-row">
                    <button
                      className="button secondary"
                      onClick={async () => {
                        const count = await invoke<number>('bookmarks:import');
                        if (count) {
                          await onBookmarksRefresh();
                          setMessage(`Imported ${plural(count, 'bookmark')}.`);
                        }
                      }}
                    >
                      <Upload size={15} /> Import
                    </button>
                    <button className="button secondary" onClick={() => invoke('bookmarks:export')}>
                      <FileDown size={15} /> Export
                    </button>
                  </div>
                </Row>
              </Card>
            </>
          )}

          {section === 'appearance' && (
            <>
              <SectionTitle title="Appearance" subtitle="A rounded, calm interface with colors that stay yours." />
              <Card title="Theme mode" icon={Palette}>
                <div className="segmented-control">
                  {[
                    { id: 'dark', label: 'Dark', icon: Moon },
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'system', label: 'System', icon: Monitor },
                    { id: 'custom', label: 'Custom', icon: Palette },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        className={settings.appearance.mode === item.id ? 'is-active' : ''}
                        onClick={() => setAppearance({ mode: item.id })}
                      >
                        <Icon size={15} /> {item.label}
                      </button>
                    );
                  })}
                </div>
                <p className="fine-print">
                  Dark and Custom use your theme slot colors. Light generates a comfortable light palette. System follows
                  the Windows setting.
                </p>
              </Card>

              <Card title="Theme slots" description="Three independent themes. Switch instantly without restarting." icon={Palette}>
                <div className="theme-slot-grid">
                  {themes.slice(0, 3).map((item, index) => (
                    <button
                      key={item.id}
                      className={`theme-slot ${index === themeIndex ? 'is-active' : ''}`}
                      onClick={() => setAppearance({ themeSlot: index })}
                      style={{ background: item.background }}
                    >
                      <span className="theme-slot-preview" style={{ background: item.surface }}>
                        <span style={{ background: item.accent }} />
                        <span style={{ background: item.text, opacity: 0.9 }} />
                      </span>
                      <span className="theme-slot-name">{item.name}</span>
                      <small>{index === themeIndex ? 'Active theme' : `Theme ${index + 1}`}</small>
                    </button>
                  ))}
                </div>
                <div className="theme-name-row">
                  <TextInput
                    value={theme.name}
                    aria-label="Theme name"
                    onChange={(event) => updateTheme({ name: event.target.value })}
                  />
                  <button className="button secondary" onClick={duplicateTheme}>
                    <Copy size={14} /> Copy to next slot
                  </button>
                  <button className="button secondary" onClick={resetTheme}>
                    <RotateCcw size={14} /> Reset
                  </button>
                </div>
                <div className="theme-actions">
                  <button className="button secondary" onClick={() => invoke('themes:export')}>
                    <FileDown size={14} /> Export themes
                  </button>
                  <button className="button secondary" onClick={() => invoke('themes:import')}>
                    <FileUp size={14} /> Import themes
                  </button>
                </div>
              </Card>

              {mode !== 'custom' ? (
                <Card title="Colors" description="Light, Dark and System pick their own colours." icon={Palette}>
                  <p className="fine-print">
                    Colour fields show only in Custom mode. Switch to Custom to set exact colours.
                  </p>
                  <div className="button-row">
                    <button className="button secondary" onClick={resetModeDefaults}>
                      <RotateCcw size={14} /> Default
                    </button>
                  </div>
                </Card>
              ) : (
                <Card title="Colors" description="Pick a palette or set exact colours. HEX and RGB are both accepted." icon={Palette}>
                  <div className="preset-row">
                    {THEME_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        className="theme-preset"
                        aria-label={preset.name}
                        onClick={() => applyPreset(preset)}
                        style={{ background: preset.background }}
                      >
                        <span style={{ background: preset.surface }} />
                        <i style={{ background: preset.accent }} />
                      </button>
                    ))}
                  </div>
                  <div className="color-fields-grid">
                    <ColorField label="Accent" value={theme.accent} onChange={(value) => updateTheme({ accent: value })} />
                    <ColorField label="Window background" value={theme.background} onChange={(value) => updateTheme({ background: value })} />
                    <ColorField label="Primary text" value={theme.text} onChange={(value) => updateTheme({ text: value })} />
                    <ColorField label="Menu / surface" value={theme.surface} onChange={(value) => updateTheme({ surface: value })} />
                  </div>
                  <div className="button-row">
                    <button className="button secondary" onClick={resetModeDefaults}>
                      <RotateCcw size={14} /> Default
                    </button>
                  </div>
                  <details className="advanced-colors">
                    <summary>All theme colors</summary>
                    <div className="color-fields-grid">
                      {(
                        [
                          ['toolbar', 'Toolbar'],
                          ['tab', 'Tab strip'],
                          ['tabActive', 'Active tab'],
                          ['tabInactive', 'Inactive tab'],
                          ['hover', 'Hover'],
                          ['address', 'Address bar'],
                          ['addressText', 'Address bar text'],
                          ['button', 'Buttons'],
                          ['buttonText', 'Button text'],
                          ['surface', 'Menu / surface'],
                          ['card', 'Card'],
                          ['elevated', 'Elevated / popup'],
                          ['selected', 'Selection / highlight'],
                          ['border', 'Border'],
                          ['text', 'Text primary'],
                          ['textSecondary', 'Text secondary'],
                          ['textMuted', 'Muted text'],
                          ['accent', 'Accent'],
                          ['accentText', 'Accent text'],
                          ['danger', 'Danger'],
                          ['success', 'Success'],
                          ['background', 'Window background'],
                        ] as [keyof Theme, string][]
                      ).map(([key, label]) => (
                        <ColorField
                          key={key}
                          label={label}
                          value={theme[key] as string}
                          onChange={(value) => updateTheme({ [key]: value } as Partial<Theme>)}
                        />
                      ))}
                    </div>
                  </details>
                </Card>
              )}

              <Card title="Layout" description="Dusk uses rounded shapes and comfortable spacing." icon={Layout}>
                <Row title="Corner radius" description={`${settings.appearance.radius}px`}>
                  <input
                    type="range"
                    min={6}
                    max={24}
                    value={settings.appearance.radius}
                    onChange={(event) => setAppearance({ radius: Number(event.target.value) })}
                  />
                </Row>
                <Row title="Tab height" description={`${settings.appearance.tabHeight}px`}>
                  <input
                    type="range"
                    min={30}
                    max={46}
                    value={settings.appearance.tabHeight}
                    onChange={(event) => setAppearance({ tabHeight: Number(event.target.value) })}
                  />
                </Row>
                <Row title="Interface density">
                  <Select
                      value={settings.appearance.density}
                      onChange={(value) => setAppearance({ density: value })} label="Comfortable"
                    >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </Select>
                </Row>
                <Row title="Interface font">
                  <Select
                      value={settings.appearance.fontFamily}
                      onChange={(value) => setAppearance({ fontFamily: value })} label="Segoe UI / system"
                    >
                    <option value="system">Segoe UI / system</option>
                    <option value="humanist">Humanist</option>
                    <option value="rounded">Rounded</option>
                    <option value="mono">Monospace</option>
                  </Select>
                </Row>
                <Row title="Show Home button">
                  <Toggle checked={settings.appearance.toolbar.home} onChange={(value) => setAppearance({ toolbar: { home: value } })} />
                </Row>
                <Row title="Show Extensions button">
                  <Toggle checked={settings.appearance.toolbar.extensions} onChange={(value) => setAppearance({ toolbar: { extensions: value } })} />
                </Row>
                <Row title="Show Downloads button">
                  <Toggle checked={settings.appearance.toolbar.downloads} onChange={(value) => setAppearance({ toolbar: { downloads: value } })} />
                </Row>
                <Row title="Show Sidebar button">
                  <Toggle checked={settings.appearance.toolbar.sidebar} onChange={(value) => setAppearance({ toolbar: { sidebar: value } })} />
                </Row>
                <button
                  className="button secondary"
                  onClick={() =>
                    setAppearance({
                      radius: 14,
                      tabHeight: 36,
                      density: 'comfortable',
                      fontFamily: 'system',
                      toolbar: { home: true, bookmarks: true, extensions: true, downloads: true, sidebar: true },
                      tabBarPosition: 'top',
                      sidebar: { enabled: true, position: 'right', width: 48 },
                    })
                  }
                >
                  <RotateCcw size={15} /> Reset layout
                </button>
              </Card>

              <Card title="Tab bar" description="Where the row of open tabs sits, and a thin side bar of site icons." icon={Layout}>
                <Row title="Tab bar position">
                  <Select
                      value={settings.appearance.tabBarPosition || 'top'}
                      onChange={(value) => setAppearance({ tabBarPosition: value })} label="Top"
                    >
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                  </Select>
                </Row>
              </Card>

              <Card title="Sidebar" description="A thin bar of site icons. Add sites with the + button on the bar. Drag an icon to reorder it. Right-click an icon to edit or remove it." icon={Layout}>
                <Row title="Show sidebar">
                  <Toggle
                    checked={settings.appearance.sidebar.enabled}
                    onChange={(value) => setAppearance({ sidebar: { enabled: value } })}
                  />
                </Row>
                <Row title="Sidebar position">
                  <Select
                      value={settings.appearance.sidebar.position}
                      onChange={(value) => setAppearance({ sidebar: { position: value } })} label="Right"
                    >
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                  </Select>
                </Row>
                <Row title="Default panel">
                  <Select
                      value={settings.appearance.sidebar.panel}
                      onChange={(value) => setAppearance({ sidebar: { panel: value } })} label="Bookmarks"
                    >
                    <option value="bookmarks">Bookmarks</option>
                    <option value="history">History</option>
                    <option value="downloads">Downloads</option>
                    <option value="notes">Notes</option>
                    <option value="workspaces">Workspaces</option>
                  </Select>
                </Row>
                <Row title="Music apps" description={musicNote || (musicAppsList === null ? 'Dusk checks once when it starts.' : musicAppsList.length ? `Found: ${musicAppsList.map((a) => a.name).join(', ')}.` : 'None of the checked apps are installed.')}>
                  {musicAppsList && musicAppsList.length > 0 && (
                    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {musicAppsList.map((a) => (
                        <span key={a.id} title={a.name} style={{ display: 'grid', placeItems: 'center', width: 28, height: 28, borderRadius: '50%', background: 'var(--button)' }}>
                          {a.icon ? <img src={a.icon} alt={a.name} style={{ width: 18, height: 18, borderRadius: '50%', objectFit: 'contain' }} /> : <span style={{ fontSize: 11, fontWeight: 800 }}>{a.name.slice(0, 1).toUpperCase()}</span>}
                        </span>
                      ))}
                    </span>
                  )}
                  <button
                    type="button"
                    className="button secondary"
                    disabled={musicChecking}
                    onClick={async () => {
                      setMusicChecking(true);
                      setMusicNote('Checking…');
                      try {
                        const items = await invoke<MusicApp[]>('music-apps:check');
                        const list = Array.isArray(items) ? items : [];
                        setMusicAppsList(list);
                        setMusicNote(list.length ? `Found: ${list.map((a) => a.name).join(', ')}.` : 'None of the checked apps are installed.');
                      } catch {
                        setMusicNote('The check failed. Try again.');
                      } finally {
                        setMusicChecking(false);
                      }
                    }}
                  >
                    <RefreshCw size={14} /> {musicChecking ? 'Checking…' : 'Find music apps again'}
                  </button>
                </Row>
                <Row title="Play or pause" description="The small play and pause buttons in the sidebar send the Windows media key. They work in the app that is playing. They can also start or stop a playing web page.">
                  <Music size={18} />
                  <Play size={1} style={{ display: 'none' }} aria-hidden="true" />
                </Row>
              </Card>

              <Card title="New tab page" description="Spacious by default. Add only the widgets you want." icon={Layout}>
                <Row title="Clock"><Toggle checked={settings.appearance.newTab.showClock} onChange={(value) => setNewTab({ showClock: value })} /></Row>
                <Row title="Date"><Toggle checked={settings.appearance.newTab.showDate} onChange={(value) => setNewTab({ showDate: value })} /></Row>
                <Row title="24-hour clock"><Toggle checked={settings.appearance.newTab.clock24h} onChange={(value) => setNewTab({ clock24h: value })} /></Row>
                <Row title="Search bar"><Toggle checked={settings.appearance.newTab.showSearch} onChange={(value) => setNewTab({ showSearch: value })} /></Row>
                <Row title="Shortcuts"><Toggle checked={settings.appearance.newTab.showShortcuts} onChange={(value) => setNewTab({ showShortcuts: value })} /></Row>
                <Row title="Calendar widget"><Toggle checked={settings.appearance.newTab.widgets.calendar} onChange={(value) => setNewTab({ widgets: { calendar: value } })} /></Row>
                <Row title="Frequently visited" description="Off by default. Uses your local history only."><Toggle checked={settings.appearance.newTab.showFrequent} onChange={(value) => setNewTab({ showFrequent: value })} /></Row>
                <Row title="Notes widget" description="Notes stay in your local profile."><Toggle checked={settings.appearance.newTab.widgets.notes} onChange={(value) => setNewTab({ widgets: { notes: value } })} /></Row>
                <Row title="Weather widget" description="Optional. Sends the city name to Open-Meteo."><Toggle checked={settings.appearance.newTab.widgets.weather} onChange={(value) => setNewTab({ widgets: { weather: value } })} /></Row>
                {settings.appearance.newTab.widgets.weather && (
                  <Row title="Weather city">
                    <TextInput
                      value={settings.appearance.newTab.widgets.city}
                      onChange={(event) => setNewTab({ widgets: { city: event.target.value } })}
                      placeholder="e.g. London"
                    />
                  </Row>
                )}
                <Row title="Background" description="Use a local image. Dusk does not upload it.">
                  <div className="button-row">
                    <button className="button secondary" onClick={() => newTabFileRef.current?.click()}>
                      <Upload size={15} /> Upload
                    </button>
                    {settings.appearance.newTab.background && (
                      <button className="button secondary" onClick={() => setNewTab({ background: '' })}>
                        <Trash2 size={15} /> Clear
                      </button>
                    )}
                  </div>
                </Row>
                <input
                  ref={newTabFileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => chooseBackground(event.target.files?.[0])}
                />
              </Card>
            </>
          )}

          {section === 'privacy' && (
            <>
              <SectionTitle title="Privacy" subtitle="Privacy is a Dusk core feature, not an add-on." />
              <Card title="Tracking protection" icon={ShieldCheck}>
                <Row title="Protection level" description="Dusk blocks requests to a local list of known tracking domains.">
                  <Select
                      value={settings.privacy.trackingProtection}
                      onChange={(value) => setPrivacy({ trackingProtection: value })} label="Off"
                    >
                    <option value="off">Off</option>
                    <option value="standard">Standard</option>
                    <option value="strict">Strict</option>
                  </Select>
                </Row>
                <Row title="Block third-party cookies" description="Strips cookies from third-party subresource requests.">
                  <Toggle checked={settings.privacy.blockThirdPartyCookies} onChange={(value) => setPrivacy({ blockThirdPartyCookies: value })} />
                </Row>
                <Row title="Block pop-up windows" description="Blocks script-created windows that are not a normal new-tab link.">
                  <Toggle checked={settings.privacy.blockPopups} onChange={(value) => setPrivacy({ blockPopups: value })} />
                </Row>
                <Row title="Send Do Not Track" description="Websites may ignore this request.">
                  <Toggle checked={settings.privacy.doNotTrack} onChange={(value) => setPrivacy({ doNotTrack: value })} />
                </Row>
                <Row title="Use HTTPS when possible" description="Upgrades typed HTTP addresses. Some sites may not support HTTPS.">
                  <Toggle checked={settings.privacy.httpsOnly} onChange={(value) => setPrivacy({ httpsOnly: value })} />
                </Row>
                <Row title="Search suggestions" description="Optional. Sends partial search text to your search engine.">
                  <Toggle checked={settings.privacy.searchSuggestions} onChange={(value) => setPrivacy({ searchSuggestions: value })} />
                </Row>
              </Card>
              <Card title="Local browsing data" icon={KeyRound}>
                <p className="card-copy">
                  Dusk has no account and does not collect browsing history. Your history, cookies, bookmarks, passwords
                  and profile data stay on this computer.
                </p>
                <button className="button primary" onClick={onPrivacy}>
                  Open Privacy dashboard
                </button>
              </Card>
              <Card title="Private browsing" icon={EyeOff}>
                <p className="card-copy">
                  Private windows use a temporary Chromium session. Dusk does not keep private history or session
                  cookies after the window closes. Private browsing does not hide your activity from websites, your
                  network or your internet provider.
                </p>
                <button className="button secondary" onClick={() => invoke('window:new-private')}>
                  Open a private window
                </button>
              </Card>
            </>
          )}

          {section === 'performance' && (
            <>
              <SectionTitle title="Performance" subtitle="Real measurements, not simulated numbers." />
              <Card title="Tab suspension" icon={Gauge}>
                <Row title="Sleep inactive tabs" description="Frees the Chromium view and restores the address when you return.">
                  <Toggle checked={settings.performance.tabSuspension} onChange={(value) => setPerformanceSettings({ tabSuspension: value })} />
                </Row>
                <Row title="Sleep after" description={`${settings.performance.suspendAfterMinutes} minutes of inactivity`}>
                  <input
                    type="range"
                    min={5}
                    max={120}
                    step={5}
                    value={settings.performance.suspendAfterMinutes}
                    onChange={(event) => setPerformanceSettings({ suspendAfterMinutes: Number(event.target.value) })}
                  />
                </Row>
                <p className="fine-print">
                  Active tabs, audible tabs and tabs with an active download are never suspended. A restored tab reloads
                  the page; scroll position is preserved when possible.
                </p>
              </Card>
              <Card title="Graphics and background" icon={Gauge}>
                <Row title="Hardware acceleration" description="Takes effect after Dusk restarts.">
                  <Toggle
                    checked={settings.performance.hardwareAcceleration}
                    onChange={(value) => setPerformanceSettings({ hardwareAcceleration: value })}
                  />
                </Row>
                <Row title="Throttle background tabs" description="Applies to new tabs. Reduces CPU used by hidden pages.">
                  <Toggle checked={settings.performance.backgroundThrottling} onChange={(value) => setPerformanceSettings({ backgroundThrottling: value })} />
                </Row>
              </Card>
              <Card
                title="Live performance dashboard"
                description="Values come from Electron's process metrics on this computer."
                icon={Gauge}
              >
                <button className="button secondary" onClick={refreshPerformance}>
                  <RefreshCw size={14} /> Refresh measurements
                </button>
                {performance && (
                  <>
                    <div className="metric-grid compact">
                      <article className="metric-card">
                        <strong>{performance.totalMemoryMB.toFixed(0)} MB</strong>
                        <span>Working set</span>
                      </article>
                      <article className="metric-card">
                        <strong>{performance.tabs}</strong>
                        <span>Open tabs</span>
                      </article>
                      <article className="metric-card">
                        <strong>{performance.suspendedTabs}</strong>
                        <span>Sleeping tabs</span>
                      </article>
                      <article className="metric-card">
                        <strong>{performance.processes.length}</strong>
                        <span>Processes</span>
                      </article>
                    </div>
                    <div className="process-table">
                      <div className="process-head">
                        <span>Process</span>
                        <span>CPU</span>
                        <span>Memory</span>
                      </div>
                      {performance.processes.slice(0, 16).map((process) => (
                        <div className="process-row" key={process.pid}>
                          <span>
                            <strong>{process.type}</strong>
                            <small>PID {process.pid}{process.name ? ` · ${process.name}` : ''}</small>
                          </span>
                          <span>{process.cpu.toFixed(1)}%</span>
                          <span>{process.memoryMB.toFixed(0)} MB</span>
                        </div>
                      ))}
                    </div>
                    <p className="fine-print">
                      Chromium {performance.chromeVersion} · Electron {performance.electronVersion} · up {Math.floor(performance.uptime / 60)} min
                    </p>
                  </>
                )}
              </Card>
            </>
          )}

          {section === 'downloads' && (
            <>
              <SectionTitle title="Downloads" subtitle="Files move directly between your browser and the website." />
              <Card title="Download preferences" icon={Download}>
                <Row title="Download folder" description={settings.downloads.directory || 'Windows Downloads folder'}>
                  <div className="button-row">
                    <button className="button secondary" onClick={chooseDownloadFolder}>
                      <FolderOpen size={15} /> Choose folder
                    </button>
                    {settings.downloads.directory && (
                      <button className="button secondary" onClick={() => setDownloadSettings({ directory: '' })}>
                        Use default
                      </button>
                    )}
                  </div>
                </Row>
                <Row title="Ask where to save each file">
                  <Toggle checked={settings.downloads.askWhereToSave} onChange={(value) => setDownloadSettings({ askWhereToSave: value })} />
                </Row>
                <Row title="Show completion notifications">
                  <Toggle checked={settings.downloads.notifications} onChange={(value) => setDownloadSettings({ notifications: value })} />
                </Row>
                <p className="fine-print">
                  Dusk warns before keeping executable files. Downloads never pass through a Dusk developer computer or
                  server.
                </p>
                <button className="button secondary" onClick={onDownloads}>
                  Open downloads manager
                </button>
              </Card>
            </>
          )}

          {section === 'extensions' && (
            <>
              <SectionTitle title="Extensions" subtitle="Chromium extension support through Electron, with honest limits." />
              <Card title="What this build supports" icon={Puzzle}>
                <p className="card-copy">
                  Dusk can load unpacked Chromium extensions through Electron's extension API. That API supports a
                  useful subset of extensions, not the full Chrome Web Store installation flow. This build does not
                  pretend otherwise.
                </p>
                <p className="fine-print">
                  Chrome Web Store one-click installation is not available in Electron. Use a development or unpacked
                  extension folder. Some APIs and extension pages are not supported.
                </p>
                <button
                  className="button primary"
                  onClick={async () => {
                    try {
                      const result = await invoke<ExtensionInfo | null>('extensions:install');
                      if (result) {
                        const list = await invoke<ExtensionInfo[]>('extensions:list');
                        setExtensions(list);
                        onExtensions(list);
                        setMessage(`Loaded ${result.name}.`);
                      }
                    } catch (error) {
                      setMessage(error instanceof Error ? error.message : 'Could not load the extension.');
                    }
                  }}
                >
                  <Upload size={15} /> Load unpacked extension
                </button>
              </Card>
              <Card title="Installed extensions" icon={Puzzle}>
                {extensions.length ? (
                  <div className="extension-list">
                    {extensions.map((extension) => (
                      <article className="extension-row" key={extension.id}>
                        <div className="extension-icon">
                          <Puzzle size={20} />
                        </div>
                        <div className="extension-copy">
                          <strong>{extension.name}</strong>
                          <span>Version {extension.version} · Manifest v{extension.manifestVersion || 3}</span>
                          {extension.description && <p>{extension.description}</p>}
                          {(extension.permissions?.length || extension.hostPermissions?.length) ? (
                            <details>
                              <summary>Permissions</summary>
                              <div className="permission-chips">
                                {extension.permissions?.map((permission) => (
                                  <span key={permission}>{permission}</span>
                                ))}
                                {extension.hostPermissions?.map((permission) => (
                                  <span key={permission}>{permission}</span>
                                ))}
                              </div>
                            </details>
                          ) : null}
                        </div>
                        <div className="extension-actions">
                          <Toggle
                            checked={extension.enabled}
                            label={`Enable ${extension.name}`}
                            onChange={async (value) => {
                              const list = await invoke<ExtensionInfo[]>('extensions:enable', {
                                id: extension.id,
                                enabled: value,
                              });
                              setExtensions(list);
                              onExtensions(list);
                            }}
                          />
                          <button
                            className="icon-button"
                            title="Remove extension"
                            onClick={async () => {
                              if (!window.confirm(`Remove ${extension.name} and its local extension data?`)) return;
                              await invoke('extensions:remove', { id: extension.id });
                              const list = await invoke<ExtensionInfo[]>('extensions:list');
                              setExtensions(list);
                              onExtensions(list);
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="muted-copy">No extensions are loaded in this profile.</p>
                )}
              </Card>
            </>
          )}

          {section === 'passwords' && (
            <>
              <SectionTitle title="Passwords" subtitle="Optional, local and encrypted by Windows. No cloud sync." />
              <Card title="Encrypted local vault" icon={KeyRound}>
                <div className="notice-row">
                  <ShieldCheck size={18} />
                  <p>
                    Saved passwords are encrypted with the operating system's secure storage (Windows DPAPI through
                    Electron safeStorage). Passwords are not written as plain text. Autofill runs only on the matching
                    website origin.
                  </p>
                </div>
                {!passwordState.available && (
                  <p className="inline-message error">
                    Secure storage is unavailable on this device, so Dusk will not save passwords.
                  </p>
                )}
                <div className="manager-toolbar compact">
                  <div className="search-box">
                    <Search size={15} />
                    <input
                      value={passwordSearch}
                      onChange={(event) => setPasswordSearch(event.target.value)}
                      placeholder="Search saved logins"
                    />
                  </div>
                  <button
                    className="button primary"
                    disabled={!passwordState.available}
                    onClick={() => {
                      setPasswordDraft({ id: '', origin: '', label: '', username: '', password: '' });
                      setPasswordModal('add');
                    }}
                  >
                    <Plus size={15} /> Save password
                  </button>
                  <button
                    className="button secondary"
                    onClick={async () => {
                      const count = await invoke<number>('passwords:autofill');
                      setMessage(count ? 'Login fields filled on the active page.' : 'No matching login form was found on the active page.');
                    }}
                  >
                    Autofill current page
                  </button>
                </div>
                {visiblePasswords.length ? (
                  <div className="password-list">
                    {visiblePasswords.map((entry) => (
                      <div className="password-row" key={entry.id}>
                        <div className="password-site">
                          <span>{entry.label || hostFromUrl(entry.origin) || 'Saved login'}</span>
                          <small>{entry.origin}</small>
                        </div>
                        <div className="password-user">
                          <span>{entry.username}</span>
                          <small>{revealed[entry.id] ? revealed[entry.id] : '••••••••••'}</small>
                        </div>
                        <div className="password-actions">
                          <button
                            className="icon-button"
                            aria-label={revealed[entry.id] ? 'Hide password' : 'Reveal password'}
                            onClick={() => revealPassword(entry.id)}
                          >
                            {revealed[entry.id] ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                          {revealed[entry.id] && (
                            <button
                              className="icon-button"
                              title="Copy password"
                              onClick={() => invoke('clipboard:write', { text: revealed[entry.id] })}
                            >
                              <Copy size={15} />
                            </button>
                          )}
                          <button
                            className="icon-button"
                            title="Edit"
                            onClick={() => {
                              setPasswordDraft({ ...entry, password: '' });
                              setPasswordModal('edit');
                            }}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            className="icon-button"
                            title="Delete"
                            onClick={async () => {
                              if (!window.confirm(`Delete the saved login for ${entry.username}?`)) return;
                              await invoke('passwords:remove', { id: entry.id });
                              await refreshPasswords();
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted-copy">No saved logins. Dusk never sends these credentials anywhere.</p>
                )}
              </Card>
            </>
          )}

          {section === 'profiles' && (
            <>
              <SectionTitle title="Profiles" subtitle="Separate local browsing data for different parts of your life." />
              <Card title="Local profiles" icon={Users}>
                <div className="profile-grid">
                  {profiles.map((profile) => (
                    <article className={`profile-card ${profile.id === state.profile.id ? 'is-current' : ''}`} key={profile.id}>
                      <span className="profile-avatar" style={{ background: profile.color }}>
                        {profile.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <strong>{profile.name}</strong>
                        <small>{profile.id === 'default' ? 'Default profile' : 'Local profile'}</small>
                        {profile.id === state.profile.id && <Badge tone="accent">This window</Badge>}
                      </div>
                      <div className="profile-actions">
                        <button className="mini-button" onClick={() => invoke('profiles:open', { id: profile.id })}>
                          Open
                        </button>
                        <button className="icon-button" title="Rename profile" onClick={() => renameProfile(profile)}>
                          <Pencil size={14} />
                        </button>
                        <button
                          className="icon-button"
                          title="Delete profile"
                          disabled={profile.id === 'default' || profile.id === state.profile.id}
                          onClick={() => deleteProfile(profile)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="inline-form">
                  <TextInput
                    value={profileName}
                    onChange={(event) => setProfileName(event.target.value)}
                    placeholder="New profile name"
                    onKeyDown={(event) => event.key === 'Enter' && createProfile()}
                  />
                  <button className="button primary" onClick={createProfile} disabled={!profileName.trim()}>
                    <Plus size={15} /> Create and open
                  </button>
                </div>
                <p className="fine-print">
                  Each profile has its own Chromium session, bookmarks, history, settings, extensions and local storage.
                  Passing data between profiles is not supported.
                </p>
              </Card>
            </>
          )}

          {section === 'shortcuts' && (
            <>
              <SectionTitle title="Keyboard shortcuts" subtitle="The shortcuts Dusk implements today." />
              <Card title="Browser shortcuts" icon={SlidersHorizontal}>
                <div className="shortcut-list">
                  {SHORTCUTS.map(([keys, label]) => (
                    <div className="shortcut-row" key={keys}>
                      <span>{label}</span>
                      <kbd>{keys}</kbd>
                    </div>
                  ))}
                </div>
                <p className="fine-print">
                  Shortcuts are fixed in this build. Dusk does not show a fake shortcut editor when the key handling is
                  not implemented.
                </p>
              </Card>
            </>
          )}

                    {section === 'import' && (
            <>
              <SectionTitle title="Import from another browser" subtitle="Bring your bookmarks, history and passwords into Dusk." />
              <Card title="Import from another browser" icon={ImportIcon}>
                <ImportPanel
                  onImported={() => {
                    void onBookmarksRefresh();
                    void onDataRefresh();
                  }}
                />
              </Card>
            </>
          )}

{section === 'advanced' && (
            <>
              <SectionTitle title="Advanced" subtitle="Backup, reset, update status and technical details." />
              <Card title="Backup and restore" icon={ArrowDownToLine}>
                <p className="card-copy">
                  Export bookmarks, settings, custom themes and workspaces to one local JSON file. Passwords are never
                  included in this backup.
                </p>
                <div className="button-row">
                  <button className="button secondary" onClick={() => invoke('backup:export')}>
                    <ArrowDownToLine size={15} /> Export backup
                  </button>
                  <button
                    className="button secondary"
                    onClick={async () => {
                      const imported = await invoke<boolean>('backup:import');
                      if (imported) {
                        await onDataRefresh();
                        setMessage('Backup imported into this profile.');
                      }
                    }}
                  >
                    <ArrowUpFromLine size={15} /> Import backup
                  </button>
                </div>
              </Card>
              <Card title="Reset" icon={RotateCcw}>
                <Row title="Reset browser settings" description="Restores settings and themes. Bookmarks, history and passwords stay.">
                  <button
                    className="button danger"
                    onClick={async () => {
                      if (!window.confirm('Reset all settings to their defaults? This cannot be undone.')) return;
                      await invoke('settings:reset');
                      setMessage('Settings reset to defaults.');
                    }}
                  >
                    Reset settings
                  </button>
                </Row>
              </Card>
              <Card title="Application information" icon={CircleHelp}>
                <div className="about-logo-row">
                  <Logo size={64} />
                  <div>
                    <strong>Dusk Browser</strong>
                    <span>Private by design. Local data only.</span>
                  </div>
                </div>
                <div className="about-grid">
                  <div><span>Dusk Browser</span><strong>{versions.app}</strong></div>
                  <div><span>Chromium</span><strong>{versions.chrome}</strong></div>
                  <div><span>Electron</span><strong>{versions.electron}</strong></div>
                  <div><span>Node</span><strong>{versions.node}</strong></div>
                </div>
                <p className="fine-print">
                  Updates: this source build does not include a configured update server or signing key. A production
                  build must add an authenticated update feed and code signing before release. See README.md.
                </p>
                <p className="fine-print">
                  Windows default-browser registration is not claimed by this build. The installer registers the app;
                  default-app registration requires a packaged ProgID/COM registration documented in the README.
                </p>
              </Card>
              <Card title="External connections" icon={Globe2}>
                <div className="external-list">
                  <p><strong>Websites you visit.</strong> Normal browsing contacts those sites directly.</p>
                  <p><strong>Search engine.</strong> Queries go to the engine you choose. Search suggestions are off by default.</p>
                  <p><strong>Open-Meteo.</strong> Optional; only if the weather widget is enabled, and it sends the city you enter.</p>
                  <p><strong>Dusk servers.</strong> None for browsing history, bookmarks, cookies or personal data. There is no Dusk account.</p>
                </div>
                <button className="button secondary" onClick={() => invoke('nav:devtools')}>
                  <Pencil size={15} /> Open developer tools
                </button>
              </Card>
              <Card title="Credits and licence" icon={CircleHelp}>
                <p className="card-copy">
                  Dusk Browser is built on Electron and Chromium. It also uses React, Vite and lucide icons. Dependency
                  licences are listed in the README and package manifests. Dusk branding is original to this project.
                </p>
              </Card>
            </>
          )}
        </div>
      </div>

      {passwordModal && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setPasswordModal(null)}>
          <section className="modal-card" style={{ maxWidth: 500 }}>
            <header className="modal-head">
              <div>
                <h2>{passwordModal === 'add' ? 'Save a password' : 'Edit saved password'}</h2>
                <p>Encrypted with Windows secure storage.</p>
              </div>
              <button className="icon-button" onClick={() => setPasswordModal(null)} aria-label="Close">
                <X size={17} />
              </button>
            </header>
            <div className="modal-body">
              <div className="form-stack">
                <label>
                  Website
                  <TextInput
                    value={passwordDraft.origin}
                    placeholder="https://example.com"
                    onChange={(event) => setPasswordDraft({ ...passwordDraft, origin: event.target.value })}
                  />
                </label>
                <label>
                  Label
                  <TextInput
                    value={passwordDraft.label}
                    placeholder="Work account"
                    onChange={(event) => setPasswordDraft({ ...passwordDraft, label: event.target.value })}
                  />
                </label>
                <label>
                  Username
                  <TextInput
                    value={passwordDraft.username}
                    onChange={(event) => setPasswordDraft({ ...passwordDraft, username: event.target.value })}
                  />
                </label>
                <label>
                  Password {passwordModal === 'edit' && <span className="muted-copy">(leave blank to keep the current password)</span>}
                  <TextInput
                    type="password"
                    value={passwordDraft.password}
                    onChange={(event) => setPasswordDraft({ ...passwordDraft, password: event.target.value })}
                  />
                </label>
              </div>
            </div>
            <footer className="modal-foot">
              <button className="button secondary" onClick={() => setPasswordModal(null)}>Cancel</button>
              <button className="button primary" onClick={savePassword}>Save</button>
            </footer>
          </section>
        </div>
      )}
      </div>
    </div>
  );
}
