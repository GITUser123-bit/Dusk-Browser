import { useMemo, useRef, useState } from 'react';
import { Tooltip } from './Tooltip';
import {
  Bookmark,
  Clock3,
  Download,
  Layers,
  PanelLeftClose,
  Plus,
  Search,
  StickyNote,
  X,
} from 'lucide-react';
import type { Bookmark as BookmarkType, BrowserState, DownloadItem, HistoryEntry, Settings } from '../types';
import { Favicon } from './Favicon';
import { Logo } from './Logo';
import { EmptyState, IconButton, TextInput } from './ui';
import { dayLabel, formatBytes } from '../lib/format';
import { invoke } from '../lib/api';

type Props = {
  state: BrowserState;
  settings: Settings;
  bookmarks: BookmarkType[];
  history: HistoryEntry[];
  downloads: DownloadItem[];
  onClose: () => void;
  onNavigate: (url: string) => void;
  onPanel: (panel: string) => void;
  onUpdate: (patch: Record<string, unknown>) => void;
  onWidth: (width: number) => void;
  onNewWorkspace: () => void;
  onSwitchWorkspace: (id: string) => void;
};

const PANELS = [
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'history', label: 'History', icon: Clock3 },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'workspaces', label: 'Workspaces', icon: Layers },
];

export function Sidebar({
  state,
  settings,
  bookmarks,
  history,
  downloads,
  onClose,
  onNavigate,
  onPanel,
  onUpdate,
  onWidth,
  onNewWorkspace,
  onSwitchWorkspace,
}: Props) {
  const [query, setQuery] = useState('');
  const [note, setNote] = useState(settings.appearance.newTab.notes || '');
  const sidebar = settings.appearance.sidebar;
  const startX = useRef(0);
  const startWidth = useRef(sidebar.width);

  const beginResize = (event: React.MouseEvent) => {
    event.preventDefault();
    startX.current = event.clientX;
    startWidth.current = sidebar.width;
    const move = (moveEvent: MouseEvent) => {
      const delta = sidebar.position === 'left' ? moveEvent.clientX - startX.current : startX.current - moveEvent.clientX;
      onWidth(Math.max(240, Math.min(520, startWidth.current + delta)));
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const filteredBookmarks = useMemo(
    () =>
      bookmarks.filter((bookmark) =>
        (bookmark.title + bookmark.url).toLowerCase().includes(query.toLowerCase()),
      ),
    [bookmarks, query],
  );

  const filteredHistory = useMemo(
    () => history.filter((item) => (item.title + item.url).toLowerCase().includes(query.toLowerCase())).slice(0, 50),
    [history, query],
  );

  const groupedHistory = useMemo(() => {
    const groups: { label: string; items: HistoryEntry[] }[] = [];
    for (const item of filteredHistory) {
      const label = dayLabel(item.time);
      const group = groups[groups.length - 1];
      if (group?.label === label) group.items.push(item);
      else groups.push({ label, items: [item] });
    }
    return groups;
  }, [filteredHistory]);

  const activeDownloads = downloads.filter((item) => ['progressing', 'paused'].includes(item.state));

  return (
    <aside
      className={`sidebar sidebar-${sidebar.position}`}
      style={{ width: sidebar.width }}
      aria-label="Browser sidebar"
    >
      <div className="sidebar-resize" onMouseDown={beginResize} />
      <header className="sidebar-head">
        <Logo size={22} />
        <div className="sidebar-tabs">
          {PANELS.map((panel) => {
            const Icon = panel.icon;
            return (
              <button
                key={panel.id}
                className={`sidebar-tab ${sidebar.panel === panel.id ? 'is-active' : ''}`}
                title={panel.label}
                onClick={() => onUpdate({ sidebar: { panel: panel.id } })}
              >
                <Icon size={16} />
              </button>
            );
          })}
        </div>
        <IconButton label="Close sidebar" onClick={onClose}>
          <PanelLeftClose size={16} />
        </IconButton>
      </header>

      {sidebar.panel !== 'notes' && sidebar.panel !== 'workspaces' && (
        <div className="sidebar-search">
          <Search size={14} />
          <TextInput
            value={query}
            placeholder={`Search ${sidebar.panel}`}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <Tooltip text="Clear"><button className="sidebar-search-clear" aria-label="Clear" onClick={() => setQuery('')}>
              <X size={12} />
            </button></Tooltip>
          )}
        </div>
      )}

      <div className="sidebar-body">
        {sidebar.panel === 'bookmarks' && (
          <>
            <div className="sidebar-title-row">
              <h2>Bookmarks</h2>
              <button className="mini-button" onClick={() => onPanel('bookmarks')}>
                Manage
              </button>
            </div>
            {filteredBookmarks.length ? (
              <div className="sidebar-list">
                {filteredBookmarks.map((bookmark) => (
                  <button className="sidebar-link" key={bookmark.id} onClick={() => onNavigate(bookmark.url)}>
                    <Favicon url={bookmark.url} size={15} />
                    <span>
                      <strong>{bookmark.title}</strong>
                      <small>{bookmark.folder}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Bookmark size={22} />}
                title={query ? 'No matches' : 'No bookmarks yet'}
                description={query ? 'Try a different search.' : 'Save a page with the star in the address bar.'}
              />
            )}
          </>
        )}

        {sidebar.panel === 'history' && (
          <>
            <div className="sidebar-title-row">
              <h2>History</h2>
              <button className="mini-button" onClick={() => onPanel('history')}>
                Manage
              </button>
            </div>
            {groupedHistory.length ? (
              <div className="sidebar-history">
                {groupedHistory.map((group) => (
                  <section key={group.label}>
                    <h3>{group.label}</h3>
                    {group.items.map((item) => (
                      <button className="sidebar-link" key={item.id} onClick={() => onNavigate(item.url)}>
                        <Favicon url={item.url} size={15} />
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.url}</small>
                        </span>
                      </button>
                    ))}
                  </section>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Clock3 size={22} />}
                title={query ? 'No matches' : 'No history yet'}
                description="Pages you visit appear here. Private windows are never recorded."
              />
            )}
          </>
        )}

        {sidebar.panel === 'downloads' && (
          <>
            <div className="sidebar-title-row">
              <h2>Downloads</h2>
              <button className="mini-button" onClick={() => onPanel('downloads')}>
                Open manager
              </button>
            </div>
            {activeDownloads.length > 0 && (
              <div className="sidebar-active-downloads">
                {activeDownloads.map((item) => (
                  <div key={item.id} className="sidebar-download">
                    <div>
                      <strong>{item.filename}</strong>
                      <small>{formatBytes(item.receivedBytes)} / {formatBytes(item.totalBytes)}</small>
                    </div>
                    <span className="mini-progress">
                      <span
                        style={{
                          width: `${item.totalBytes ? Math.min(100, (item.receivedBytes / item.totalBytes) * 100) : 8}%`,
                        }}
                      />
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="sidebar-list">
              {downloads
                .filter((item) => !['progressing', 'paused'].includes(item.state))
                .slice(0, 30)
                .map((item) => (
                  <button
                    className="sidebar-link"
                    key={item.id}
                    onClick={() => invoke('downloads:open', { id: item.id }).catch(() => {})}
                  >
                    <Download size={15} />
                    <span>
                      <strong>{item.filename}</strong>
                      <small>{item.state === 'completed' ? formatBytes(item.totalBytes) : item.state}</small>
                    </span>
                  </button>
                ))}
              {downloads.length === 0 && (
                <EmptyState
                  icon={<Download size={22} />}
                  title="No downloads"
                  description="Files download directly from websites to your computer."
                />
              )}
            </div>
          </>
        )}

        {sidebar.panel === 'notes' && (
          <>
            <div className="sidebar-title-row">
              <h2>Notes</h2>
              <span className="local-badge">Local</span>
            </div>
            <textarea
              className="sidebar-notes"
              value={note}
              placeholder="Notes stay on this device…"
              onChange={(event) => setNote(event.target.value)}
              onBlur={() => onUpdate({ newTab: { notes: note } })}
            />
          </>
        )}

        {sidebar.panel === 'workspaces' && (
          <>
            <div className="sidebar-title-row">
              <h2>Workspaces</h2>
              <IconButton label="New workspace" onClick={onNewWorkspace}>
                <Plus size={15} />
              </IconButton>
            </div>
            <div className="sidebar-list">
              {state.workspaces.map((workspace) => (
                <button
                  key={workspace.id}
                  className={`sidebar-workspace ${workspace.id === state.activeWorkspaceId ? 'is-active' : ''}`}
                  onClick={() => onSwitchWorkspace(workspace.id)}
                >
                  <span className="workspace-dot" style={{ background: workspace.color }} />
                  <span>
                    <strong>{workspace.name}</strong>
                    <small>{workspace.id === state.activeWorkspaceId ? 'Current workspace' : 'Switch workspace'}</small>
                  </span>
                </button>
              ))}
            </div>
            <button className="sidebar-new-workspace" onClick={onNewWorkspace}>
              <Plus size={15} /> New workspace
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
