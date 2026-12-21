import { useMemo, useState } from 'react';
import {
  Bookmark,
  Download,
  ExternalLink,
  Folder,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Bookmark as BookmarkType, Tab } from '../types';
import { invoke } from '../lib/api';
import { hostFromUrl } from '../lib/format';
import { Favicon } from '../components/Favicon';
import { PanelShell } from '../components/PanelShell';
import { DropdownMenu } from '../components/DropdownMenu';
import { EmptyState, IconButton, Modal, TextInput } from '../components/ui';

type Props = {
  bookmarks: BookmarkType[];
  currentTab: Tab | null;
  onClose?: () => void;
  onNavigate: (url: string) => void;
  onRefresh: () => Promise<void> | void;
  onOverlayChange: (open: boolean) => void;
};

export function BookmarksPanel({
  bookmarks,
  currentTab,
  onClose,
  onNavigate,
  onRefresh,
  onOverlayChange,
}: Props) {
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('All');
  const [editing, setEditing] = useState<BookmarkType | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', url: '', folder: 'Favorites' });
  const [menu, setMenu] = useState<{ x: number; y: number; bookmark: BookmarkType } | null>(null);

  const folders = useMemo(
    () => ['All', ...Array.from(new Set(bookmarks.map((bookmark) => bookmark.folder)))],
    [bookmarks],
  );
  const filtered = useMemo(
    () =>
      bookmarks.filter((bookmark) => {
        const matchesFolder = folder === 'All' || bookmark.folder === folder;
        const matchesQuery = (bookmark.title + bookmark.url).toLowerCase().includes(query.toLowerCase());
        return matchesFolder && matchesQuery;
      }),
    [bookmarks, folder, query],
  );
  const canBookmarkCurrent = Boolean(currentTab && !currentTab.isInternal && currentTab.url);

  const openCreate = (bookmark?: BookmarkType) => {
    if (bookmark) {
      setEditing(bookmark);
      setForm({ title: bookmark.title, url: bookmark.url, folder: bookmark.folder });
    } else {
      setEditing(null);
      setForm({ title: '', url: '', folder: folder === 'All' ? 'Favorites' : folder });
    }
    setCreating(true);
  };

  const save = async () => {
    if (!form.title.trim() || !form.url.trim()) return;
    const url = /^https?:\/\//i.test(form.url) ? form.url : `https://${form.url}`;
    if (editing) await invoke('bookmarks:update', { id: editing.id, ...form, url });
    else await invoke('bookmarks:add', { ...form, url });
    await onRefresh();
    setCreating(false);
  };

  const addCurrent = async () => {
    if (!currentTab) return;
    await invoke('bookmarks:add', {
      title: currentTab.title,
      url: currentTab.url,
      folder: folder === 'All' ? 'Favorites' : folder,
    });
    await onRefresh();
  };

  const remove = async (id: string) => {
    await invoke('bookmarks:remove', { id });
    await onRefresh();
  };

  return (
    <PanelShell
      title="Bookmarks"
      subtitle="Saved locally. Import and export standard bookmark HTML."
      onClose={onClose}
      actions={
        <>
          <button className="button secondary" onClick={() => invoke('bookmarks:import').then(onRefresh)}>
            <Upload size={15} /> Import
          </button>
          <button className="button secondary" onClick={() => invoke('bookmarks:export')}>
            <Download size={15} /> Export
          </button>
        </>
      }
    >
      <div className="manager-toolbar">
        <div className="search-box">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search bookmarks"
          />
        </div>
        <button
          className="button primary"
          disabled={!canBookmarkCurrent}
          onClick={addCurrent}
          aria-label={canBookmarkCurrent ? 'Add the current page' : 'Open a website to bookmark it'}
        >
          <Plus size={15} /> Add current page
        </button>
        <button className="button secondary" onClick={() => openCreate()}>
          <FolderPlus size={15} /> Add bookmark
        </button>
      </div>

      <div className="manager-layout">
        <nav className="folder-nav">
          <p className="eyebrow">Folders</p>
          {folders.map((item) => (
            <button
              key={item}
              className={`folder-button ${folder === item ? 'is-active' : ''}`}
              onClick={() => setFolder(item)}
            >
              <Folder size={15} />
              <span>{item}</span>
              <small>
                {item === 'All' ? bookmarks.length : bookmarks.filter((bookmark) => bookmark.folder === item).length}
              </small>
            </button>
          ))}
        </nav>
        <section className="manager-list">
          {filtered.length ? (
            filtered.map((bookmark) => (
              <div className="bookmark-row" key={bookmark.id}>
                <Favicon url={bookmark.url} size={24} />
                <button className="bookmark-main" onClick={() => onNavigate(bookmark.url)}>
                  <strong>{bookmark.title}</strong>
                  <span>{bookmark.url}</span>
                </button>
                <span className="bookmark-folder">{bookmark.folder}</span>
                <IconButton
                  label="Bookmark actions"
                  onClick={(event) => {
                    setMenu({ x: event.clientX, y: event.clientY, bookmark });
                    onOverlayChange(true);
                  }}
                >
                  <MoreHorizontal size={16} />
                </IconButton>
              </div>
            ))
          ) : (
            <EmptyState
              icon={<Bookmark size={24} />}
              title={query ? 'No matching bookmarks' : 'This folder is empty'}
              description={query ? 'Try a different search.' : 'Save pages as you browse with Ctrl+D or the star icon.'}
            />
          )}
        </section>
      </div>

      {menu && (
        <DropdownMenu
          x={menu.x}
          y={menu.y}
          items={[
            { label: 'Open in this tab', icon: ExternalLink, onClick: () => onNavigate(menu.bookmark.url) },
            { label: 'Edit bookmark', icon: Pencil, onClick: () => openCreate(menu.bookmark) },
            {
              label: 'Delete bookmark',
              icon: Trash2,
              danger: true,
              onClick: () => remove(menu.bookmark.id),
            },
          ]}
          onClose={() => {
            setMenu(null);
            onOverlayChange(false);
          }}
        />
      )}

      {creating && (
        <Modal
          title={editing ? 'Edit bookmark' : 'Add bookmark'}
          onClose={() => setCreating(false)}
          width={470}
          footer={
            <>
              <button className="button secondary" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button className="button primary" onClick={save} disabled={!form.title || !form.url}>
                {editing ? 'Save changes' : 'Add bookmark'}
              </button>
            </>
          }
        >
          <div className="form-stack">
            <label>
              Name
              <TextInput
                autoFocus
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
              />
            </label>
            <label>
              Address
              <TextInput
                value={form.url}
                onChange={(event) => setForm({ ...form, url: event.target.value })}
                placeholder="https://example.com"
              />
            </label>
            <label>
              Folder
              <TextInput
                value={form.folder}
                list="bookmark-folders"
                onChange={(event) => setForm({ ...form, folder: event.target.value })}
              />
              <datalist id="bookmark-folders">
                {folders.filter((item) => item !== 'All').map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </label>
            {form.url && (
              <p className="dialog-hint">
                <Favicon url={form.url} size={14} /> {hostFromUrl(form.url) || 'New bookmark'}
              </p>
            )}
          </div>
        </Modal>
      )}
    </PanelShell>
  );
}
