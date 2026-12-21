import { getSearchEngine } from '../shared/defaults.mjs';

export const INTERNAL_NEWTAB = 'dusk://newtab';
export const INTERNAL_SETTINGS = 'dusk://settings';
export const INTERNAL_HISTORY = 'dusk://history';
export const INTERNAL_BOOKMARKS = 'dusk://bookmarks';
export const INTERNAL_DOWNLOADS = 'dusk://downloads';
export const INTERNAL_EXTENSIONS = 'dusk://extensions';
export const INTERNAL_PRIVACY = 'dusk://privacy';

export const MANAGER_TITLES = {
  [INTERNAL_HISTORY]: 'History',
  [INTERNAL_BOOKMARKS]: 'Bookmarks',
  [INTERNAL_DOWNLOADS]: 'Downloads',
  [INTERNAL_EXTENSIONS]: 'Extensions',
  [INTERNAL_PRIVACY]: 'Privacy dashboard',
};

export function isManagerUrl(url) {
  return typeof url === 'string' && url in MANAGER_TITLES;
}

export function managerTitleFor(url) {
  return MANAGER_TITLES[url] || '';
}

export function isInternalPageUrl(url) {
  return isManagerUrl(url) || isSettingsUrl(url);
}

export function isSettingsUrl(url) {
  return typeof url === 'string' && (url === INTERNAL_SETTINGS || url.startsWith(`${INTERNAL_SETTINGS}/`));
}

export function settingsSectionFromUrl(url) {
  const match = /^dusk:\/\/settings\/(\w+)/i.exec(url || '');
  return match ? match[1].toLowerCase() : 'general';
}

export function isInternalUrl(url) {
  return !url || url.startsWith('dusk://');
}

export function normalizeAddress(input, settings) {
  const text = String(input || '').trim();
  if (!text) return INTERNAL_NEWTAB;
  if (text === INTERNAL_NEWTAB) return text;
  if (/^dusk:\/\//i.test(text)) return text;

  // Never execute script or data URLs from the omnibox.
  if (/^(javascript|data|vbscript|file):/i.test(text)) {
    return searchUrl(text, settings);
  }

  try {
    const parsed = new URL(text);
    if (['http:', 'https:', 'ftp:'].includes(parsed.protocol)) return parsed.toString();
  } catch {
    // Not a complete URL. Continue below.
  }

  const looksLikeUrl =
    (/^localhost(:\d+)?(\/|$)/i.test(text) ||
      /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(text) ||
      (/^[^\s]+\.[^\s]{2,}/.test(text) && !/\s/.test(text)));
  if (looksLikeUrl) return `https://${text}`;

  return searchUrl(text, settings);
}

export function searchUrl(query, settings) {
  const engine = getSearchEngine(settings);
  return engine.searchUrl.replace('{query}', encodeURIComponent(query));
}

export function displayUrl(url) {
  if (!url || url === INTERNAL_NEWTAB) return 'Dusk start';
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
  } catch {
    return url;
  }
}

export function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export function isDangerousDownload(fileName) {
  return /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|reg|hta|lnk|pif|cpl)$/i.test(fileName || '');
}

export function parseBookmarkHtml(html) {
  const items = [];
  const anchor = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchor.exec(html))) {
    const url = match[1];
    if (!/^https?:/i.test(url)) continue;
    const title = match[2]
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .trim();
    items.push({ url, title: title || url });
  }
  return items;
}

export function bookmarkHtml(bookmarks) {
  const rows = bookmarks
    .map(
      (bookmark, index) =>
        `    <DT><A HREF="${escapeHtml(bookmark.url)}" ADD_DATE="${Math.floor(bookmark.createdAt / 1000)}">${escapeHtml(bookmark.title)}</A>\n` +
        (index === bookmarks.length - 1 ? '' : ''),
    )
    .join('');
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
  <DT><H3>Dusk Bookmarks</H3>
  <DL><p>
${rows}  </DL><p>
</DL><p>
`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
