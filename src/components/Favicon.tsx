import { useEffect, useRef, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { DUSK_ICON_64 } from '../assets/duskIcon';
import { hostFromUrl, initials } from '../lib/format';
import { isUsableLogo, monogramLetter, useSiteLogo } from '../lib/siteIcon';
import type { SiteLogo } from '../lib/siteIcon';

export function Favicon({
  url,
  favicon,
  size = 16,
  internal = false,
  className = '',
  fill = false,
  adaptiveColors = true,
  showLogos = true,
  themeAccent = '',
}: {
  url: string;
  favicon?: string;
  size?: number;
  internal?: boolean;
  className?: string;
  /** Tile mode (shortcuts): use the site's biggest logo when it is good,
   *  fitted whole inside the disc; otherwise a clean monogram tile. */
  fill?: boolean;
  /** New-tab tile switches. `adaptiveColors={false}` stops theme-colour
   *  marks. `showLogos={false}` always shows the monogram. Fitting unchanged. */
  adaptiveColors?: boolean;
  /** Theme accent, passed by the new-tab page so adaptive marks follow
   *  the theme. Empty means: read the CSS variable. */
  themeAccent?: string;
  showLogos?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const host = hostFromUrl(url);
  if (internal) {
    return (
      <img
        className={`favicon favicon-mark ${className}`}
        src={DUSK_ICON_64}
        width={size}
        height={size}
        alt=""
        draggable={false}
        style={{ borderRadius: '50%' }}
      />
    );
  }
  if (favicon && !failed) {
    return (
      <img
        className={`favicon ${fill ? 'shortcut-logo-img' : ''} ${className}`}
        src={favicon}
        width={size}
        height={size}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  if (fill && host && showLogos) {
    return <TileLogo url={url} host={host} adaptiveColors={adaptiveColors} themeAccent={themeAccent} />;
  }
  if (!host) {
    return (
      <span className={`favicon favicon-fallback ${className}`} style={{ width: size, height: size }}>
        <Globe2 size={Math.max(10, size - 5)} />
      </span>
    );
  }
  const hue = [...host].reduce((value, character) => value + character.charCodeAt(0), 0) % 360;
  return (
    <span
      className={`favicon favicon-fallback ${fill ? 'shortcut-monogram' : ''} ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(13, size * 0.42),
        lineHeight: 1,
        ...(fill && adaptiveColors
          ? {
              background: 'var(--tile-disc)',
              color: 'var(--text)',
            }
          : {
              background: fill
                ? 'var(--card)'
                : `linear-gradient(145deg, hsl(${hue} 38% 36%), hsl(${(hue + 34) % 360} 32% 24%))`,
              color: fill ? 'var(--text)' : undefined,
            }),
      }}
    >
      {initials(host)}
    </span>
  );
}

/** Shortcut disc. One full circle, edge to edge.
 *  A near-square logo fills the circle and is clipped to it.
 *  A wide or tall logo fits whole inside, with even space on all sides,
 *  and the disc colour shows behind it. No inner plate or ring.
 *  Adaptive on (Rajni's pair rule): BOTH the disc and the mark take
 *  the theme colour. The disc is a dark theme shade of the accent, the
 *  mark is a lighter readable shade of the same accent. No black and
 *  white anywhere. A multi-colour logo (Codingal) keeps its own
 *  colours, full and unharmed. A single-colour mark (YouTube play,
 *  Discord, reddit face, mail) is painted by mask in the mark shade. */
function TileLogo({ url, host, adaptiveColors = true, themeAccent = '' }: { url: string; host: string; adaptiveColors?: boolean; themeAccent?: string }) {
  const state = useSiteLogo(url);
  const [cssAccent, setCssAccent] = useState('');
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (themeAccent || !adaptiveColors) return;
    const el = ref.current;
    if (!el) return;
    const val = getComputedStyle(el).getPropertyValue('--accent').trim();
    if (val) setCssAccent(val);
  }, [themeAccent, adaptiveColors]);
  if (state.status === 'ok' && isUsableLogo(state.logo)) {
    const { width, height = 0 } = state.logo;
    const nearSquare = width > 0 && height > 0
      ? Math.max(width, height) / Math.min(width, height) <= 1.15
      : true; // Older cache sends width only. Cached logos are square.
    const siteDisc = state.logo.discColor || state.logo.color || '';
    const accent = themeAccent || cssAccent || 'var(--accent)';
    const pair = adaptivePairColor(accent);
    const isMono = Boolean(state.logo.mono && state.logo.markColor);
    const mark = adaptiveColors && isMono ? pair.mark : '';
    const maskSrc = state.logo.maskDataUrl || state.logo.dataUrl;
    const disc = adaptiveColors ? (isMono ? pair.disc : siteDisc) : siteDisc;
    const style: React.CSSProperties | undefined = disc || mark
      ? ({
          ...(disc ? { '--tile-disc': disc } : {}),
          ...(mark ? { '--tile-mark': mark } : {}),
        } as React.CSSProperties)
      : undefined;
    return (
      <span
        ref={ref}
        className={`shortcut-logo-fit${nearSquare ? ' is-fill' : ''}`}
        style={style}
      >
        {mark ? (
          <span
            className="shortcut-logo-mark"
            style={{ WebkitMaskImage: `url(${maskSrc})`, maskImage: `url(${maskSrc})` }}
            aria-hidden="true"
          />
        ) : (
          <img
            className="shortcut-logo-img-fit"
            src={state.logo.dataUrl}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
          />
        )}
        {nearSquare && <span className="shortcut-disc-fade" aria-hidden="true" style={{ display: 'none' }} />}
      </span>
    );
  }
  const logo: SiteLogo | null = state.status === 'ok' ? state.logo : null;
  return (
    <span
      className="shortcut-logo shortcut-monogram"
      style={adaptiveColors ? (logo?.color ? monogramStyle(logo.color) : undefined) : undefined}
      aria-hidden="true"
    >
      {monogramLetter(url) || initials(host).slice(0, 1)}
    </span>
  );
}

/** Soft brand-tinted disc: the sampled colour lifted toward the theme
 *  surface so the letter stays readable in light and dark themes. */
function monogramStyle(color: string): React.CSSProperties {
  return {
    background: discStyle(color),
    color: 'var(--text)',
  };
}

/** Disc behind a logo tile. The site colour itself, flat. Adaptive
 *  colours no longer tint the disc (that round made logos flat dark).
 *  The difference: with adaptive on, only a single-colour mark takes
 *  the theme colour; the disc stays the site paint either way. */
function discStyle(color: string): string {
  return color;
}

type Rgb = { r: number; g: number; b: number };

function parseRgb(value: string): Rgb | null {
  const v = value.trim().toLowerCase();
  const hex = v.match(/^#([0-9a-f]{6}|[0-9a-f]{3})$/);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  const rgb = v.match(/^rgba?\(\s*([0-9.]+)[ ,]+([0-9.]+)[ ,]+([0-9.]+)/);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  return null;
}

function toHexColor(c: Rgb): string {
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`;
}

function luminance(c: Rgb): number {
  const f = (n: number) => { const s = n / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

/** Adaptive pair (Rajni's rule): the disc and the mark both take the
 *  theme colour, as a pair. The disc is the accent mixed 78% toward
 *  the near-black end of the same hue (a deep theme shade). The mark
 *  is the accent lightened step by step until it reads clearly on
 *  that disc. Same colour family, never pure white or pure black. */
function adaptivePairColor(accent: string): { disc: string; mark: string } {
  const a = parseRgb(accent);
  if (!a) {
    return {
      disc: 'color-mix(in srgb, var(--accent) 22%, #151018)',
      mark: 'color-mix(in srgb, var(--accent) 88%, #ffffff)',
    };
  }
  const disc = mixRgb(a, { r: 18, g: 15, b: 24 }, 0.78);
  const ld = luminance(disc);
  const target = { r: 238, g: 238, b: 242 };
  for (let step = 1; step <= 16; step++) {
    const mixed = mixRgb(a, target, step / 16);
    const lm = luminance(mixed);
    const r = (Math.max(lm, ld) + 0.05) / (Math.min(lm, ld) + 0.05);
    if (r >= 3.0) return { disc: toHexColor(disc), mark: toHexColor(mixed) };
  }
  return { disc: toHexColor(disc), mark: toHexColor(mixRgb(a, target, 0.85)) };
}

/** The theme accent, kept readable on the site disc.
 *  If the contrast is already good, the accent is used as-is.
 *  Otherwise it is lightened or darkened toward white or black,
 *  step by step, until it reads. Never pure white or pure black. */
function readableMarkColor(accent: string, disc: string): string {
  const a = parseRgb(accent);
  const d = parseRgb(disc);
  if (!a) return accent;
  if (!d) return accent;
  const la = luminance(a);
  const ld = luminance(d);
  const ratio = (Math.max(la, ld) + 0.05) / (Math.min(la, ld) + 0.05);
  if (ratio >= 2.6) return accent;
  const target = ld > 0.35 ? { r: 24, g: 24, b: 26 } : { r: 232, g: 232, b: 235 };
  for (let step = 1; step <= 16; step++) {
    const mixed = mixRgb(a, target, step / 16);
    const lm = luminance(mixed);
    const r = (Math.max(lm, ld) + 0.05) / (Math.min(lm, ld) + 0.05);
    if (r >= 2.6) return toHexColor(mixed);
  }
  return toHexColor(mixRgb(a, target, 0.85));
}
