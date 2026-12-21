import { useMemo, useState } from 'react';
import { Tooltip } from '../components/Tooltip';
import { CalendarDays, Clock3, Search, Trash2 } from 'lucide-react';
import type { HistoryEntry } from '../types';
import { invoke } from '../lib/api';
import { dayLabel, formatTime, hostFromUrl } from '../lib/format';
import { Favicon } from '../components/Favicon';
import { PanelShell } from '../components/PanelShell';
import { EmptyState, Select } from '../components/ui';

type Props = {
  history: HistoryEntry[];
  onClose?: () => void;
  onNavigate: (url: string) => void;
  onRefresh: () => Promise<void> | void;
};

export function HistoryPanel({ history, onClose, onNavigate, onRefresh }: Props) {
  const [query, setQuery] = useState('');
  const [range, setRange] = useState('all');
  const [domain, setDomain] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const domains = useMemo(
    () => Array.from(new Set(history.map((item) => hostFromUrl(item.url)).filter(Boolean))).sort(),
    [history],
  );

  const filtered = useMemo(() => {
    const since =
      range === 'today'
        ? new Date().setHours(0, 0, 0, 0)
        : range === 'week'
          ? Date.now() - 7 * 86_400_000
          : range === 'month'
            ? Date.now() - 28 * 86_400_000
            : 0;
    return history.filter((entry) => {
      if (entry.time < since) return false;
      if (domain !== 'all' && hostFromUrl(entry.url) !== domain) return false;
      return (entry.title + entry.url).toLowerCase().includes(query.toLowerCase());
    });
  }, [history, range, domain, query]);

  const groups = useMemo(() => {
    const result: { label: string; items: HistoryEntry[] }[] = [];
    for (const item of filtered) {
      const label = dayLabel(item.time);
      const group = result[result.length - 1];
      if (group?.label === label) group.items.push(item);
      else result.push({ label, items: [item] });
    }
    return result;
  }, [filtered]);

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const removeSelected = async () => {
    await invoke('history:remove', { ids: [...selected] });
    setSelected(new Set());
    await onRefresh();
  };

  const removeOne = async (id: string) => {
    await invoke('history:remove', { ids: [id] });
    await onRefresh();
  };

  const removeDay = async (label: string, ids: string[]) => {
    if (!window.confirm(`Delete all history for ${label}? This cannot be undone.`)) return;
    await invoke('history:remove', { ids });
    setSelected((current) => new Set([...current].filter((id) => !ids.includes(id))));
    await onRefresh();
  };

  const clearAll = async () => {
    if (!window.confirm('Clear all browsing history in this profile? This cannot be undone.')) return;
    await invoke('history:clear');
    setSelected(new Set());
    await onRefresh();
  };

  return (
    <PanelShell
      title="History"
      subtitle="Stored only on this computer. Private windows are never recorded."
      onClose={onClose}
      actions={
        <>
          {selected.size > 0 && (
            <button className="button secondary" onClick={removeSelected}>
              <Trash2 size={15} /> Remove selected
            </button>
          )}
          <button className="button danger" onClick={clearAll} disabled={!history.length}>
            <Trash2 size={15} /> Clear all history
          </button>
        </>
      }
    >
      <div className="manager-toolbar">
        <div className="search-box">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search history" />
        </div>
        <label className="filter-select">
          <CalendarDays size={15} />
          <Select
                      value={range}
                      onChange={(value) => setRange(value)} label="All time"
                    >
            <option value="all">All time</option>
            <option value="today">Today</option>
            <option value="week">Last 7 days</option>
            <option value="month">Last 4 weeks</option>
          </Select>
        </label>
        <label className="filter-select">
          <Clock3 size={15} />
          <Select
                      value={domain}
                      onChange={(value) => setDomain(value)} label="All websites"
                    >
            <option value="all">All websites</option>
            {domains.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
        </label>
        <span className="result-count">{filtered.length} entries</span>
      </div>

      <div className="history-list">
        {groups.length ? (
          groups.map((group) => (
            <section key={group.label} className="history-group">
              <header>
                <h2>{group.label}</h2>
                <span>{group.items.length}</span>
                <Tooltip text={`Delete ${group.label} history`}>
                  <button className="button secondary day-delete" onClick={() => removeDay(group.label, group.items.map((item) => item.id))}>
                    <Trash2 size={14} /> Delete day
                  </button>
                </Tooltip>
              </header>
              {group.items.map((item) => (
                <div className={`history-row ${selected.has(item.id) ? 'is-selected' : ''}`} key={item.id}>
                  <input
                    type="checkbox"
                    checked={selected.has(item.id)}
                    onChange={() => toggle(item.id)}
                    aria-label={`Select ${item.title}`}
                  />
                  <span className="history-time">{formatTime(item.time)}</span>
                  <Favicon url={item.url} size={18} />
                  <button className="history-main" onClick={() => onNavigate(item.url)}>
                    <strong>{item.title}</strong>
                    <span>{item.url}</span>
                  </button>
                  <Tooltip text="Remove entry"><button className="history-remove" aria-label="Remove entry" onClick={() => removeOne(item.id)}>
                    <Trash2 size={14} />
                  </button></Tooltip>
                </div>
              ))}
            </section>
          ))
        ) : (
          <EmptyState
            icon={<Clock3 size={24} />}
            title={query || domain !== 'all' ? 'No history matches the filters' : 'No browsing history'}
            description="Pages you visit appear here. Dusk never uploads this list."
          />
        )}
      </div>
    </PanelShell>
  );
}
