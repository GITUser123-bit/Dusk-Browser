import { ArrowRight, Check, LockKeyhole, Monitor, Moon, ShieldCheck, Sun } from 'lucide-react';
import type { Settings, Theme } from '../types';
import { Logo } from '../components/Logo';
import { ImportPanel } from './ImportPanel';
import { Badge, Select, Toggle } from '../components/ui';

export function Welcome({
  settings,
  themes,
  onUpdate,
  onFinish,
  onImport,
}: {
  settings: Settings;
  themes: Theme[];
  onUpdate: (patch: Record<string, unknown>) => void;
  onFinish: () => void;
  onImport: () => Promise<void> | void;
}) {

  const chooseTheme = (slot: number) => onUpdate({ appearance: { themeSlot: slot } });
  const chooseMode = (mode: string) => onUpdate({ appearance: { mode } });

  return (
    <div className="welcome-screen">
      <div className="welcome-aurora" />
      <div className="welcome-glow" />
      <section className="welcome-card">
        <header className="welcome-head">
          <Logo size={48} />
          <div>
            <Badge tone="accent">Dusk Browser</Badge>
            <h1>A calmer place to browse.</h1>
            <p>Private by design. Fast by Chromium. Beautiful by your own choices.</p>
          </div>
        </header>

        <div className="welcome-columns">
          <div className="welcome-block">
            <div className="welcome-block-title">
              <span>01</span>
              <h2>Choose your atmosphere</h2>
            </div>
            <div className="welcome-themes">
              {themes.slice(0, 3).map((theme, index) => (
                <button
                  key={theme.id}
                  className={`welcome-theme ${settings.appearance.themeSlot === index ? 'is-active' : ''}`}
                  onClick={() => chooseTheme(index)}
                  style={{ background: theme.background }}
                >
                  <span style={{ background: theme.surface }}>
                    <i style={{ background: theme.accent }} />
                  </span>
                  <strong>{theme.name}</strong>
                  {settings.appearance.themeSlot === index && (
                    <span className="theme-check">
                      <Check size={12} />
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="welcome-mode-row">
              {[
                { id: 'dark', label: 'Dark', icon: Moon },
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'system', label: 'System', icon: Monitor },
              ].map((mode) => {
                const Icon = mode.icon;
                return (
                  <button
                    key={mode.id}
                    className={settings.appearance.mode === mode.id ? 'is-active' : ''}
                    onClick={() => chooseMode(mode.id)}
                  >
                    <Icon size={14} /> {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="welcome-block">
            <div className="welcome-block-title">
              <span>02</span>
              <h2>Set a few defaults</h2>
            </div>
            <label className="welcome-field">
              <span>Default search engine</span>
              <Select
                      value={settings.general.searchEngine}
                      onChange={(value) => onUpdate({ general: { searchEngine: value } })} label="Default search engine"
                    >
                <option value="duckduckgo">DuckDuckGo</option>
                <option value="google">Google</option>
                <option value="bing">Bing</option>
                <option value="brave">Brave Search</option>
                <option value="ecosia">Ecosia</option>
              </Select>
            </label>
            <div className="welcome-toggle-row">
              <div>
                <strong>Protect against trackers</strong>
                <span>Block known tracking domains and third-party cookies.</span>
              </div>
              <Toggle
                checked={settings.privacy.trackingProtection !== 'off'}
                onChange={(value) =>
                  onUpdate({
                    privacy: {
                      trackingProtection: value ? 'standard' : 'off',
                      blockThirdPartyCookies: value,
                      blockPopups: value,
                    },
                  })
                }
              />
            </div>
            <div className="welcome-toggle-row">
              <div>
                <strong>Search suggestions</strong>
                <span>Sends partial search text to your search engine. Off is more private.</span>
              </div>
              <Toggle
                checked={settings.privacy.searchSuggestions}
                onChange={(value) => onUpdate({ privacy: { searchSuggestions: value } })}
              />
            </div>
            <div className="welcome-import-inline">
              <ImportPanel firstRun onSkip={onFinish} onDone={onFinish} onImported={() => { void onImport(); }} />
            </div>
          </div>
        </div>

        <footer className="welcome-foot">
          <div className="welcome-local">
            <LockKeyhole size={14} />
            <span>No account. No cloud sync. Your data stays on this device.</span>
          </div>
          <div className="welcome-actions">
            <button className="button ghost" onClick={onFinish}>
              Skip
            </button>
            <button className="button primary welcome-start" onClick={onFinish}>
              Start browsing <ArrowRight size={16} />
            </button>
          </div>
        </footer>
      </section>
      <div className="welcome-footer-note">
        <ShieldCheck size={13} /> Private browsing can be opened at any time with Ctrl + Shift + N.
      </div>
    </div>
  );
}
