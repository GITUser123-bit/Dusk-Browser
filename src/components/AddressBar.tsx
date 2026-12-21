import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Clock3,
  Globe2,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { Bookmark as BookmarkType, HistoryEntry, Settings, Tab } from '../types';
import { invoke } from '../lib/api';
import { isHex } from '../lib/theme';
import { Tooltip } from './Tooltip';
import { showOverlay, hideOverlay, registerOverlayHandlers } from '../lib/overlay';

const SEARCH_NAMES: Record<string, string> = {
  duckduckgo: 'DuckDuckGo',
  google: 'Google',
  bing: 'Bing',
  brave: 'Brave Search',
  ecosia: 'Ecosia',
};

type Suggestion = {
  kind: 'history' | 'bookmark' | 'suggestion' | 'search';
  title: string;
  url?: string;
  subtitle?: string;
};

type Props = {
  tab: Tab | null;
  settings: Settings;
  bookmarks: BookmarkType[];
  history: HistoryEntry[];
  focusToken: number;
  onNavigate: (input: string) => void;
  onActiveChange: (active: boolean) => void;
  onToggleBookmark: () => void;
  isBookmarked: boolean;
};

function looksLikeUrl(text: string) {
  return (
    /^(https?|dusk|about|chrome):\/\//i.test(text) ||
    /^localhost(:\d+)?(\/|$)/i.test(text) ||
    (/^[^\s]+\.[^\s]{2,}/.test(text) && !/\s/.test(text))
  );
}

function securityFor(url: string) {
  if (!url || url === 'dusk://newtab') return { icon: Sparkles, label: 'Dusk start page', tone: 'neutral' };
  if (url.startsWith('dusk://settings')) return { icon: Sparkles, label: 'Dusk settings', tone: 'neutral' };
  if (url === 'dusk://history') return { icon: Sparkles, label: 'Dusk history', tone: 'neutral' };
  if (url === 'dusk://bookmarks') return { icon: Sparkles, label: 'Dusk bookmarks', tone: 'neutral' };
  if (url === 'dusk://downloads') return { icon: Sparkles, label: 'Dusk downloads', tone: 'neutral' };
  if (url === 'dusk://extensions') return { icon: Sparkles, label: 'Dusk extensions', tone: 'neutral' };
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') return { icon: Lock, label: 'Connection is encrypted with HTTPS', tone: 'secure' };
    if (parsed.protocol === 'http:') return { icon: AlertTriangle, label: 'Connection is not encrypted', tone: 'warn' };
    return { icon: Globe2, label: parsed.protocol.replace(':', ''), tone: 'neutral' };
  } catch {
    return { icon: Globe2, label: 'Address', tone: 'neutral' };
  }
}

export function AddressBar({
  tab,
  settings,
  bookmarks,
  history,
  focusToken,
  onNavigate,
  onActiveChange,
  onToggleBookmark,
  isBookmarked,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [value, setValue] = useState(tab?.url === 'dusk://newtab' ? '' : tab?.url || '');
  const [focused, setFocused] = useState(false);
  const [selected, setSelected] = useState(0);
  const userSelectedRef = useRef(false);
  const [remote, setRemote] = useState<string[]>([]);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typedRef = useRef(value);
  const focusedRef2 = useRef(false);
  const active = focused;
  const security = securityFor(tab?.url || '');
  const SecurityIcon = security.icon;
  const addressOf = (candidate: Tab | null) =>
    !candidate || candidate.url === 'dusk://newtab' || (candidate.isInternal && !candidate.url?.startsWith('dusk://settings') && !['dusk://history', 'dusk://bookmarks', 'dusk://downloads', 'dusk://extensions'].includes(candidate.url)) ? '' : candidate.url || '';
  const tabRef = useRef(tab);
  const focusedRef = useRef(focused);
  tabRef.current = tab;
  focusedRef.current = focused;
  const clearBlurTimer = () => {
    if (blurTimer.current) {
      clearTimeout(blurTimer.current);
      blurTimer.current = null;
    }
  };

  useEffect(() => {
    if (!focusedRef.current) {
      const next = addressOf(tabRef.current);
      typedRef.current = next;
      setValue(next);
    }
  }, [tab?.id, tab?.url]);

  useEffect(() => {
    focusedRef2.current = focused;
    if (!focused) {
      const next = addressOf(tabRef.current);
      typedRef.current = next;
      setValue(next);
    }
  }, [focused]);

  useEffect(() => {
    if (!focusedRef2.current && inputRef.current) {
      const next = addressOf(tabRef.current);
      if (inputRef.current.value !== next) inputRef.current.value = next;
      typedRef.current = next;
    }
  }, [value, tab?.id, tab?.url]);

  useEffect(() => {
    if (focusToken > 0) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [focusToken]);

  useEffect(() => {
    onActiveChange(active);
    return () => onActiveChange(false);
  }, [active]);

  useEffect(() => {
    const query = debouncedQuery.trim();
    if (!query || !settings.privacy.searchSuggestions || looksLikeUrl(query)) {
      if (remote.length) setRemote([]);
      return;
    }
    let cancelled = false;
    invoke<string[]>('suggest', { query })
      .then((results) => {
        if (cancelled) return;
        setRemote((results || []).slice(0, 6));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [debouncedQuery, settings.privacy.searchSuggestions]);

  const suggestions = useMemo(() => {
    const live = inputRef.current?.value ?? typedRef.current;
    const queryText = debouncedQuery.trim();
    const query = queryText.toLowerCase();
    const searchEngineName = SEARCH_NAMES[settings.general.searchEngine] || 'your search engine';
    if (!query) {
      if (!focused) return [] as Suggestion[];
      const seen = new Set<string>();
      const results: Suggestion[] = [];
      for (const item of history) {
        if (results.length >= 8) break;
        if (!seen.has(item.url)) {
          results.push({ kind: 'history', title: item.title || item.url, url: item.url, subtitle: item.url });
          seen.add(item.url);
        }
      }
      for (const bookmark of bookmarks) {
        if (results.length >= 8) break;
        if (!seen.has(bookmark.url)) {
          results.push({ kind: 'bookmark', title: bookmark.title, url: bookmark.url, subtitle: bookmark.url });
          seen.add(bookmark.url);
        }
      }
      return results.slice(0, 8);
    }
    const isUrl = looksLikeUrl(queryText);
    const seen = new Set<string>();
    const pageMatches: Suggestion[] = [];
    for (const bookmark of bookmarks) {
      if (pageMatches.length >= 8) break;
      if (!seen.has(bookmark.url) && (bookmark.title + bookmark.url).toLowerCase().includes(query)) {
        pageMatches.push({ kind: 'bookmark', title: bookmark.title, url: bookmark.url, subtitle: bookmark.url });
        seen.add(bookmark.url);
      }
    }
    for (const item of history) {
      if (pageMatches.length >= 8) break;
      if (!seen.has(item.url) && (item.title + item.url).toLowerCase().includes(query)) {
        pageMatches.push({ kind: 'history', title: item.title, url: item.url, subtitle: item.url });
        seen.add(item.url);
      }
    }
    const results: Suggestion[] = [];
    if (!isUrl || queryText.includes(' ')) {
      results.push({
        kind: 'search',
        title: `Search ${searchEngineName} for ${queryText}`,
      });
    }
    for (const page of pageMatches) {
      if (results.length >= 8) break;
      results.push(page);
    }
    for (const item of remote) {
      if (results.length >= 8) break;
      results.push({ kind: 'suggestion', title: item, url: item });
    }
    return results.slice(0, 8);
  }, [debouncedQuery, focused, bookmarks, history, remote, settings.general.searchEngine]);

  const overlayKeyRef = useRef('');
  useEffect(() => {
    if (!focused || suggestions.length === 0) {
      if (overlayKeyRef.current !== '') {
        overlayKeyRef.current = '';
        hideOverlay();
      }
      return;
    }
    const input = inputRef.current;
    if (!input) return;
    const key = suggestions.map((s) => `${s.kind}|${s.title}|${s.subtitle || ''}`).join('\n') + '|' + selected;
    if (key === overlayKeyRef.current) return;
    const r = input.getBoundingClientRect();
    overlayKeyRef.current = key;
    showOverlay({
      kind: 'address',
      left: Math.max(8, r.left),
      top: r.bottom + 6,
      width: Math.max(320, r.width),
      rows: suggestions.map((sug) => ({
        kind: sug.kind,
        title: sug.title,
        subtitle: sug.subtitle,
        tag: sug.kind === 'bookmark' ? 'Saved' : undefined,
        icon: sug.kind === 'bookmark' ? 'bookmark' : sug.kind === 'history' ? 'clock' : 'search',
      })),
      selected,
      foot: settings.privacy.searchSuggestions && remote.length > 0 ? `Suggestions come from ${SEARCH_NAMES[settings.general.searchEngine] || 'your search engine'}.` : undefined,
    });
  }, [focused, suggestions, selected, remote.length, settings.privacy.searchSuggestions, settings.general.searchEngine]);

  const suggestionsRef = useRef(suggestions);
  suggestionsRef.current = suggestions;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  useEffect(() => {
    registerOverlayHandlers({
      onAddressPick: (index: number) => {
        const sug = suggestionsRef.current[index];
        if (sug) chooseRef.current(sug);
      },
      onOverlayAddressKey: (_kind: string, key: string) => {
        if (key === 'ArrowDown') setSelected((i) => Math.min(suggestionsRef.current.length - 1, i + 1));
        else if (key === 'ArrowUp') setSelected((i) => Math.max(0, i - 1));
        else if (key === 'Enter') {
          if (userSelectedRef.current && selectedRef.current >= 0 && suggestionsRef.current[selectedRef.current]) {
            chooseRef.current(suggestionsRef.current[selectedRef.current]);
          } else {
            const live = inputRef.current?.value ?? typedRef.current;
            onNavigate(live);
          }
        }
      },
      onOverlayDismiss: () => {
        overlayKeyRef.current = '';
        setFocused(false);
        inputRef.current?.blur();
      },
    });
  }, []);

  const syncFromInput = () => {
    const live = inputRef.current?.value ?? typedRef.current;
    typedRef.current = live;
    if (live !== value) setValue(live);
    return live;
  };

  const chooseRef = useRef<(suggestion: Suggestion) => void>(() => {});
  const choose = (suggestion: Suggestion) => {
    const live = inputRef.current?.value ?? typedRef.current;
    onNavigate(suggestion.kind === 'search' ? live : suggestion.url || suggestion.title);
    inputRef.current?.blur();
  };
  chooseRef.current = choose;

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const liveInput = inputRef.current?.value ?? typedRef.current;
    if (userSelectedRef.current && selected >= 0 && suggestions[selected]) {
      choose(suggestions[selected]);
    } else {
      onNavigate(liveInput);
    }
    inputRef.current?.blur();
  };

  return (
    <div className="address-wrap">
      <form
        className={`address-bar ${focused ? 'is-focused' : ''}`}
        onSubmit={onSubmit}
        onMouseDown={() => {
          if (blurTimer.current) clearTimeout(blurTimer.current);
        }}
      >
        <Tooltip text={security.label}><span className={`security-indicator tone-${security.tone}`} aria-label={security.label}>
          <SecurityIcon size={14} />
        </span></Tooltip>
        <input
          ref={inputRef}
          defaultValue={value}
          aria-label="Address and search bar"
          spellCheck={false}
          autoComplete="off"
          placeholder="Search or enter an address"
          onInput={(event) => {
            typedRef.current = event.currentTarget.value;
            userSelectedRef.current = false;
            setSelected(0);
            if (debounceTimer.current) clearTimeout(debounceTimer.current);
            const val = event.currentTarget.value;
            if (val.trim() === '') {
              setDebouncedQuery('');
            } else {
              debounceTimer.current = setTimeout(() => {
                setDebouncedQuery(typedRef.current);
              }, 600);
            }
          }}
          onFocus={(event) => {
            clearBlurTimer();
            focusedRef2.current = true;
            setFocused(true);
            typedRef.current = event.currentTarget.value;
            if (debounceTimer.current) clearTimeout(debounceTimer.current);
            if (event.currentTarget.value.trim() === '') {
              setDebouncedQuery('');
            }
            const position = event.currentTarget.value.length;
            event.currentTarget.setSelectionRange(0, position);
          }}
          onBlur={() => {
            const live = inputRef.current?.value ?? typedRef.current;
            typedRef.current = live;
            if (live !== value) setValue(live);
            clearBlurTimer();
            blurTimer.current = setTimeout(() => {
              focusedRef2.current = false;
              setFocused(false);
              const next = addressOf(tabRef.current);
              typedRef.current = next;
              setValue(next);
            }, 140);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              userSelectedRef.current = true;
              setSelected((index) => {
                const next = Math.min(suggestions.length - 1, index + 1);
                selectedRef.current = next;
                return next;
              });
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              userSelectedRef.current = true;
              setSelected((index) => {
                const next = Math.max(0, index - 1);
                selectedRef.current = next;
                return next;
              });
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setFocused(false);
              inputRef.current?.blur();
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const liveInput = inputRef.current?.value ?? typedRef.current;
              if (userSelectedRef.current && selectedRef.current >= 0 && suggestions[selectedRef.current]) {
                choose(suggestions[selectedRef.current]);
              } else {
                onNavigate(liveInput);
              }
              inputRef.current?.blur();
            }
          }}
        />
        {value && focused && (
          <Tooltip text="Clear address"><button
            type="button"
            className="address-clear"
            aria-label="Clear address"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              typedRef.current = '';
              if (inputRef.current) inputRef.current.value = '';
              setValue('');
              if (debounceTimer.current) clearTimeout(debounceTimer.current);
              setDebouncedQuery('');
              inputRef.current?.focus();
            }}
          >
            <X size={13} />
          </button></Tooltip>
        )}
        <Tooltip text={isBookmarked ? 'Edit bookmark' : 'Bookmark this page (Ctrl+D)'}><button
          type="button"
          className={`address-star ${isBookmarked ? 'is-bookmarked' : ''}`}
          aria-label={isBookmarked ? 'Edit bookmark' : 'Bookmark this page (Ctrl+D)'}
          onClick={onToggleBookmark}
        >
          <Star size={15} fill={isBookmarked ? 'currentColor' : 'none'} />
        </button></Tooltip>
        {tab?.loading && <span className="address-progress" />}
      </form>

    </div>
  );
}
