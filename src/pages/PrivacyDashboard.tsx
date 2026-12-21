import { useEffect, useState } from 'react';
import {
  Blocks,
  Check,
  Cookie,
  Database,
  Download,
  EyeOff,
  Fingerprint,
  History,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
} from 'lucide-react';
import type { BrowserState, PrivacySnapshot } from '../types';
import { invoke } from '../lib/api';
import { formatBytes, plural } from '../lib/format';
import { PanelShell } from '../components/PanelShell';
import { Badge } from '../components/ui';

const RANGES = [
  { id: 'hour', label: 'Last hour' },
  { id: 'day', label: 'Last 24 hours' },
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'Last 4 weeks' },
  { id: 'all', label: 'All time' },
];

const CLEAR_ITEMS = [
  { id: 'history', label: 'Browsing history', icon: History },
  { id: 'cookies', label: 'Cookies and site sign-ins', icon: Cookie },
  { id: 'cache', label: 'Cached images and files', icon: Database },
  { id: 'siteData', label: 'Local website storage', icon: Database },
  { id: 'downloads', label: 'Download history', icon: Download },
  { id: 'passwords', label: 'Saved passwords', icon: KeyRound },
  { id: 'permissions', label: 'Website permissions', icon: Blocks },
];

type Props = {
  state: BrowserState;
  onClose: () => void;
  onDataChanged: () => Promise<void> | void;
  onOpenSettings: () => void;
};

export function PrivacyDashboard({ state, onClose, onDataChanged, onOpenSettings }: Props) {
  const [snapshot, setSnapshot] = useState<PrivacySnapshot | null>(null);
  const [range, setRange] = useState('all');
  const [items, setItems] = useState<Set<string>>(new Set(['history', 'cookies', 'cache']));
  const [site, setSite] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = async () => {
    const next = await invoke<PrivacySnapshot>('privacy:snapshot');
    setSnapshot(next);
  };

  useEffect(() => {
    refresh().catch((reason) => setError(reason.message));
  }, []);

  const toggle = (id: string) => {
    setItems((current) => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const clear = async () => {
    if (!items.size) return;
    if (!window.confirm(`Delete the selected browsing data (${range === 'all' ? 'all time' : RANGES.find((item) => item.id === range)?.label})? This cannot be undone.`)) {
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await invoke('privacy:clear', { items: [...items], range });
      await refresh();
      await onDataChanged();
      setMessage('Selected browser data was cleared from this profile.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not clear data.');
    } finally {
      setBusy(false);
    }
  };

  const clearSite = async (origin?: string) => {
    const target = origin || site.trim();
    if (!target) return;
    if (!window.confirm(`Delete cookies and local storage for ${target}?`)) return;
    setBusy(true);
    try {
      await invoke('privacy:clear-site', { origin: target });
      setSite('');
      await refresh();
      setMessage(`Site data cleared for ${target}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not clear site data.');
    } finally {
      setBusy(false);
    }
  };

  const resetPermissions = async () => {
    if (!window.confirm('Reset all website permission decisions?')) return;
    await invoke('privacy:clear', { items: ['permissions'], range: 'all' });
    await refresh();
    setMessage('Website permissions were reset.');
  };

  return (
    <PanelShell
      title="Privacy dashboard"
      subtitle="See what this profile stores, and remove it from the Chromium profile itself."
      onClose={onClose}
      actions={
        <button className="button secondary" onClick={refresh} disabled={busy}>
          <RefreshCw size={15} /> Refresh
        </button>
      }
      wide
    >
      <div className={`privacy-hero ${state.isPrivate ? 'is-private' : ''}`}>
        <div className="privacy-hero-icon">{state.isPrivate ? <EyeOff size={28} /> : <ShieldCheck size={28} />}</div>
        <div>
          <h2>{state.isPrivate ? 'Private window' : 'Protected locally'}</h2>
          <p>
            {state.isPrivate
              ? 'This temporary session is erased when the private window closes. Websites, networks and your internet provider can still see your activity.'
              : 'Dusk keeps browsing data in your local Chromium profile. Dusk does not operate an account or upload your history.'}
          </p>
        </div>
        <div className="privacy-hero-badges">
          <Badge tone="success">
            <Check size={11} /> No Dusk account
          </Badge>
          <Badge tone="accent">
            <LockKeyhole size={11} /> Local profile
          </Badge>
        </div>
      </div>

      {message && <p className="inline-message success">{message}</p>}
      {error && <p className="inline-message error">{error}</p>}

      <div className="metric-grid">
        <article className="metric-card">
          <History size={17} />
          <strong>{snapshot?.historyCount ?? '—'}</strong>
          <span>History entries</span>
        </article>
        <article className="metric-card">
          <Cookie size={17} />
          <strong>{snapshot?.cookieCount ?? '—'}</strong>
          <span>Cookies</span>
        </article>
        <article className="metric-card">
          <Database size={17} />
          <strong>{snapshot ? formatBytes(snapshot.cacheBytes) : '—'}</strong>
          <span>Cache size</span>
        </article>
        <article className="metric-card">
          <Fingerprint size={17} />
          <strong>{snapshot?.domains.length ?? '—'}</strong>
          <span>Sites with cookies</span>
        </article>
        <article className="metric-card">
          <KeyRound size={17} />
          <strong>{snapshot?.passwordCount ?? '—'}</strong>
          <span>Saved passwords</span>
        </article>
        <article className="metric-card">
          <Blocks size={17} />
          <strong>{snapshot?.permissions.length ?? '—'}</strong>
          <span>Saved permission choices</span>
        </article>
      </div>

      <div className="privacy-status-row">
        <div>
          <ShieldCheck size={16} />
          <span>Tracking protection</span>
          <strong>{snapshot?.trackingProtection || 'standard'}</strong>
        </div>
        <div>
          <ShieldQuestion size={16} />
          <span>Third-party cookies</span>
          <strong>{snapshot?.blockThirdPartyCookies ? 'blocked' : 'allowed'}</strong>
        </div>
        <div>
          <Blocks size={16} />
          <span>Pop-up blocking</span>
          <strong>{snapshot?.blockPopups ? 'on' : 'off'}</strong>
        </div>
        <button className="text-button" onClick={onOpenSettings}>
          Change protections
        </button>
      </div>

      <div className="privacy-columns">
        <section className="settings-card">
          <header className="card-heading">
            <div>
              <h3>Clear browsing data</h3>
              <p>Choose a time range and data types.</p>
            </div>
            <Trash2 size={18} />
          </header>
          <div className="range-row">
            {RANGES.map((item) => (
              <button
                key={item.id}
                className={`range-button ${range === item.id ? 'is-active' : ''}`}
                onClick={() => setRange(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="clear-grid">
            {CLEAR_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <label className="check-row" key={item.id}>
                  <input type="checkbox" checked={items.has(item.id)} onChange={() => toggle(item.id)} />
                  <span className="custom-check">
                    <Check size={11} />
                  </span>
                  <Icon size={15} />
                  <span>{item.label}</span>
                </label>
              );
            })}
          </div>
          <div className="clear-warning">
            <ShieldQuestion size={15} />
            <p>
              Time ranges filter history and downloads. Chromium's local API clears cookies and cache as a whole, so
              those two items are always fully removed. Per-site removal is available on the right.
            </p>
          </div>
          <button className="button danger" onClick={clear} disabled={busy || !items.size}>
            <Trash2 size={15} /> {busy ? 'Clearing…' : `Clear ${items.size} selected ${items.size === 1 ? 'item' : 'items'}`}
          </button>
        </section>

        <section className="settings-card">
          <header className="card-heading">
            <div>
              <h3>Data by website</h3>
              <p>Remove cookies and local storage for one site.</p>
            </div>
            <Fingerprint size={18} />
          </header>
          <div className="inline-form">
            <input
              className="text-input"
              placeholder="example.com"
              value={site}
              onChange={(event) => setSite(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && clearSite()}
            />
            <button className="button secondary" onClick={() => clearSite()} disabled={!site.trim() || busy}>
              Clear site
            </button>
          </div>
          <div className="site-list">
            {snapshot?.domains.slice(0, 30).map((domain) => (
              <div className="site-row" key={domain}>
                <span>{domain}</span>
                <button className="mini-button danger-text" onClick={() => clearSite(domain)}>
                  Clear
                </button>
              </div>
            ))}
            {snapshot && !snapshot.domains.length && <p className="muted-copy">No site cookies are stored.</p>}
          </div>
        </section>
      </div>

      <section className="settings-card">
        <header className="card-heading">
          <div>
            <h3>Website permissions</h3>
            <p>Sensitive permissions ask before they are granted.</p>
          </div>
          <button className="mini-button" onClick={resetPermissions}>
            Reset all
          </button>
        </header>
        {snapshot?.permissions.length ? (
          <div className="permission-list">
            {snapshot.permissions.map((permission) => (
              <div className="permission-row" key={permission.key}>
                <span className="permission-host">{permission.origin}</span>
                <span>{permission.permission}</span>
                <Badge tone={permission.value === 'allow' ? 'success' : 'default'}>{permission.value}</Badge>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted-copy">
            No saved permission decisions. Dusk asks before camera, microphone, location, notification or clipboard
            access.
          </p>
        )}
      </section>

      <p className="panel-footnote">
        External connections in normal browsing include the websites you visit, your chosen search engine, optional
        search suggestions, optional Open-Meteo weather, and Chromium's built-in services. Dusk does not run a
        browsing-history server. Read the README's external services section for details.
      </p>
    </PanelShell>
  );
}
