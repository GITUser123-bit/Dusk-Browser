import { useEffect, useState } from 'react';
import { invoke } from './api';

export type SiteLogo = {
  /** Data URL of the cached PNG the app fetched for this site. */
  dataUrl: string;
  /** Mark-only mask PNG (mono logos): white mark pixels on clear.
   *  The tile paints the mark through this, so the plate colour
   *  never floods the disc. Empty for multi-colour logos. */
  maskDataUrl?: string;
  /** Dominant colour sampled from the logo, used for the monogram tile. */
  color: string;
  /** Main site colour. The disc keeps this colour. */
  discColor?: string;
  /** Mark colour for a single-colour logo. '' for multi-colour logos. */
  markColor?: string;
  /** True when the logo is one mark colour on one disc colour. */
  mono?: boolean;
  width: number;
  /** Height in px. 0 when the app did not send it (older cache). */
  height?: number;
  source: string;
};

type LogoState =
  | { status: 'loading' }
  | { status: 'ok'; logo: SiteLogo }
  | { status: 'missing' };

// One fetch per host per page load. The app's own cache on disk keeps the
// logo across restarts, so this map only avoids repeat asks in one session.
const cache = new Map<string, Promise<SiteLogo | null>>();

function loadLogo(url: string): Promise<SiteLogo | null> {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    host = '';
  }
  if (!host) return Promise.resolve(null);
  const existing = cache.get(host);
  if (existing) return existing;
  const job = invoke<SiteLogo | null>('site-icon:logo', { url }).catch(() => null);
  cache.set(host, job);
  return job;
}

/** Asks the app for the site's biggest logo. Null means: use the monogram. */
export function useSiteLogo(url: string): LogoState {
  const [state, setState] = useState<LogoState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    loadLogo(url).then((logo) => {
      if (cancelled) return;
      setState(logo ? { status: 'ok', logo } : { status: 'missing' });
    });
    return () => {
      cancelled = true;
    };
  }, [url]);
  return state;
}

/** First letter of the domain, for the clean fallback tile. */
export function monogramLetter(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const clean = host.split(/[.-]/).filter(Boolean)[0] || '';
    return (clean[0] || '?').toUpperCase();
  } catch {
    return '?';
  }
}

export function isUsableLogo(logo: SiteLogo | null): logo is SiteLogo {
  return Boolean(logo && logo.dataUrl && logo.width >= 48);
}
