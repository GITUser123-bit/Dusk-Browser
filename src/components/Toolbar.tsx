import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Download,
  Home,
  Menu,
  PanelLeft,
  Puzzle,
  RotateCw,
  Settings2,
  X,
} from 'lucide-react';
import type { Bookmark, BrowserState, DownloadItem, ExtensionInfo, HistoryEntry, Profile, Settings, Tab } from '../types';
import { AddressBar } from './AddressBar';
import { IconButton } from './ui';
import { invoke } from '../lib/api';

type Props = {
  state: BrowserState;
  settings: Settings;
  bookmarks: Bookmark[];
  history: HistoryEntry[];
  downloads: DownloadItem[];
  focusAddressToken: number;
  onNavigate: (input: string) => void;
  onAddressActive: (active: boolean) => void;
  onMenu: (event: React.MouseEvent) => void;
  menuOpen?: boolean;
  onPanel: (panel: 'bookmarks' | 'downloads' | 'extensions' | 'settings') => void;
  onExtensionsPanel: (event: React.MouseEvent) => void;
  extensionsPanelOpen?: boolean;
  pinnedExtensions?: ExtensionInfo[];
  onOpenPinnedExtension: (id: string) => void;
  profile?: Profile | null;
  profileId?: string;
  isGuest?: boolean;
  onProfileMenu: (event: React.MouseEvent) => void;
  profileMenuOpen?: boolean;
  onToggleSidebar: () => void;
  onToggleBookmark: () => void;
  onReload: () => void;
  onBack: () => void;
  onForward: () => void;
  onHome: () => void;
  onReader: () => void;
};

export function Toolbar({
  state,
  settings,
  bookmarks,
  history,
  downloads,
  focusAddressToken,
  onNavigate,
  onAddressActive,
  onMenu,
  menuOpen = false,
  onPanel,
  onExtensionsPanel,
  extensionsPanelOpen = false,
  pinnedExtensions = [],
  onOpenPinnedExtension,
  profile = null,
  profileId = '',
  isGuest = false,
  onProfileMenu,
  profileMenuOpen = false,
  onToggleSidebar,
  onToggleBookmark,
  onReload,
  onBack,
  onForward,
  onHome,
  onReader,
}: Props) {
  const tab = state.activeTab as Tab | null;
  const activeDownloads = downloads.filter((item) => ['progressing', 'paused'].includes(item.state)).length;
  const isBookmarked = Boolean(
    tab?.url && bookmarks.some((bookmark) => bookmark.url.split('#')[0] === tab.url.split('#')[0]),
  );

  return (
    <div className={`toolbar density-${settings.appearance.density}`}>
      <div className="toolbar-left">
        <IconButton label="Back (Alt+Left)" onClick={onBack} disabled={!tab?.canGoBack}>
          <ArrowLeft size={18} />
        </IconButton>
        <IconButton label="Forward (Alt+Right)" onClick={onForward} disabled={!tab?.canGoForward}>
          <ArrowRight size={18} />
        </IconButton>
        <IconButton label={tab?.loading ? 'Stop loading' : 'Reload (Ctrl+R)'} onClick={onReload}>
          {tab?.loading ? <X size={16} /> : <RotateCw size={16} />}
        </IconButton>
        {settings.appearance.toolbar.home && (
          <IconButton label="Home" onClick={onHome}>
            <Home size={16} />
          </IconButton>
        )}
      </div>

      <AddressBar
        tab={tab}
        settings={settings}
        bookmarks={bookmarks}
        history={history}
        focusToken={focusAddressToken}
        onNavigate={onNavigate}
        onActiveChange={onAddressActive}
        onToggleBookmark={onToggleBookmark}
        isBookmarked={isBookmarked}
      />

      <div className="toolbar-right">
        {!tab?.isInternal && (
          <IconButton label="Reading mode" active={tab?.reader} onClick={onReader}>
            <BookOpen size={16} />
          </IconButton>
        )}
        {pinnedExtensions.map((extension) => (
          <button
            key={extension.id}
            type="button"
            className="pinned-extension-button"
            aria-label={`${extension.name} (open extension page)`}
            title={`${extension.name} — opens the extension page in a tab`}
            onClick={() => onOpenPinnedExtension(extension.id)}
          >
            {extension.iconUrl ? <img src={extension.iconUrl} alt="" draggable={false} /> : <Puzzle size={15} />}
          </button>
        ))}
        {settings.appearance.toolbar.extensions && (
          <IconButton label="Extensions" noTooltip active={extensionsPanelOpen} onClick={onExtensionsPanel}>
            <Puzzle size={16} />
          </IconButton>
        )}
        {settings.appearance.toolbar.downloads && (
          <IconButton label="Downloads (Ctrl+J)" onClick={() => onPanel('downloads')} className="downloads-button">
            <Download size={16} />
            {activeDownloads > 0 && <span className="button-count">{activeDownloads}</span>}
          </IconButton>
        )}
        {settings.appearance.toolbar.sidebar && (
          <IconButton
            label="Sidebar"
            active={settings.appearance.sidebar.enabled}
            onClick={onToggleSidebar}
          >
            <PanelLeft size={16} />
          </IconButton>
        )}
        <IconButton label="Dusk settings" onClick={() => onPanel('settings')}>
          <Settings2 size={16} />
        </IconButton>
        <button
          type="button"
          className={`profile-avatar-button ${profileMenuOpen ? 'is-open' : ''}`}
          aria-label="Profile menu"
          title="Profile menu"
          onClick={onProfileMenu}
        >
          {isGuest ? (
            <span className="profile-avatar-circle is-guest">G</span>
          ) : profile?.avatar ? (
            <img className="profile-avatar-img" src={profile.avatar} alt="" draggable={false} referrerPolicy="no-referrer" />
          ) : (
            <span className="profile-avatar-circle" style={{ background: profile?.color || 'var(--accent)' }}>
              {(profile?.name || 'P').slice(0, 1).toUpperCase()}
            </span>
          )}
        </button>
        <IconButton label="Main menu" noTooltip active={menuOpen} onClick={onMenu}>
          <Menu size={18} />
        </IconButton>
      </div>
    </div>
  );
}
