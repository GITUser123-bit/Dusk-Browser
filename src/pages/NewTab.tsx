import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  CloudSun,
  GripVertical,
  ImagePlus,
  LayoutGrid,
  Pencil,
  Plus,
  ArrowLeft,
  RotateCcw,
  Search,
  Settings2,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { Bookmark, HistoryEntry, NewTabShortcut, Settings } from '../types';
import { hostFromUrl, initials } from '../lib/format';
import { readableDomain, resolveTheme } from '../lib/theme';
import { invoke } from '../lib/api';
import { Favicon } from '../components/Favicon';
import { Logo } from '../components/Logo';
import { IconButton, Modal, TextInput, Toggle } from '../components/ui';
import { Select } from '../components/Select';

type Props = {
  settings: Settings;
  history: HistoryEntry[];
  bookmarks: Bookmark[];
  onNavigate: (input: string) => void;
  onSettings: (section?: string) => void;
  onUpdate: (patch: Record<string, unknown>) => void;
};

const BACKGROUNDS = [
  { name: 'Default', value: '', color: '#171717' },
  { name: 'Dusk violet', value: 'radial-gradient(1100px 620px at 75% 5%, #352b4f 0%, transparent 60%), linear-gradient(160deg, #171717, #121012 70%)', color: '#2b2440' },
  { name: 'Still water', value: 'radial-gradient(900px 540px at 20% 15%, #173334 0%, transparent 64%), linear-gradient(155deg, #111719, #0e1416)', color: '#173334' },
  { name: 'Warm ash', value: 'radial-gradient(900px 600px at 82% 20%, #3a2a20 0%, transparent 62%), linear-gradient(160deg, #181412, #12100f)', color: '#3a2a20' },
  { name: 'Night sky', value: 'radial-gradient(1px 1px at 20% 30%, #ffffff55 0 1px, transparent 1px), radial-gradient(1px 1px at 70% 20%, #ffffff44 0 1px, transparent 1px), radial-gradient(1000px 600px at 50% 100%, #20283b 0%, transparent 70%), linear-gradient(180deg, #0e1118, #15161b)', color: '#20283b' },
];

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Rain showers',
  82: 'Heavy showers',
  95: 'Thunderstorm',
};

function greeting(hour: number) {
  if (hour < 5) return 'Still awake';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function makeCalendar(year: number, month: number) {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const start = (first.getDay() + 6) % 7;
  return Array.from({ length: start + days }, (_, index) =>
    index < start ? null : index - start + 1,
  );
}

type LayoutSlot = 'left' | 'center' | 'right' | 'bottom';
type LayoutOrder = Record<LayoutSlot, string[]>;

const EDITOR_ITEM_LABELS: Record<string, string> = {
  hero: 'Clock and search',
  tiles: 'Shortcut tiles',
  notes: 'Notes',
  weather: 'Weather',
  calendar: 'Calendar',
  frequent: 'Frequently visited',
};

function defaultLayoutOrder(): LayoutOrder {
  return {
    left: ['notes', 'weather', 'calendar'],
    center: ['hero', 'tiles'],
    right: [],
    bottom: ['frequent'],
  };
}

function normalizeLayoutOrder(input?: Partial<LayoutOrder> | null): LayoutOrder {
  const out = defaultLayoutOrder();
  const seen = new Set<string>();
  (['left', 'center', 'right', 'bottom'] as LayoutSlot[]).forEach((slot) => {
    const list = Array.isArray(input?.[slot]) ? input![slot]! : [];
    out[slot] = list.filter((id) => {
      if (!EDITOR_ITEM_LABELS[id] || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  });
  (['hero', 'tiles', 'notes', 'weather', 'calendar', 'frequent'] as const).forEach((id) => {
    if (!seen.has(id)) {
      const home: LayoutSlot = id === 'notes' || id === 'weather' || id === 'calendar' ? 'left' : id === 'frequent' ? 'bottom' : 'center';
      out[home].push(id);
      seen.add(id);
    }
  });
  return out;
}

function cloneLayoutOrder(order: LayoutOrder): LayoutOrder {
  return { left: [...order.left], center: [...order.center], right: [...order.right], bottom: [...order.bottom] };
}

export function NewTab({ settings, history, bookmarks, onNavigate, onSettings, onUpdate }: Props) {
  const [now, setNow] = useState(new Date());
  const [query, setQuery] = useState('');
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const tabBarPosition = settings.appearance.tabBarPosition || 'top';
  const sidebarSettings = settings.appearance.sidebar;
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [shortcutTitle, setShortcutTitle] = useState('');
  const [shortcutUrl, setShortcutUrl] = useState('');
  const [editingShortcutId, setEditingShortcutId] = useState<string | null>(null);
  const [shortcutPicture, setShortcutPicture] = useState('');
  const [shortcutZoom, setShortcutZoom] = useState(100);
  const [shortcutOffsetX, setShortcutOffsetX] = useState(0);
  const [shortcutOffsetY, setShortcutOffsetY] = useState(0);
  const [shortcutLink, setShortcutLink] = useState('');
  const [shortcutError, setShortcutError] = useState('');
  const [tileDragId, setTileDragId] = useState<string | null>(null);
  const [tileOverId, setTileOverId] = useState<string | null>(null);
  const tileRefs = useRef<Partial<Record<string, HTMLElement | null>>>({});
  const shortcutFileRef = useRef<HTMLInputElement>(null);
  const initialOrderRef = useRef<string[] | null>(null);
  const previewDragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [note, setNote] = useState(settings.appearance.newTab.notes || '');
  const [weather, setWeather] = useState<{ temp: number; code: number; place: string } | null>(null);
  const [weatherError, setWeatherError] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftOrder, setDraftOrder] = useState<LayoutOrder | null>(null);
  const [overSlot, setOverSlot] = useState<LayoutSlot | null>(null);
  const [cityDraft, setCityDraft] = useState(settings.appearance.newTab.widgets.city || '');
  const [layoutSavedNote, setLayoutSavedNote] = useState(false);
  const newTab = settings.appearance.newTab;
  // The page background decides the text colour, not the app theme alone.
  // A dark background keeps white text in dark and light theme. A light
  // background or a light photo gets dark text so the text stays readable.
  const [pageTextDark, setPageTextDark] = useState(false);
  useEffect(() => {
    const bg = newTab.background;
    const isPhoto = bg.startsWith('data:');
    const firstColor = (bg.match(/#[0-9a-f]{6}\b/i) || [])[0] || '';
    const rgb = firstColor ? parseInt(firstColor.slice(1), 16) : null;
    const red = rgb !== null ? (rgb >> 16) & 255 : 0;
    const green = rgb !== null ? (rgb >> 8) & 255 : 0;
    const blue = rgb !== null ? rgb & 255 : 0;
    const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
    setPageTextDark(luminance > 0.72 && !isPhoto);
    if (!isPhoto) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let sum = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          sum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
          count += 1;
        }
        if (!cancelled && count > 0) setPageTextDark(sum / count > 0.72);
      } catch {
        if (!cancelled) setPageTextDark(false);
      }
    };
    img.onerror = () => { if (!cancelled) setPageTextDark(false); };
    img.src = bg;
    return () => { cancelled = true; };
  }, [newTab.background]);
  const layoutSavedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slotRefs = useRef<Partial<Record<LayoutSlot, HTMLDivElement | null>>>({});
  const itemRefs = useRef<Partial<Record<string, HTMLElement | null>>>({});
  const draftRef = useRef<LayoutOrder | null>(null);
  const dragRef = useRef<{ id: string; cleanup: () => void } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000 * 10);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setNote(settings.appearance.newTab.notes || '');
  }, [settings.appearance.newTab.notes]);

  useEffect(() => {
    setCityDraft(settings.appearance.newTab.widgets.city || '');
  }, [settings.appearance.newTab.widgets.city]);

  useEffect(() => {
    if (!newTab.widgets.weather || !newTab.widgets.city) {
      setWeather(null);
      return;
    }
    let cancelled = false;
    const run = async () => {
      try {
        setWeatherError('');
        const city = encodeURIComponent(newTab.widgets.city);
        const geoResponse = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${city}&count=1&language=en&format=json`,
        );
        if (!geoResponse.ok) throw new Error('Could not find that city.');
        const geo = await geoResponse.json();
        const place = geo.results?.[0];
        if (!place) throw new Error('Could not find that city.');
        const response = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&timezone=auto`,
        );
        if (!response.ok) throw new Error('Weather service unavailable.');
        const data = await response.json();
        if (!cancelled) {
          setWeather({
            temp: Math.round(data.current.temperature_2m),
            code: data.current.weather_code,
            place: place.name,
          });
        }
      } catch (error) {
        if (!cancelled) setWeatherError(error instanceof Error ? error.message : 'Weather unavailable.');
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [newTab.widgets.weather, newTab.widgets.city]);

  const frequent = useMemo(() => {
    const counts = new Map<string, { url: string; title: string; count: number }>();
    for (const entry of history) {
      if (!/^https?:/.test(entry.url)) continue;
      const host = hostFromUrl(entry.url);
      if (!host) continue;
      const existing = counts.get(host);
      if (existing) existing.count += 1;
      else counts.set(host, { url: entry.url, title: entry.title || host, count: 1 });
    }
    return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  }, [history]);

  const time = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: !newTab.clock24h,
  });
  const date = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  const calendar = makeCalendar(now.getFullYear(), now.getMonth());
  const monthName = now.toLocaleDateString(undefined, { month: 'long' });

  const savedOrder = normalizeLayoutOrder(newTab.layout?.slots as Partial<LayoutOrder> | null | undefined);
  const visibleOrder = editing && draftOrder ? draftOrder : savedOrder;
  const visibleItem = (id: string) => {
    if (id === 'hero') return newTab.showClock || newTab.showDate || newTab.showSearch;
    if (id === 'tiles') return newTab.showShortcuts;
    if (id === 'frequent') return newTab.showFrequent && frequent.length > 0;
    if (id === 'notes') return newTab.widgets.notes;
    if (id === 'weather') return newTab.widgets.weather;
    if (id === 'calendar') return newTab.widgets.calendar;
    return false;
  };
  const itemInSlot = (slot: LayoutSlot, id: string) => visibleOrder[slot].filter(visibleItem).includes(id);
  const findSlotOf = (order: LayoutOrder, id: string): LayoutSlot => {
    for (const slot of ['left', 'center', 'right', 'bottom'] as LayoutSlot[]) {
      if (order[slot].includes(id)) return slot;
    }
    return 'center';
  };
  const stopItemDrag = () => {
    dragRef.current?.cleanup();
    dragRef.current = null;
    setDragging(null);
    setOverSlot(null);
  };
  const enterEditor = () => {
    initialOrderRef.current = newTab.shortcuts.map((item) => item.id);
    const current = cloneLayoutOrder(savedOrder);
    draftRef.current = current;
    setDraftOrder(current);
    setEditing(true);
  };
  const leaveEditor = () => {
    stopItemDrag();
    draftRef.current = null;
    setDraftOrder(null);
    setEditing(false);
    setOverSlot(null);
  };
  const showLayoutSaved = () => {
    setLayoutSavedNote(true);
    if (layoutSavedTimer.current) clearTimeout(layoutSavedTimer.current);
    layoutSavedTimer.current = setTimeout(() => setLayoutSavedNote(false), 2000);
  };
  const setDefaultLayout = () => {
    const next = defaultLayoutOrder();
    draftRef.current = next;
    setDraftOrder(cloneLayoutOrder(next));
    onUpdate({ newTab: { layout: null } });
  };
  const persistLayout = (slots: LayoutOrder) => {
    const clean = normalizeLayoutOrder(slots);
    onUpdate({ newTab: { layout: { slots: clean, row: 0 } } });
  };
  const commitDrop = (order: LayoutOrder) => {
    const clean = normalizeLayoutOrder(order);
    draftRef.current = clean;
    setDraftOrder(cloneLayoutOrder(clean));
    persistLayout(clean);
    showLayoutSaved();
  };
  const saveLayout = () => {
    if (!draftRef.current) return;
    persistLayout(draftRef.current);
    leaveEditor();
    showLayoutSaved();
  };
  const heroRef = useRef<HTMLDivElement>(null);
  const tilesRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!editing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dragging) leaveEditor();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, dragging]);
  useEffect(() => {
    return () => stopItemDrag();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const startItemDrag = (event: React.PointerEvent, id: string) => {
    if (!editing) return;
    const target = itemRefs.current[id];
    if (!target) return;
    const tag = (event.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return;
    event.preventDefault();
    stopItemDrag();
    const startX = event.clientX;
    const startY = event.clientY;
    const rect = target.getBoundingClientRect();
    const grabDX = startX - rect.left;
    const grabDY = startY - rect.top;
    const width = rect.width;
    const height = rect.height;
    let moved = false;
    const former = {
      position: target.style.position,
      left: target.style.left,
      top: target.style.top,
      width: target.style.width,
      zIndex: target.style.zIndex,
      pointerEvents: target.style.pointerEvents,
      margin: target.style.margin,
    };
    target.dataset.dragId = id;
    target.classList.add('is-dragging-widget');
    target.style.position = 'fixed';
    target.style.left = `${rect.left}px`;
    target.style.top = `${rect.top}px`;
    target.style.width = `${width}px`;
    target.style.zIndex = '1200';
    target.style.pointerEvents = 'none';
    target.style.margin = '0';
    setDragging(id);
    const slotAt = (x: number, y: number): LayoutSlot | null => {
      let best: LayoutSlot | null = null;
      let bestScore = Infinity;
      for (const slot of ['left', 'center', 'right', 'bottom'] as LayoutSlot[]) {
        const el = slotRefs.current[slot];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const inside = x >= r.left - 14 && x <= r.right + 14 && y >= r.top - 14 && y <= r.bottom + 14;
        const cx = Math.max(r.left, Math.min(r.right, x));
        const cy = Math.max(r.top, Math.min(r.bottom, y));
        const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        const score = (inside ? -1 : 0) + d2;
        if (score < bestScore) { bestScore = score; best = slot; }
      }
      return best;
    };
    let lastX = startX;
    let lastY = startY;
    const onMove = (moveEvent: PointerEvent) => {
      lastX = moveEvent.clientX;
      lastY = moveEvent.clientY;
      if (Math.abs(moveEvent.clientX - startX) + Math.abs(moveEvent.clientY - startY) > 4) moved = true;
      if (!moved) return;
      const maxLeft = Math.max(8, window.innerWidth - width - 8);
      const maxTop = Math.max(8, window.innerHeight - height - 8);
      const left = Math.max(8, Math.min(maxLeft, moveEvent.clientX - grabDX));
      const top = Math.max(8, Math.min(maxTop, moveEvent.clientY - grabDY));
      target.style.left = `${left}px`;
      target.style.top = `${top}px`;
      target.style.transform = 'rotate(1.2deg) scale(1.02)';
      const slot = slotAt(moveEvent.clientX, moveEvent.clientY);
      setOverSlot((prev) => (prev === slot ? prev : slot));
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
      if (target.isConnected) {
        target.style.position = former.position;
        target.style.left = former.left;
        target.style.top = former.top;
        target.style.width = former.width;
        target.style.zIndex = former.zIndex;
        target.style.pointerEvents = former.pointerEvents;
        target.style.margin = former.margin;
        target.style.transform = '';
      }
      target.classList.remove('is-dragging-widget');
      delete target.dataset.dragId;
    };
    const onUp = () => {
      const slot = moved ? slotAt(lastX, lastY) : null;
      cleanup();
      dragRef.current = null;
      setDragging(null);
      setOverSlot(null);
      if (!moved || !slot || !draftRef.current) return;
      const order = cloneLayoutOrder(draftRef.current);
      const from = findSlotOf(order, id);
      order[from] = order[from].filter((entry) => entry !== id);
      order[slot].push(id);
      commitDrop(order);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
    dragRef.current = { id, cleanup };
  };
  const renderHero = () => (
    <div
      ref={(el) => { heroRef.current = el; itemRefs.current.hero = el; }}
      className={`newtab-hero nt-item ${editing ? 'is-editable' : ''} ${dragging === 'hero' ? 'is-drag-source' : ''}`}
      data-item-id="hero"
      onPointerDown={(event) => startItemDrag(event, 'hero')}
    >
      {editing && <span className="nt-drag-handle" aria-hidden="true"><GripVertical size={14} /> {EDITOR_ITEM_LABELS.hero}</span>}
      <div className="newtab-greeting-row">
        <p className="newtab-greeting">{greeting(now.getHours())}</p>
      </div>
      {newTab.showClock && <h1 className="newtab-clock">{time}</h1>}
      {newTab.showDate && <p className="newtab-date">{date}</p>}
      {newTab.showSearch && (
        <form className="newtab-search" onSubmit={submitSearch}>
          <Search size={18} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search with ${settings.general.searchEngine === 'duckduckgo' ? 'DuckDuckGo' : settings.general.searchEngine === 'google' ? 'Google' : settings.general.searchEngine === 'bing' ? 'Bing' : settings.general.searchEngine === 'brave' ? 'Brave' : 'Ecosia'}`}
            aria-label="Search the web"
          />
          <button type="submit" className="newtab-search-button" aria-label="Search">
            <ArrowRight size={17} />
          </button>
        </form>
      )}
    </div>
  );
  const customPictureStyle = (shortcut: NewTabShortcut): React.CSSProperties => ({
    transform: `translate(${shortcut.offsetX || 0}px, ${shortcut.offsetY || 0}px) scale(${(shortcut.zoom || 100) / 100})`,
  });
  const resetOrder = () => {
    const order = initialOrderRef.current;
    if (!order) return;
    const byId = new Map(newTab.shortcuts.map((item) => [item.id, item]));
    const next = order.map((id) => byId.get(id)).filter(Boolean) as NewTabShortcut[];
    for (const item of newTab.shortcuts) if (!next.includes(item)) next.push(item);
    onUpdate({ newTab: { shortcuts: next } });
  };
  const flipTiles = (before: Map<string, DOMRect>) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      for (const [id, rect] of before) {
        const el = tileRefs.current[id];
        if (!el || !el.isConnected) continue;
        const nowRect = el.getBoundingClientRect();
        const dx = rect.left - nowRect.left;
        const dy = rect.top - nowRect.top;
        if (!dx && !dy) continue;
        el.style.transition = 'none';
        el.style.transform = `translate(${dx}px, ${dy}px)`;
        el.style.zIndex = '2';
        requestAnimationFrame(() => {
          el.style.transition = 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)';
          el.style.transform = '';
          window.setTimeout(() => { el.style.transition = ''; el.style.zIndex = ''; }, 240);
        });
      }
    }));
  };
  const moveShortcutAnimated = (id: string, toIndex: number) => {
    const before = new Map<string, DOMRect>();
    for (const item of newTab.shortcuts) {
      const el = tileRefs.current[item.id];
      if (el) before.set(item.id, el.getBoundingClientRect());
    }
    moveShortcut(id, toIndex);
    window.setTimeout(() => flipTiles(before), 30);
  };
  const renderTiles = () => (
    <section
      ref={(el) => { tilesRef.current = el; itemRefs.current.tiles = el; }}
      className={`shortcut-section nt-item ${editing ? 'is-editable' : ''} ${dragging === 'tiles' ? 'is-drag-source' : ''}`}
      data-item-id="tiles"
      onPointerDown={(event) => startItemDrag(event, 'tiles')}
    >
      {editing && <span className="nt-drag-handle" aria-hidden="true"><GripVertical size={14} /> {EDITOR_ITEM_LABELS.tiles}</span>}
      {editing && (
        <div className="shortcut-order-bar">
          <span>Drag a tile to a new place.</span>
          <button type="button" className="soft-button" onClick={resetOrder}>Reset order</button>
        </div>
      )}
      <div className="shortcut-grid">
        {newTab.shortcuts.map((shortcut, index) => (
          <div
            className={`shortcut-tile-wrap ${tileOverId === shortcut.id && tileDragId && tileDragId !== shortcut.id ? 'is-drop-target' : ''} ${tileDragId === shortcut.id ? 'is-drag-source' : ''}`}
            key={shortcut.id}
            ref={(el) => { tileRefs.current[shortcut.id] = el; }}
            draggable={editing}
            onDragStart={(event) => {
              setTileDragId(shortcut.id);
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', shortcut.id);
            }}
            onDragEnd={() => { setTileDragId(null); setTileOverId(null); }}
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (tileOverId !== shortcut.id) setTileOverId(shortcut.id); }}
            onDrop={(event) => {
              event.preventDefault();
              const id = event.dataTransfer.getData('text/plain') || tileDragId;
              if (id && id !== shortcut.id) moveShortcutAnimated(id, index);
              setTileDragId(null); setTileOverId(null);
            }}
          >
            <button
              className="shortcut-tile"
              style={{ animationDelay: `${index * 45}ms` }}
              aria-label={shortcut.title}
              onClick={() => { if (!editing) onNavigate(shortcut.url); }}
              onContextMenu={(event) => {
                event.preventDefault();
                openShortcutEditor(shortcut);
              }}
            >
              <span className="shortcut-logo-wrap">
                {shortcut.picture ? (
                  <img className="shortcut-custom-img" src={shortcut.picture} alt="" draggable={false} referrerPolicy="no-referrer" style={customPictureStyle(shortcut)} />
                ) : (
                  <Favicon url={shortcut.url} size={56} fill adaptiveColors={newTab.adaptiveTileColors !== false} showLogos={newTab.showSiteLogos !== false} themeAccent={resolveTheme(settings, window.matchMedia('(prefers-color-scheme: dark)').matches).accent} />
                )}
              </span>
              <span className="shortcut-title">{shortcut.title}</span>
            </button>
            <span
              className="shortcut-edit-chip"
              role="button"
              tabIndex={0}
              aria-label={`Edit ${shortcut.title}`}
              title="Edit shortcut"
              onClick={(event) => { event.preventDefault(); event.stopPropagation(); openShortcutEditor(shortcut); }}
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openShortcutEditor(shortcut); } }}
            >
              <Pencil size={12} />
            </span>
          </div>
        ))}
        <button className="shortcut-tile shortcut-add" onClick={() => { if (!editing) openShortcutEditor(null); }}>
          <span className="shortcut-logo-wrap shortcut-add-disc">
            <Plus size={26} />
          </span>
          <span className="shortcut-title">Add</span>
        </button>
      </div>
    </section>
  );
  const renderWidget = (id: string) => {
    if (id === 'notes' && newTab.widgets.notes) {
      return (
        <article
          key={id}
          ref={(el) => { itemRefs.current.notes = el; }}
          className={`newtab-widget notes-widget nt-item ${editing ? 'is-editable' : ''} ${dragging === 'notes' ? 'is-drag-source' : ''}`}
          data-item-id="notes"
          onPointerDown={(event) => startItemDrag(event, 'notes')}
        >
          {editing && <span className="nt-drag-handle" aria-hidden="true"><GripVertical size={14} /> Notes</span>}
          <header>
            <span><StickyNote size={15} /> Notes</span>
            <span className="widget-meta">Saved locally</span>
          </header>
          <textarea
            value={note}
            placeholder="A quiet place for a thought…"
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => onUpdate({ newTab: { notes: note } })}
          />
        </article>
      );
    }
    if (id === 'calendar' && newTab.widgets.calendar) {
      return (
        <article
          key={id}
          ref={(el) => { itemRefs.current.calendar = el; }}
          className={`newtab-widget calendar-widget nt-item ${editing ? 'is-editable' : ''} ${dragging === 'calendar' ? 'is-drag-source' : ''}`}
          data-item-id="calendar"
          onPointerDown={(event) => startItemDrag(event, 'calendar')}
        >
          {editing && <span className="nt-drag-handle" aria-hidden="true"><GripVertical size={14} /> Calendar</span>}
          <header>
            <span><CalendarDays size={15} /> {monthName}</span>
            <span className="widget-meta">{now.getFullYear()}</span>
          </header>
          <div className="calendar-week">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => (<span key={`${day}-${index}`}>{day}</span>))}
          </div>
          <div className="calendar-days">
            {calendar.map((day, index) => (
              <span key={index} className={`${day === now.getDate() ? 'is-today' : ''} ${day ? '' : 'is-blank'}`}>{day || ''}</span>
            ))}
          </div>
        </article>
      );
    }
    if (id === 'weather' && newTab.widgets.weather) {
      return (
        <article
          key={id}
          ref={(el) => { itemRefs.current.weather = el; }}
          className={`newtab-widget weather-widget nt-item ${editing ? 'is-editable' : ''} ${dragging === 'weather' ? 'is-drag-source' : ''}`}
          data-item-id="weather"
          onPointerDown={(event) => startItemDrag(event, 'weather')}
        >
          {editing && <span className="nt-drag-handle" aria-hidden="true"><GripVertical size={14} /> Weather</span>}
          <header>
            <span><CloudSun size={15} /> Weather</span>
            <span className="widget-meta">Open-Meteo</span>
          </header>
          <div className="weather-city-row">
            <input
              value={cityDraft}
              placeholder="Type a city, then press Enter"
              aria-label="Weather city"
              onChange={(event) => setCityDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  const value = cityDraft.trim();
                  if (value) onUpdate({ newTab: { widgets: { city: value } } });
                }
              }}
              onBlur={() => {
                const value = cityDraft.trim();
                if (value && value !== newTab.widgets.city) onUpdate({ newTab: { widgets: { city: value } } });
              }}
            />
          </div>
          {!newTab.widgets.city ? (
            <div className="weather-empty">
              <p>Type a city in the box above to see the weather at once.</p>
              <button className="text-button" onClick={() => onSettings('appearance')}>All new-tab settings</button>
            </div>
          ) : weather ? (
            <div className="weather-now">
              <strong>{weather.temp}°</strong>
              <div>
                <span>{WEATHER_CODES[weather.code] || 'Current weather'}</span>
                <small>{weather.place}</small>
              </div>
            </div>
          ) : (
            <p className="widget-note">{weatherError || 'Fetching local weather…'}</p>
          )}
          <p className="widget-service-note">This optional widget sends the city name to Open-Meteo.</p>
        </article>
      );
    }
    if (id === 'frequent' && newTab.showFrequent && frequent.length > 0) {
      return (
        <section
          key={id}
          ref={(el) => { itemRefs.current.frequent = el; }}
          className={`frequent-strip nt-item ${editing ? 'is-editable' : ''} ${dragging === 'frequent' ? 'is-drag-source' : ''}`}
          data-item-id="frequent"
          onPointerDown={(event) => startItemDrag(event, 'frequent')}
        >
          {editing && <span className="nt-drag-handle" aria-hidden="true"><GripVertical size={14} /> Frequently visited</span>}
          <span className="frequent-label">Frequently visited</span>
          {frequent.map((item) => (
            <button key={item.url} onClick={() => { if (!editing) onNavigate(item.url); }} aria-label={item.url}>
              <Favicon url={item.url} size={13} />
              {hostFromUrl(item.url)}
            </button>
          ))}
        </section>
      );
    }
    if (id === 'hero') return renderHero();
    if (id === 'tiles') return renderTiles();
    return null;
  };
  const renderSlot = (slot: LayoutSlot) => (
    <div ref={(el) => { slotRefs.current[slot] = el; }} className={`nt-slot nt-slot-${slot} ${editing ? 'is-editing' : ''} ${overSlot === slot && dragging ? 'is-drop-target' : ''}`} data-slot={slot}>
      {visibleOrder[slot].map((id) => (itemInSlot(slot, id) ? renderWidget(id) : null))}
      {editing && visibleOrder[slot].filter(visibleItem).length === 0 && (<div className="nt-slot-empty">{slot === 'left' ? 'Left column' : slot === 'center' ? 'Centre column' : slot === 'right' ? 'Right column' : 'Bottom row'}</div>)}
    </div>
  );
  const slotShouldShow = (slot: LayoutSlot) => editing || visibleOrder[slot].some(visibleItem);
  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    onNavigate(query);
    setQuery('');
  };

  const uploadBackground = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => onUpdate({ newTab: { background: String(reader.result || '') } });
    reader.readAsDataURL(file);
  };

  const openShortcutEditor = (shortcut: NewTabShortcut | null) => {
    setEditingShortcutId(shortcut ? shortcut.id : 'new');
    setShortcutTitle(shortcut ? shortcut.title : '');
    setShortcutUrl(shortcut ? shortcut.url : '');
    setShortcutPicture(shortcut?.picture || '');
    setShortcutZoom(shortcut?.zoom || 100);
    setShortcutOffsetX(shortcut?.offsetX || 0);
    setShortcutOffsetY(shortcut?.offsetY || 0);
    setShortcutLink('');
    setShortcutError('');
    setShortcutOpen(true);
  };
  const closeShortcutEditor = () => { setShortcutOpen(false); setEditingShortcutId(null); setShortcutError(''); };
  const resetShortcutPicture = () => { setShortcutZoom(100); setShortcutOffsetX(0); setShortcutOffsetY(0); };
  const applyShortcutLink = () => {
    const link = shortcutLink.trim();
    if (!link) return;
    if (!/^(https?:|data:image\/)/i.test(link)) { setShortcutError('Paste an image link that starts with https:// or data:image.'); return; }
    setShortcutPicture(link); setShortcutError('');
  };
  const onShortcutFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setShortcutError('That picture is too large.'); return; }
    const reader = new FileReader();
    reader.onload = () => { setShortcutPicture(String(reader.result || '')); setShortcutError(''); };
    reader.readAsDataURL(file);
  };
  const pickShortcutPicture = async () => {
    try {
      const result = await invoke<string>('shortcuts:pick-picture');
      if (result) { setShortcutPicture(result); setShortcutError(''); }
    } catch (error) {
      setShortcutError(error instanceof Error ? error.message : 'Could not use that picture.');
    }
  };
  const saveShortcut = () => {
    if (!shortcutTitle.trim() || !shortcutUrl.trim()) return;
    const url = /^https?:\/\//i.test(shortcutUrl.trim()) ? shortcutUrl.trim() : `https://${shortcutUrl.trim()}`;
    const fields = {
      title: shortcutTitle.trim(),
      url,
      picture: shortcutPicture || undefined,
      zoom: shortcutZoom,
      offsetX: shortcutOffsetX,
      offsetY: shortcutOffsetY,
    };
    let next: NewTabShortcut[];
    if (editingShortcutId && editingShortcutId !== 'new') {
      next = newTab.shortcuts.map((item) => (item.id === editingShortcutId ? { ...item, ...fields } : item));
    } else {
      next = [...newTab.shortcuts, { id: `shortcut-${Date.now()}`, ...fields }];
    }
    onUpdate({ newTab: { shortcuts: next } });
    closeShortcutEditor();
    setShortcutTitle('');
    setShortcutUrl('');
    setShortcutPicture('');
    setShortcutZoom(100);
    setShortcutOffsetX(0);
    setShortcutOffsetY(0);
    setShortcutLink('');
  };

  const removeShortcut = (id: string) => {
    onUpdate({ newTab: { shortcuts: newTab.shortcuts.filter((shortcut) => shortcut.id !== id) } });
  };

  const moveShortcut = (id: string, toIndex: number) => {
    const from = newTab.shortcuts.findIndex((shortcut) => shortcut.id === id);
    if (from < 0) return;
    const next = [...newTab.shortcuts];
    const [item] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, item);
    onUpdate({ newTab: { shortcuts: next } });
  };

  return (
    <div
      className={`newtab ${pageTextDark ? 'is-page-light' : ''}`}
      style={
        newTab.background
          ? newTab.background.startsWith('data:')
            ? {
                backgroundImage: `linear-gradient(rgba(10,10,12,.45), rgba(10,10,12,.72)), url(${newTab.background})`,
              }
            : { background: newTab.background }
          : undefined
      }
    >
      <div className="newtab-noise" />
      {layoutSavedNote && (
        <div className="nt-layout-saved" role="status">Layout saved</div>
      )}

      <header className="newtab-header">
        <div className="newtab-brand">
          <Logo size={30} withWordmark />
        </div>
        <div className="newtab-header-actions">
          {!editing && (
            <button className="soft-button" onClick={enterEditor}>
              <Pencil size={14} />
              Edit
            </button>
          )}
          <button className="soft-button" onClick={() => setCustomizerOpen(true)}>
            <Settings2 size={14} />
            Customize
          </button>
        </div>
      </header>

      <main className={`newtab-main ${editing ? 'is-editing' : ''}`}>
        {editing && (
          <div className="nt-editor-bar" role="toolbar" aria-label="Layout editor">
            <span className="nt-editor-title"><Pencil size={14} /> Editing layout — drag a card to move it</span>
            <div className="nt-editor-actions">
              <button className="soft-button" onClick={setDefaultLayout}><RotateCcw size={14} /> Default</button>
              <button className="soft-button" onClick={saveLayout}><LayoutGrid size={14} /> Layout</button>
              <button className="soft-button is-primary" onClick={saveLayout}><Check size={14} /> Done</button>
            </div>
          </div>
        )}
        <div className="nt-layout">
          <div className="nt-row">
            {slotShouldShow('left') && renderSlot('left')}
            {slotShouldShow('center') && renderSlot('center')}
            {slotShouldShow('right') && renderSlot('right')}
          </div>
          {slotShouldShow('bottom') && renderSlot('bottom')}
        </div>
      </main>

      <footer className="newtab-footer">
        <span>Private by design. Your browsing data stays on this device.</span>
        <button onClick={() => onSettings('privacy')}>Privacy dashboard</button>
      </footer>

      {customizerOpen && (
        <Modal
          title="Customize your start page"
          subtitle="Changes are saved on this device and applied immediately."
          onClose={() => setCustomizerOpen(false)}
          width={620}
        >
          <div className="customizer-grid">
            <div className="setting-row">
              <div className="setting-copy"><strong>Tab bar position</strong><span>Where the row of open tabs sits.</span>
              </div>
              <Select
                value={tabBarPosition}
                onChange={(value) => onUpdate({ tabBarPosition: value })}
                options={[
                  { value: 'top', label: 'Top' },
                  { value: 'bottom', label: 'Bottom' },
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' },
                ]}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Show sidebar</strong><span>A thin bar of site icons on one side.</span>
              </div>
              <Toggle
                checked={sidebarSettings.enabled}
                onChange={(value) => onUpdate({ sidebar: { enabled: value } })}
                label="Show sidebar"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Sidebar position</strong><span>Left, Right, Top or Bottom. If that side is taken by the tab bar, the sidebar uses the free side by itself.</span>
              </div>
              <Select
                value={sidebarSettings.position}
                onChange={(value) => onUpdate({ sidebar: { position: value } })}
                options={[
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' },
                  { value: 'top', label: 'Top' },
                  { value: 'bottom', label: 'Bottom' },
                ]}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Clock</strong><span>Show the large clock on Dusk start.</span>
              </div>
              <Toggle
                checked={newTab.showClock}
                onChange={(value) => onUpdate({ newTab: { showClock: value } })}
                label="Show clock"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Date</strong><span>Show today's date below the clock.</span>
              </div>
              <Toggle
                checked={newTab.showDate}
                onChange={(value) => onUpdate({ newTab: { showDate: value } })}
                label="Show date"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>24-hour clock</strong><span>Use 24-hour time instead of AM and PM.</span>
              </div>
              <Toggle
                checked={newTab.clock24h}
                onChange={(value) => onUpdate({ newTab: { clock24h: value } })}
                label="24-hour clock"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Search bar</strong><span>Show search on the start page.</span>
              </div>
              <Toggle
                checked={newTab.showSearch}
                onChange={(value) => onUpdate({ newTab: { showSearch: value } })}
                label="Show search"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Shortcuts</strong><span>Show your shortcut tiles.</span>
              </div>
              <Toggle
                checked={newTab.showShortcuts}
                onChange={(value) => onUpdate({ newTab: { showShortcuts: value } })}
                label="Show shortcuts"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Adaptive tile colours</strong><span>Tile colours follow the Dusk theme and each site's brand colour.</span>
              </div>
              <Toggle
                checked={newTab.adaptiveTileColors !== false}
                onChange={(value) => onUpdate({ newTab: { adaptiveTileColors: value } })}
                label="Adaptive tile colours"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Show site logos</strong><span>Show each site's logo on its shortcut tile. Off shows a letter tile.
              </span></div>
              <Toggle
                checked={newTab.showSiteLogos !== false}
                onChange={(value) => onUpdate({ newTab: { showSiteLogos: value } })}
                label="Show site logos"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Frequently visited</strong><span>Off by default. Uses your local history only.</span>
              </div>
              <Toggle
                checked={newTab.showFrequent}
                onChange={(value) => onUpdate({ newTab: { showFrequent: value } })}
                label="Show frequently visited"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Calendar</strong><span>Show a small month calendar.</span>
              </div>
              <Toggle
                checked={newTab.widgets.calendar}
                onChange={(value) => onUpdate({ newTab: { widgets: { calendar: value } } })}
                label="Show calendar"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Notes</strong><span>A local notes card. Nothing is uploaded.</span>
              </div>
              <Toggle
                checked={newTab.widgets.notes}
                onChange={(value) => onUpdate({ newTab: { widgets: { notes: value } } })}
                label="Show notes"
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy"><strong>Weather</strong><span>Uses Open-Meteo and sends the city you enter.</span>
              </div>
              <Toggle
                checked={newTab.widgets.weather}
                onChange={(value) => onUpdate({ newTab: { widgets: { weather: value } } })}
                label="Show weather"
              />
            </div>
            {newTab.widgets.weather && (
              <div className="setting-row">
                <div className="setting-copy"><strong>Weather city</strong><span>City sent to the optional weather service.</span>
                </div>
                <TextInput
                  value={newTab.widgets.city}
                  placeholder="e.g. London"
                  onChange={(event) => onUpdate({ newTab: { widgets: { city: event.target.value } } })}
                />
              </div>
            )}
          </div>

          <div className="customizer-section">
            <h3>Background</h3>
            <div className="background-options">
              {BACKGROUNDS.map((background) => (
                <button
                  key={background.name}
                  className={`background-swatch ${newTab.background === background.value ? 'is-selected' : ''}`}
                  style={{ backgroundColor: background.color, backgroundImage: background.value || undefined }}
                  aria-label={background.name}
                  onClick={() => onUpdate({ newTab: { background: background.value } })}
                />
              ))}
              <button className="background-upload" onClick={() => fileRef.current?.click()}>
                <ImagePlus size={15} /> Upload
              </button>
              {newTab.background && (
                <button className="background-upload" onClick={() => onUpdate({ newTab: { background: '' } })}>
                  <Trash2 size={15} /> Clear
                </button>
              )}
            </div>
            <p className="fine-print">Images stay in your local profile and are never uploaded.</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => uploadBackground(event.target.files?.[0])}
            />
          </div>

          <div className="customizer-section">
            <h3>Widgets</h3>
            <div className="widget-toggles">
              <label>
                <Toggle
                  checked={newTab.widgets.weather}
                  onChange={(value) => onUpdate({ newTab: { widgets: { weather: value } } })}
                  label="Weather widget"
                />
                Weather
              </label>
              <label>
                <Toggle
                  checked={newTab.widgets.notes}
                  onChange={(value) => onUpdate({ newTab: { widgets: { notes: value } } })}
                  label="Notes widget"
                />
                Notes
              </label>
              <label>
                <Toggle
                  checked={newTab.widgets.calendar}
                  onChange={(value) => onUpdate({ newTab: { widgets: { calendar: value } } })}
                  label="Calendar widget"
                />
                Calendar
              </label>
            </div>
          </div>
        </Modal>
      )}

      {shortcutOpen && (
        <Modal
          title={editingShortcutId && editingShortcutId !== 'new' ? 'Edit shortcut' : 'Add a shortcut'}
          subtitle="Shortcuts are local to this profile. Right-click a tile to edit it."
          onClose={closeShortcutEditor}
          width={520}
          footer={
            <>
              <button className="button secondary" onClick={closeShortcutEditor}>
                Cancel
              </button>
              <button className="button danger" onClick={() => { if (editingShortcutId && editingShortcutId !== 'new') { removeShortcut(editingShortcutId); closeShortcutEditor(); } }} disabled={!(editingShortcutId && editingShortcutId !== 'new')}>
                Remove
              </button>
              <span style={{ flex: 1 }} />
              <button className="button primary" onClick={saveShortcut} disabled={!shortcutTitle || !shortcutUrl}>
                {editingShortcutId && editingShortcutId !== 'new' ? 'Save shortcut' : 'Add shortcut'}
              </button>
            </>
          }
        >
          <div className="form-stack shortcut-editor">
            <label>
              Name
              <TextInput
                autoFocus
                value={shortcutTitle}
                placeholder="Dusk documentation"
                onChange={(event) => setShortcutTitle(event.target.value)}
              />
            </label>
            <label>
              Address
              <TextInput
                value={shortcutUrl}
                placeholder="https://example.com"
                onChange={(event) => setShortcutUrl(event.target.value)}
              />
            </label>
            <div className="shortcut-picture-row">
              <div
                className="shortcut-preview"
                tabIndex={0}
                role="application"
                aria-label="Shortcut picture preview. Use arrow keys to move the picture."
                onKeyDown={(event) => {
                  const step = event.shiftKey ? 10 : 3;
                  if (event.key === 'ArrowLeft') { event.preventDefault(); setShortcutOffsetX((v) => Math.max(-90, v - step)); }
                  else if (event.key === 'ArrowRight') { event.preventDefault(); setShortcutOffsetX((v) => Math.min(90, v + step)); }
                  else if (event.key === 'ArrowUp') { event.preventDefault(); setShortcutOffsetY((v) => Math.max(-90, v - step)); }
                  else if (event.key === 'ArrowDown') { event.preventDefault(); setShortcutOffsetY((v) => Math.min(90, v + step)); }
                }}
                onPointerDown={(event) => {
                  previewDragRef.current = { x: event.clientX, y: event.clientY, ox: shortcutOffsetX, oy: shortcutOffsetY };
                  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  const drag = previewDragRef.current;
                  if (!drag) return;
                  setShortcutOffsetX(Math.max(-90, Math.min(90, drag.ox + event.clientX - drag.x)));
                  setShortcutOffsetY(Math.max(-90, Math.min(90, drag.oy + event.clientY - drag.y)));
                }}
                onPointerUp={() => { previewDragRef.current = null; }}
                onPointerCancel={() => { previewDragRef.current = null; }}
              >
                {shortcutPicture ? (
                  <img src={shortcutPicture} alt="" draggable={false} referrerPolicy="no-referrer" style={{ transform: `translate(${shortcutOffsetX}px, ${shortcutOffsetY}px) scale(${shortcutZoom / 100})` }} />
                ) : (
                  <span className="shortcut-preview-letter">{(shortcutTitle.trim() || '?').slice(0, 1).toUpperCase()}</span>
                )}
              </div>
              <div className="shortcut-picture-controls">
                <strong>Picture</strong>
                <span>Drag the picture in the round preview, or use the arrow keys.</span>
                <div className="shortcut-picture-buttons">
                  <button type="button" className="button secondary" onClick={() => void pickShortcutPicture()}>Choose picture…</button>
                  <button type="button" className="button secondary" onClick={() => shortcutFileRef.current?.click()}>Open file…</button>
                  <button type="button" className="button secondary" onClick={resetShortcutPicture}>Reset</button>
                  {shortcutPicture && <button type="button" className="button danger" onClick={() => { setShortcutPicture(''); resetShortcutPicture(); }}>Remove picture</button>}
                </div>
                <input ref={shortcutFileRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif" hidden onChange={(event) => onShortcutFile(event.target.files?.[0])} />
                <label>
                  Image link
                  <TextInput value={shortcutLink} placeholder="https://example.com/picture.png" onChange={(event) => setShortcutLink(event.target.value)} />
                </label>
                <button type="button" className="button secondary" onClick={applyShortcutLink}>Use this link</button>
                <label>
                  Zoom {shortcutZoom}%
                  <input type="range" min={50} max={200} step={5} value={shortcutZoom} onChange={(event) => setShortcutZoom(Number(event.target.value))} aria-label="Picture zoom" />
                </label>
                {editingShortcutId && editingShortcutId !== 'new' && (
                  <div className="shortcut-move-row">
                    <button type="button" className="button secondary" onClick={() => { const i = newTab.shortcuts.findIndex((item) => item.id === editingShortcutId); if (i > 0) moveShortcutAnimated(editingShortcutId, i - 1); }}><ArrowLeft size={14} /> Move left</button>
                    <button type="button" className="button secondary" onClick={() => { const i = newTab.shortcuts.findIndex((item) => item.id === editingShortcutId); if (i >= 0 && i < newTab.shortcuts.length - 1) moveShortcutAnimated(editingShortcutId, i + 1); }}>Move right <ArrowRight size={14} /></button>
                  </div>
                )}
                {shortcutError && <p className="shortcut-editor-error" role="alert">{shortcutError}</p>}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
