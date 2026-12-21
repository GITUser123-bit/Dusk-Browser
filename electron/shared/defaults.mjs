export const APP_NAME = 'Dusk Browser';
export const SCHEMA_VERSION = 1;

export const SEARCH_ENGINES = {
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrl: 'https://duckduckgo.com/?q={query}',
    suggestUrl: 'https://duckduckgo.com/ac/?q={query}&type=list',
    privacyNote: 'DuckDuckGo receives the searches you submit and may receive your IP address.',
  },
  google: {
    id: 'google',
    name: 'Google',
    searchUrl: 'https://www.google.com/search?q={query}',
    suggestUrl: 'https://suggestqueries.google.com/complete/search?client=firefox&q={query}',
    privacyNote: 'Google receives the searches you submit and may receive your IP address.',
  },
  bing: {
    id: 'bing',
    name: 'Bing',
    searchUrl: 'https://www.bing.com/search?q={query}',
    suggestUrl: 'https://api.bing.com/osjson.aspx?query={query}',
    privacyNote: 'Microsoft Bing receives the searches you submit and may receive your IP address.',
  },
  brave: {
    id: 'brave',
    name: 'Brave Search',
    searchUrl: 'https://search.brave.com/search?q={query}',
    suggestUrl: '',
    privacyNote: 'Brave Search receives the searches you submit and may receive your IP address.',
  },
  ecosia: {
    id: 'ecosia',
    name: 'Ecosia',
    searchUrl: 'https://www.ecosia.org/search?q={query}',
    suggestUrl: '',
    privacyNote: 'Ecosia receives the searches you submit and may receive your IP address.',
  },
};

export const THEME_SLOTS = [
  {
    id: 'dusk',
    name: 'Dusk',
    background: '#171717',
    surface: '#202020',
    toolbar: '#252525',
    tab: '#1d1d1d',
    tabActive: '#303030',
    tabInactive: '#1d1d1d',
    address: '#2b2b2b',
    card: '#303030',
    elevated: '#383838',
    hover: '#353535',
    selected: '#3a3149',
    border: '#383838',
    text: '#F2F2F2',
    textSecondary: '#AAAAAA',
    textMuted: '#777777',
    accent: '#B9A3FF',
    accentText: '#17121f',
    addressText: '#F2F2F2',
    button: '#383838',
    buttonText: '#F2F2F2',
    danger: '#FF8D85',
    success: '#8FD6A5',
  },
  {
    id: 'ember',
    name: 'Ember',
    background: '#181412',
    surface: '#211c19',
    toolbar: '#28221e',
    tab: '#1e1916',
    tabActive: '#352c26',
    tabInactive: '#241f1b',
    address: '#302822',
    card: '#332a24',
    elevated: '#3d322b',
    hover: '#3a302a',
    selected: '#46312a',
    border: '#42362e',
    text: '#F7F0EA',
    textSecondary: '#B9AAA0',
    textMuted: '#82736A',
    accent: '#FFB38A',
    accentText: '#24140c',
    addressText: '#F2F2F2',
    button: '#383838',
    buttonText: '#F2F2F2',
    danger: '#FF8D85',
    success: '#8FD6A5',
  },
  {
    id: 'tide',
    name: 'Tide',
    background: '#101719',
    surface: '#172023',
    toolbar: '#1c2629',
    tab: '#141d1f',
    tabActive: '#283639',
    tabInactive: '#182326',
    address: '#222e31',
    card: '#283437',
    elevated: '#314044',
    hover: '#2d3c3f',
    selected: '#263f43',
    border: '#35464a',
    text: '#EEF6F6',
    textSecondary: '#A4B6B8',
    textMuted: '#718286',
    accent: '#8ADDD2',
    accentText: '#0d1d1d',
    addressText: '#F2F2F2',
    button: '#383838',
    buttonText: '#F2F2F2',
    danger: '#FF8D85',
    success: '#8FD6A5',
  },
];

// No preset bookmarks: a new profile starts with only the round Add tile.
export const DEFAULT_SHORTCUTS = [];

export function defaultSettings() {
  return {
    schemaVersion: SCHEMA_VERSION,
    onboardingComplete: false,
    general: {
      startupMode: 'newtab',
      homepage: 'dusk://newtab',
      searchEngine: 'duckduckgo',
      customEngines: [],
      language: 'en-US',
    },
    appearance: {
      mode: 'dark',
      themeSlot: 0,
      themes: structuredClone(THEME_SLOTS),
      radius: 14,
      tabHeight: 36,
      density: 'comfortable',
      fontFamily: 'system',
      reducedMotion: false,
      toolbar: {
        home: true,
        bookmarks: true,
        extensions: true,
        downloads: true,
        sidebar: true,
      },
      tabBarPosition: 'top',
      sidebar: {
        enabled: true,
        position: 'right',
        width: 48,
        panel: 'bookmarks',
        sites: [],
        playlists: [
          { id: 'pl-likes', name: 'Likes', videos: [] },
          { id: 'pl-music', name: 'Music', videos: [] },
        ],
      },
      newTab: {
        showClock: true,
        showDate: true,
        clock24h: false,
        showShortcuts: true,
        adaptiveTileColors: true,
        showSiteLogos: true,
        showFrequent: false,
        showSearch: true,
        shortcuts: structuredClone(DEFAULT_SHORTCUTS),
        background: '',
        notes: '',
        layout: null,
        widgets: { weather: true, calendar: false, notes: true, city: '' },
      },
    },
    privacy: {
      trackingProtection: 'standard',
      blockThirdPartyCookies: true,
      blockPopups: true,
      searchSuggestions: false,
      doNotTrack: true,
      httpsOnly: false,
      clearOnExit: false,
      permissions: {},
    },
    performance: {
      hardwareAcceleration: true,
      tabSuspension: true,
      suspendAfterMinutes: 30,
      backgroundThrottling: true,
    },
    downloads: {
      directory: '',
      askWhereToSave: false,
      notifications: true,
    },
    extensions: {
      installed: [],
      pinned: [],
    },
    mail: {
      senderEmail: 'duskbrowser@gmail.com',
      appPassword: '',
    },
  };
}

export function deepMerge(base, update) {
  if (Array.isArray(base) || Array.isArray(update)) return structuredClone(update ?? base);
  if (base && typeof base === 'object' && update && typeof update === 'object') {
    const out = { ...base };
    for (const key of Object.keys(update)) out[key] = deepMerge(base[key], update[key]);
    return out;
  }
  return update === undefined ? base : update;
}

export function getSearchEngine(settings, id = settings.general.searchEngine) {
  const custom = (settings.general.customEngines || []).find((engine) => engine.id === id);
  return custom || SEARCH_ENGINES[id] || SEARCH_ENGINES.duckduckgo;
}
