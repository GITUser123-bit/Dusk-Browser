import { useEffect, useState } from 'react';
import { CheckCircle2, Download, LockKeyhole } from 'lucide-react';
import { invoke } from '../lib/api';

export type BrowserInfo = {
  id: string;
  name: string;
  kind: string;
  installed: boolean;
  profiles: string[];
  note: string;
};

export type ImportResult = {
  browser: string;
  name: string;
  bookmarks: number;
  history: number;
  passwords: number;
  skippedPasswords: number;
  firefoxPasswordNote: boolean;
  lines: string[];
  errors: string[];
  line: string;
};

function plural(count: number, one: string) {
  return `${count} ${one}${count === 1 ? '' : 's'}`;
}

// Shared import screen. Used on first run and in Settings.
// Props: `firstRun` adds the Skip button and the Start browsing button.
export function ImportPanel({
  firstRun = false,
  onSkip,
  onDone,
  onImported,
}: {
  firstRun?: boolean;
  onSkip?: () => void;
  onDone?: () => void;
  onImported?: () => void;
}) {
  const [browsers, setBrowsers] = useState<BrowserInfo[] | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [wantBookmarks, setWantBookmarks] = useState(true);
  const [wantHistory, setWantHistory] = useState(true);
  const [wantPasswords, setWantPasswords] = useState(true);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ImportResult[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    invoke<BrowserInfo[]>('import:browsers')
      .then((list) => {
        if (!alive) return;
        setBrowsers(list || []);
        const next: Record<string, boolean> = {};
        for (const item of list || []) {
          if (item.profiles.length) next[item.id] = true;
        }
        setSelected(next);
      })
      .catch(() => { if (alive) setBrowsers([]); });
    return () => { alive = false; };
  }, []);

  const tickBrowser = (id: string) => setSelected((cur) => ({ ...cur, [id]: !cur[id] }));
  const chosen = (browsers || []).filter((b) => selected[b.id] && b.profiles.length);
  const nothingPicked = !chosen.length || (!wantBookmarks && !wantHistory && !wantPasswords);

  const run = async () => {
    setBusy(true);
    setError('');
    setResults(null);
    try {
      const out = await invoke<ImportResult[]>('import:run', {
        browsers: chosen.map((b) => b.id),
        bookmarks: wantBookmarks,
        history: wantHistory,
        passwords: wantPasswords,
      });
      setResults(out || []);
      onImported?.();
    } catch {
      setError('Dusk could not finish the import. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (browsers === null) {
    return <p className="import-note">Looking for browsers on this computer…</p>;
  }

  if (!browsers.length) {
    return (
      <div className="import-box">
        <p className="import-note">No other browser was found on this computer.</p>
        <p className="import-note">Dusk reads these files on your computer only. Nothing is sent anywhere.</p>
        {firstRun && (
          <div className="import-actions">
            <button className="button ghost" onClick={onSkip}>Skip</button>
            <button className="button primary" onClick={onDone}>Start browsing</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="import-box">
      <p className="import-lead">Pick a browser. Tick what you want to bring. Press Import.</p>

      <div className="import-list" role="group" aria-label="Browsers found on this computer">
        {browsers.map((browser) => {
          const noProfile = !browser.profiles.length;
          return (
            <label key={browser.id} className={`import-row ${noProfile ? 'is-disabled' : ''}`}>
              <input
                type="checkbox"
                checked={Boolean(selected[browser.id])}
                disabled={noProfile || busy}
                onChange={() => tickBrowser(browser.id)}
              />
              <span className="import-row-name">{browser.name}</span>
              {noProfile ? (
                <span className="import-row-note">No profile found</span>
              ) : (
                <span className="import-row-note">
                  {browser.profiles.length === 1
                    ? '1 profile'
                    : `${browser.profiles.length} profiles`}
                </span>
              )}
            </label>
          );
        })}
      </div>

      <div className="import-kinds" role="group" aria-label="What to bring">
        <label className="import-check">
          <input type="checkbox" checked={wantBookmarks} disabled={busy} onChange={() => setWantBookmarks(!wantBookmarks)} />
          <span>Bookmarks</span>
        </label>
        <label className="import-check">
          <input type="checkbox" checked={wantHistory} disabled={busy} onChange={() => setWantHistory(!wantHistory)} />
          <span>History</span>
        </label>
        <label className="import-check">
          <input type="checkbox" checked={wantPasswords} disabled={busy} onChange={() => setWantPasswords(!wantPasswords)} />
          <span>Passwords</span>
        </label>
      </div>

      <div className="import-actions">
        {firstRun && (
          <button className="button ghost" onClick={onSkip} disabled={busy}>
            Skip
          </button>
        )}
        <button className="button primary" onClick={run} disabled={busy || nothingPicked}>
          <Download size={15} /> {busy ? 'Importing…' : 'Import'}
        </button>
        {firstRun && results && (
          <button className="button primary" onClick={onDone}>
            Start browsing
          </button>
        )}
      </div>

      {busy && <p className="import-note" role="status">Reading your browser files. This can take a moment…</p>}
      {error && <p className="import-error" role="alert">{error}</p>}

      {results && (
        <div className="import-results" role="status">
          {results.map((result) => (
            <div key={result.browser} className="import-result">
              <p className="import-result-line">
                <CheckCircle2 size={15} aria-hidden /> {result.line}
              </p>
              {result.bookmarks === 0 && result.history === 0 && result.passwords === 0 && !result.errors?.length && (
                <p className="import-note">Everything from {result.name} is already in Dusk.</p>
              )}
              {result.errors?.map((line) => (
                <p key={line} className="import-error" role="alert">{line}</p>
              ))}
              {result.lines?.map((line) => (
                <p key={line} className="import-note">{line}</p>
              ))}
              {result.skippedPasswords > 0 && (
                <p className="import-note">Skipped {plural(result.skippedPasswords, 'password')} Dusk could not read.</p>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="import-note import-local">
        <LockKeyhole size={13} aria-hidden /> Dusk reads these files on your computer only. Nothing is sent anywhere.
      </p>
    </div>
  );
}
