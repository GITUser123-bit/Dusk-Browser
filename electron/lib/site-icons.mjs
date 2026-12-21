import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { net } from 'electron';

// Largest-logo finder for shortcut tiles.
//
// For a site we look, in order, at: the apple-touch-icon links (the big
// touch icons sites declare for phones), the icons in the web app manifest,
// the largest declared icon links, and finally the plain /favicon.ico.
// The winner is downloaded once, shrunk to a crisp 192px PNG, and stored in
// the profile's icon cache, so a restart never re-fetches it. A small
// negative entry ("no good logo") is cached too, so a missing or tiny logo
// is not fetched again on every start.

const MAX_HTML = 300_000;
const MAX_ICON_BYTES = 1_500_000;
const OUT_SIZE = 192;
// Bump when the colour analysis changes. Cached entries with an older
// version are re-read once (the PNG bytes are kept; only the colours
// are recomputed), so a fixed analysis reaches existing installs.
const ANALYSIS_VERSION = 6;
export const MIN_USEFUL_SIZE = 48;

// Extra candidate icons for sites whose own pages give no usable logo.
// discord.com fails both ways: /favicon.ico is 404 and its shortcut icon
// is 32px PNG (below MIN_USEFUL_SIZE). This is Discord's official Clyde
// mark (blurple) served by the companieslogo.com CDN.
const EXTRA_ICON_CANDIDATES = {
  'discord.com': [
    { url: 'https://companieslogo.com/img/orig/discord-d1fc05c6.png?t=1720244494&download=true', declared: 1396, source: 'extra' },
  ],
};

function iconCacheDir(userDataPath, profileId) {
  return path.join(userDataPath, 'profiles', profileId, 'site-icons');
}

function safeHost(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return '';
    return u.hostname.toLowerCase();
  } catch {
    return '';
  }
}

function slugFor(host) {
  return host.replace(/[^a-z0-9.-]+/gi, '_').slice(0, 120) || 'site';
}

async function fetchText(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await net.fetch(url, {
      signal: controller.signal,
      headers: {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text.slice(0, MAX_HTML);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBytes(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await net.fetch(url, {
      signal: controller.signal,
      headers: {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        accept: 'image/avif,image/webp,image/png,image/*;q=0.9',
      },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_ICON_BYTES) return null;
    return buf;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseTagAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g;
  let m;
  while ((m = re.exec(tag)) !== null) {
    attrs[m[1].toLowerCase()] = m[2].replace(/^["']|["']$/g, '');
  }
  return attrs;
}

function declaredSize(sizes) {
  if (!sizes) return 0;
  let best = 0;
  for (const part of String(sizes).split(/\s+/)) {
    const m = /^(\d+)x(\d+)$/.exec(part.trim());
    if (m) best = Math.max(best, Number(m[1]));
  }
  return best;
}

// Returns { touch: [{href,size}], icons: [...], manifest: href|null }
function parseHead(html) {
  const out = { touch: [], icons: [], manifest: null };
  if (!html) return out;
  const linkRe = /<link\b[^>]*>/gi;
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    const attrs = parseTagAttrs(m[0]);
    const rel = (attrs.rel || '').toLowerCase();
    const href = attrs.href || '';
    if (!href) continue;
    const entry = { href, size: declaredSize(attrs.sizes) };
    if (rel.includes('apple-touch-icon')) out.touch.push(entry);
    else if (rel.split(/\s+/).includes('icon') || rel.includes('shortcut icon')) out.icons.push(entry);
    else if (rel.includes('manifest') && !out.manifest) out.manifest = href;
  }
  return out.touch.length || out.icons.length || out.manifest ? out : { touch: [], icons: [], manifest: null };
}

function resolveUrl(href, base) {
  try {
    return new URL(href, base).toString();
  } catch {
    return '';
  }
}

function pickBySize(list) {
  return [...list].sort((a, b) => b.size - a.size)[0] || null;
}

async function manifestIcons(manifestUrl, baseUrl) {
  const text = await fetchText(manifestUrl, 5000);
  if (!text) return [];
  try {
    const json = JSON.parse(text);
    const icons = Array.isArray(json.icons) ? json.icons : [];
    return icons
      .filter((icon) => icon && icon.src)
      .map((icon) => ({
        href: resolveUrl(String(icon.src), manifestUrl),
        size: declaredSize(icon.sizes),
        purpose: String(icon.purpose || ''),
      }))
      .filter((icon) => icon.href && !/maskable/i.test(icon.purpose));
  } catch {
    return [];
  }
}

function dominantColorHex(image) {
  try {
    const small = image.resize({ width: 24, height: 24 });
    const bmp = small.toBitmap();
    const { width, height } = small.getSize();
    const buckets = new Map();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const r = bmp[i];
        const g = bmp[i + 1];
        const b = bmp[i + 2];
        const a = bmp[i + 3];
        if (a < 40) continue;
        const key = `${r >> 3},${g >> 3},${b >> 3}`;
        const prev = buckets.get(key);
        if (prev) prev.count += 1;
        else buckets.set(key, { r, g, b, count: 1 });
      }
    }
    let best = null;
    for (const v of buckets.values()) {
      if (!best || v.count > best.count) best = v;
    }
    if (!best) return '';
    const hex = (n) => n.toString(16).padStart(2, '0');
    return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
  } catch {
    return '';
  }
}

// Colour split for adaptive tiles.
//
// A logo is read once into opaque colour buckets. The biggest colour is
// the disc colour (the site paint behind the mark). When one colour
// dominates AND the rest is only near-black, near-white, or a small
// cut-out accent (Discord's eyes, YouTube's play), the logo is a
// single-colour mark: discColor is that colour and markColor is the
// mark colour (the second colour, or white). Otherwise the logo is
// multi-colour (Codingal's penguin): discColor is its main colour and
// markColor is '' so the page keeps the logo as it is.
function analyzeLogoColors(image) {
  try {
    const small = image.resize({ width: 48, height: 48 });
    const bmp = small.toBitmap();
    const { width, height } = small.getSize();
    const buckets = new Map();
    let opaque = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const a = bmp[i + 3];
        if (a < 200) continue;
        opaque += 1;
        const r = bmp[i];
        const g = bmp[i + 1];
        const b = bmp[i + 2];
        const key = `${r >> 4},${g >> 4},${b >> 4}`;
        const prev = buckets.get(key);
        if (prev) prev.count += 1;
        else buckets.set(key, { r, g, b, count: 1 });
      }
    }
    if (!opaque || !buckets.size) return { color: '', discColor: '', markColor: '', mono: false };
    const hex = (n) => n.toString(16).padStart(2, '0');
    const toHex = (c) => `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`;
    // Counts include anti-aliased edges. Electron's resize to 48px
    // blends the white mark into the disc colour, giving many pale
    // edge buckets. Those edges are still the two real colours, so
    // a bucket is near-white, near-black, or close to the top colour:
    // the rest is then judged on the near-neutral share plus whether
    // a second rest colour is large on its own (the Codingal guard).
    const sorted = [...buckets.values()]
      .sort((a, b) => b.count - a.count)
      .map((c) => ({ ...c, share: c.count / opaque }));
    const isNeutral = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) <= 28;
    // Blended mark edges are pale versions of the mark: a bucket that
    // sits between the top colour and a neutral extreme still belongs
    // to the mark, not to a third colour.
    const nearNeutralExtreme = (c) => {
      const mx = Math.max(c.r, c.g, c.b);
      const mn = Math.min(c.r, c.g, c.b);
      return (mx >= 205 && mx - mn <= 90) || (mn <= 55 && mx - mn <= 45);
    };
    const top = sorted[0];
    // Anti-aliased edge shades of the main colour (pale pinks on a red
    // logo, darker reds from resizing) are still the main colour.
    // They must not count as a second colour, or a clean one-colour
    // mark (YouTube's red plate) reads as multi-colour.
    const dist = (c) => Math.hypot(c.r - top.r, c.g - top.g, c.b - top.b);
    const rest = sorted.slice(1).filter((c) => dist(c) > 90);
    const restShare = rest.reduce((sum, c) => sum + c.share, 0);
    const neutralShare = rest.filter(isNeutral).reduce((sum, c) => sum + c.share, 0);
    const paleShare = rest.filter(nearNeutralExtreme).reduce((sum, c) => sum + c.share, 0);
    const biggestRest = rest[0] || null;
    // One mark colour on one disc colour: the colours that are not the
    // main family are (a) mostly near-neutral or pale mark edges,
    // (b) one neutral bucket leads (the mark), and (c) no second rest
    // colour holds a big share of its own. (c) is the Codingal guard:
    // its white belly AND dark body are both large separate neutrals,
    // so it fails and keeps its own colours. Reddit's pale edge
    // shades are all small.
    const secondRest = rest[1] || null;
    const secondRestLarge = Boolean(secondRest && secondRest.share >= 0.05 && secondRest.share >= (biggestRest ? biggestRest.share * 0.45 : 0));
    const mono = top.share >= 0.45
      && (restShare < 0.03 || ((neutralShare + paleShare) / Math.max(restShare, 1e-9) >= 0.7
        && biggestRest && isNeutral(biggestRest) && !secondRestLarge));
    const markColor = mono && biggestRest ? toHex(biggestRest) : (mono ? '#ffffff' : '');
    // A logo with effectively ONE colour (Discord: only blurple, the
    // eyes are transparent cut-outs) has no second colour to paint.
    // Its mark is the whole opaque shape. Flag that so the mask paints
    // the shape itself instead of nothing.
    const singleColor = mono && restShare < 0.03;
    // The mark colour family for the mask: the leading rest bucket,
    // plus buckets near it, plus its pale/dark blends toward the disc
    // colour. Painting only this family keeps a plate-with-mark logo
    // (reddit: white face needs the white family, orange must stay
    // out) from flooding.
    let markRgb = null;
    if (mono && biggestRest) {
      markRgb = { r: biggestRest.r, g: biggestRest.g, b: biggestRest.b };
    } else if (mono) {
      markRgb = { r: 255, g: 255, b: 255 };
    }
    return { color: toHex(top), discColor: toHex(top), markColor, mono, singleColor, topRgb: { r: top.r, g: top.g, b: top.b }, markRgb };
  } catch {
    return { color: '', discColor: '', markColor: '', mono: false };
  }
}

// Mark-only mask for mono logos. The tile paints the mark through a
// CSS mask, so the mask must hold ONLY the mark pixels, not the whole
// logo. A pixel belongs to the mark when it is opaque and unlike the
// disc colour — for YouTube that keeps the white play triangle and
// drops the red plate; for reddit the white face. Stored beside the
// logo as <slug>.mask.png and sent with the logo record.
function buildMarkMask(image, topRgb, markRgb, nativeImage, singleColor = false) {
  try {
    if (!topRgb || !nativeImage) return null;
    const { width, height } = image.getSize();
    if (!width || !height) return null;
    const bmp = image.toBitmap();
    if (!bmp || !bmp.length) return null;
    const out = Buffer.alloc(bmp.length);
    for (let i = 0; i + 3 < bmp.length; i += 4) {
      const a = bmp[i + 3];
      if (a < 24) continue;
      if (singleColor || !markRgb) { out[i] = 255; out[i + 1] = 255; out[i + 2] = 255; out[i + 3] = a; continue; }
      // Mark family only: close to the mark colour, or a blend of the
      // mark colour toward the disc colour. Everything else (the
      // plate, reddit orange ring) stays out of the mask.
      const dMark = Math.hypot(bmp[i] - markRgb.r, bmp[i + 1] - markRgb.g, bmp[i + 2] - markRgb.b);
      const t = Math.max(0, Math.min(1, (150 - dMark) / 110));
      if (t <= 0) continue;
      out[i] = 255; out[i + 1] = 255; out[i + 2] = 255;
      out[i + 3] = Math.round(a * t);
    }
    const mask = nativeImage.createFromBitmap(out, { width, height, scaleFactor: 1 });
    return mask && !mask.isEmpty() ? mask : null;
  } catch {
    return null;
  }
}

function buildCandidates(origin, head) {
  const list = [];
  const push = (href, declared, source) => {
    const url = resolveUrl(href, origin);
    if (url && !list.some((c) => c.url === url)) list.push({ url, declared, source });
  };
  for (const icon of head.touch) push(icon.href, icon.size, 'touch');
  for (const icon of head.icons) push(icon.href, icon.size, 'link');
  push('/favicon.ico', 0, 'favicon');
  // Biggest declared first; touch icons lead ties. Unknown size (.ico)
  // goes last among declared picks but is measured by its real pixels.
  list.sort((a, b) => {
    const aw = a.declared || 0;
    const bw = b.declared || 0;
    if (bw !== aw) return bw - aw;
    const rank = (s) => (s === 'touch' ? 0 : s === 'link' ? 1 : 2);
    return rank(a.source) - rank(b.source);
  });
  return list.slice(0, 6);
}

export class SiteIconStore {
  constructor({ userDataPath, profileId, isPrivate = false, nativeImage }) {
    this.dir = iconCacheDir(userDataPath, profileId);
    this.isPrivate = isPrivate;
    this.nativeImage = nativeImage;
    this.inflight = new Map();
    this.memoryMissing = new Set();
    if (!isPrivate) {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
      } catch {}
    }
  }

  filesFor(host) {
    const slug = slugFor(host);
    return {
      png: path.join(this.dir, `${slug}.png`),
      meta: path.join(this.dir, `${slug}.json`),
    };
  }

  readMeta(metaPath) {
    try {
      return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      return null;
    }
  }

  // The picture bytes live in the .png file, never in the meta note.
  // Read them fresh each time so meta notes created by older runs
  // (which stored no dataUrl) still serve the real logo.
  readPngDataUrl(pngPath) {
    try {
      const bytes = fs.readFileSync(pngPath);
      return bytes.length ? 'data:image/png;base64,' + bytes.toString('base64') : '';
    } catch {
      return '';
    }
  }

  clear(host) {
    const h = safeHost(host) || host;
    if (!h) return;
    this.memoryMissing.delete(h);
    const { png, meta } = this.filesFor(h);
    try { fs.unlinkSync(png); } catch {}
    try { fs.unlinkSync(meta); } catch {}
  }

  // Returns { dataUrl, color, width, source } or null when the site has no
  // usable logo. Tries the cache first, then the network (once).
  async get(url) {
    const host = safeHost(url);
    if (!host) return null;
    const origin = (() => {
      try { return new URL(url).origin; } catch { return ''; }
    })();
    if (!origin) return null;

    if (this.memoryMissing.has(host)) return null;

    if (!this.isPrivate) {
      const { png, meta } = this.filesFor(host);
      const maskPngFile = path.join(this.dir, `${slugFor(host)}.mask.png`);
      if (fs.existsSync(png) && fs.existsSync(meta)) {
        const info = this.readMeta(meta);
        // Serve the cached PNG whenever it exists, even if the meta
        // note was overwritten (for example a "missing" note from an
        // older run). The picture on disk is the truth.
        if (info && info.status === 'ok') {
          // Mark mask sent with the logo so the tile can paint only
          // the mark. Rebuilt below when the analysis is stale.
          let maskDataUrl = '';
          if (info.mono === true) {
            try {
              if (fs.existsSync(maskPngFile)) {
                maskDataUrl = 'data:image/png;base64,' + fs.readFileSync(maskPngFile).toString('base64');
              }
            } catch {}
          }
          if (Number(info.analysisVersion || 0) === ANALYSIS_VERSION) {
            return {
              dataUrl: this.readPngDataUrl(png) || info.dataUrl || '',
              maskDataUrl,
              color: info.color || '',
              width: info.width || 0,
              height: info.height || 0,
              discColor: info.discColor || info.color || '',
              markColor: info.markColor || '',
              mono: info.mono === true,
              source: info.source || 'cache',
            };
          }
          // Stale analysis: re-read the cached PNG bytes once with the
          // current analysis. No network needed; the picture is kept.
          try {
            const image = this.nativeImage.createFromPath(png);
            if (image && !image.isEmpty()) {
              const { width, height } = image.getSize();
              const fresh = analyzeLogoColors(image);
              const color = fresh.color || info.color || '';
              // Rebuild the mark mask from the cached bytes (no network).
              let freshMask = '';
              if (fresh.mono === true && fresh.topRgb) {
                try {
                  const maskImage = buildMarkMask(image, fresh.topRgb, fresh.markRgb, this.nativeImage, fresh.singleColor === true);
                  const maskPng = maskImage ? maskImage.toPNG() : null;
                  if (maskPng && maskPng.length) {
                    freshMask = 'data:image/png;base64,' + maskPng.toString('base64');
                    try { fs.writeFileSync(maskPngFile, maskPng); } catch {}
                  }
                } catch {}
              }
              const updated = {
                ...info,
                color,
                width: width || info.width || 0,
                height: height || info.height || 0,
                discColor: fresh.discColor || color,
                markColor: fresh.markColor || '',
                mono: fresh.mono === true,
                analysisVersion: ANALYSIS_VERSION,
                fetchedAt: Date.now(),
              };
              try { fs.writeFileSync(meta, JSON.stringify(updated)); } catch {}
              return {
                dataUrl: this.readPngDataUrl(png),
                maskDataUrl: freshMask,
                color: updated.color,
                width: updated.width,
                height: updated.height,
                discColor: updated.discColor,
                markColor: updated.markColor,
                mono: updated.mono,
                source: info.source || 'cache',
              };
            }
          } catch {}
          // Could not re-read: fall through to a fresh resolve.
        }
        if (info && info.status === 'missing') {
          // A cached picture on disk always wins over a "missing"
          // note. A missing note must never hide a good logo.
          const cachedImage = this.nativeImage.createFromPath(png);
          if (cachedImage && !cachedImage.isEmpty()) {
            const { width, height } = cachedImage.getSize();
            const fresh = analyzeLogoColors(cachedImage);
            const color = fresh.color || dominantColorHex(cachedImage);
            let maskDataUrl = '';
            if (fresh.mono === true && fresh.topRgb) {
              try {
                const maskImage = buildMarkMask(cachedImage, fresh.topRgb, fresh.markRgb, this.nativeImage, fresh.singleColor === true);
                const maskPng = maskImage ? maskImage.toPNG() : null;
                if (maskPng && maskPng.length) {
                  maskDataUrl = 'data:image/png;base64,' + maskPng.toString('base64');
                  try { fs.writeFileSync(maskPngFile, maskPng); } catch {}
                }
              } catch {}
            }
            try { fs.writeFileSync(meta, JSON.stringify({ status: 'ok', host, color, width, height, discColor: fresh.discColor || color, markColor: fresh.markColor || '', mono: fresh.mono === true, analysisVersion: ANALYSIS_VERSION, source: 'cache', fetchedAt: Date.now() })); } catch {}
            return { dataUrl: 'data:image/png;base64,' + fs.readFileSync(png).toString('base64'), maskDataUrl, color, width, height, discColor: fresh.discColor || color, markColor: fresh.markColor || '', mono: fresh.mono === true, source: 'cache' };
          }
          // A site with an extra candidate may win now (Discord fix).
          // Old "missing" entries are retried once.
          if (EXTRA_ICON_CANDIDATES[host]) {
            // fall through to resolve()
          } else {
            this.memoryMissing.add(host);
            return null;
          }
        }
      }
    }

    if (this.inflight.has(host)) return this.inflight.get(host);
    const job = this.resolve(host, url, origin)
      .catch(() => null)
      .finally(() => this.inflight.delete(host));
    this.inflight.set(host, job);
    return job;
  }

  async resolve(host, pageUrl, origin) {
    const html = origin ? await fetchText(origin) : null;
    const head = parseHead(html || '');
    const candidates = buildCandidates(origin, head);

    if (head.manifest) {
      const manifestUrl = resolveUrl(head.manifest, origin);
      const icons = await manifestIcons(manifestUrl, origin);
      const best = pickBySize(icons);
      if (best) candidates.unshift({ url: best.href, declared: best.size, source: 'manifest' });
    }

    const extraCandidates = EXTRA_ICON_CANDIDATES[host];
    if (extraCandidates) candidates.unshift(...extraCandidates);

    let result = null;
    for (const candidate of candidates) {
      const buf = await fetchBytes(candidate.url);
      if (!buf || !this.nativeImage) continue;
      let image;
      try {
        image = this.nativeImage.createFromBuffer(buf);
      } catch {
        continue;
      }
      if (!image || image.isEmpty()) continue;
      const { width, height } = image.getSize();
      if (!width || !height) continue;
      if (Math.min(width, height) < MIN_USEFUL_SIZE) continue;

      const analysis = analyzeLogoColors(image);
      const color = analysis.color || dominantColorHex(image);
      const scaled = Math.max(width, height) > OUT_SIZE
        ? image.resize({ width: OUT_SIZE, height: OUT_SIZE, quality: 'best' })
        : image;
      let pngBuffer = null;
      try {
        pngBuffer = scaled.toPNG();
      } catch {
        continue;
      }
      if (!pngBuffer || !pngBuffer.length) continue;
      // Mark-only mask (mono logos only). The tile paints through it,
      // so the plate colour never floods the tile.
      let maskDataUrl = '';
      if (analysis.mono && analysis.markColor && analysis.topRgb) {
        try {
          const maskImage = buildMarkMask(scaled, analysis.topRgb, analysis.markRgb, this.nativeImage, analysis.singleColor === true);
          const maskPng = maskImage ? maskImage.toPNG() : null;
          if (maskPng && maskPng.length) maskDataUrl = `data:image/png;base64,${maskPng.toString('base64')}`;
        } catch {}
      }
      result = {
        dataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
        maskDataUrl,
        color,
        width,
        height,
        discColor: analysis.discColor || color,
        markColor: analysis.markColor || '',
        mono: analysis.mono === true,
        source: candidate.source,
        host,
      };
      break;
    }

    if (!this.isPrivate) {
      const { png, meta } = this.filesFor(host);
      try {
        fs.mkdirSync(this.dir, { recursive: true });
        if (result) {
          const base64 = result.dataUrl.split(',')[1] || '';
          fs.writeFileSync(png, Buffer.from(base64, 'base64'));
          if (result.maskDataUrl) {
            try {
              const maskFile = path.join(this.dir, `${slugFor(host)}.mask.png`);
              fs.writeFileSync(maskFile, Buffer.from(result.maskDataUrl.split(',')[1] || '', 'base64'));
            } catch {}
          }
          fs.writeFileSync(meta, JSON.stringify({
            status: 'ok',
            host,
            color: result.color,
            width: result.width,
            height: result.height,
            discColor: result.discColor,
            markColor: result.markColor,
            mono: result.mono,
            analysisVersion: ANALYSIS_VERSION,
            source: result.source,
            fetchedAt: Date.now(),
          }));
        } else {
          fs.writeFileSync(meta, JSON.stringify({ status: 'missing', host, fetchedAt: Date.now() }));
        }
      } catch {}
    }
    if (!result) this.memoryMissing.add(host);
    return result
      ? {
          dataUrl: result.dataUrl,
          maskDataUrl: result.maskDataUrl || '',
          color: result.color,
          width: result.width,
          height: result.height,
          discColor: result.discColor,
          markColor: result.markColor,
          mono: result.mono,
          source: result.source,
        }
      : null;
  }
}

export function siteIconCacheFileName(host) {
  return `${slugFor(host)}.png`;
}

export function newIconHash() {
  return crypto.randomBytes(6).toString('hex');
}
