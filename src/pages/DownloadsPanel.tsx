import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { DownloadItem } from '../types';
import { invoke } from '../lib/api';
import { formatBytes, formatDate, formatSpeed, formatTime, hostFromUrl, relativeTime } from '../lib/format';
import { PanelShell } from '../components/PanelShell';
import { EmptyState } from '../components/ui';

type Props = {
  downloads: DownloadItem[];
  onClose?: () => void;
  onOpenSettings: () => void;
};

const FILTERS = ['All', 'In progress', 'Completed', 'Failed', 'Cancelled'] as const;

export function DownloadsPanel({ downloads, onClose, onOpenSettings }: Props) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [tick, setTick] = useState(0);
  const [scanResults, setScanResults] = useState<Record<string, 'scanning' | 'clean' | 'threat' | 'error'>>({});
  const samples = useRef(new Map<string, { bytes: number; time: number }>());

  const active = downloads.some((item) => item.state === 'progressing');

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);

  const speeds = useMemo(() => {
    const now = Date.now();
    const result = new Map<string, number>();
    for (const item of downloads) {
      if (item.state !== 'progressing') {
        samples.current.delete(item.id);
        continue;
      }
      const previous = samples.current.get(item.id);
      if (previous) {
        const dt = (now - previous.time) / 1000;
        if (dt > 0) result.set(item.id, Math.max(0, (item.receivedBytes - previous.bytes) / dt));
      }
      samples.current.set(item.id, { bytes: item.receivedBytes, time: now });
    }
    return result;
  }, [downloads, tick]);

  const filtered = useMemo(() => {
    if (filter === 'All') return downloads;
    if (filter === 'In progress') return downloads.filter((item) => ['progressing', 'paused'].includes(item.state));
    if (filter === 'Completed') return downloads.filter((item) => item.state === 'completed');
    if (filter === 'Failed') return downloads.filter((item) => ['failed', 'interrupted'].includes(item.state));
    return downloads.filter((item) => item.state === 'cancelled');
  }, [downloads, filter]);

  const run = (action: string, id: string) => invoke(action, { id }).catch(() => {});

  const scanDownload = async (id: string) => {
    setScanResults((previous) => ({ ...previous, [id]: 'scanning' }));
    try {
      const result = await invoke<{ result?: string }>('downloads:scan', { id });
      const status =
        result?.result === 'clean' ? 'clean' : result?.result === 'threat' ? 'threat' : 'error';
      setScanResults((previous) => ({ ...previous, [id]: status }));
    } catch {
      setScanResults((previous) => ({ ...previous, [id]: 'error' }));
    }
  };

  return (
    <PanelShell
      title="Downloads"
      subtitle="Files move directly from the website to your computer. Dusk does not relay them."
      onClose={onClose}
      actions={
        <>
          <button className="button secondary" onClick={onOpenSettings}>
            Download settings
          </button>
          <button
            className="button secondary"
            onClick={() => invoke('downloads:clear')}
            disabled={!downloads.some((item) => !['progressing', 'paused'].includes(item.state))}
          >
            <Trash2 size={15} /> Clear list
          </button>
        </>
      }
    >
      <div className="folder-nav horizontal">
        {FILTERS.map((item) => (
          <button
            key={item}
            className={`folder-button ${filter === item ? 'is-active' : ''}`}
            onClick={() => setFilter(item)}
          >
            {item}
            <small>
              {item === 'All'
                ? downloads.length
                : item === 'In progress'
                  ? downloads.filter((entry) => ['progressing', 'paused'].includes(entry.state)).length
                  : item === 'Completed'
                    ? downloads.filter((entry) => entry.state === 'completed').length
                    : item === 'Failed'
                      ? downloads.filter((entry) => ['failed', 'interrupted'].includes(entry.state)).length
                      : downloads.filter((entry) => entry.state === 'cancelled').length}
            </small>
          </button>
        ))}
      </div>

      <div className="downloads-list">
        {filtered.length ? (
          filtered.map((item) => {
            const percent = item.totalBytes ? Math.min(100, (item.receivedBytes / item.totalBytes) * 100) : 0;
            const speed = speeds.get(item.id) || 0;
            const left =
              item.totalBytes && speed
                ? Math.max(1, Math.round((item.totalBytes - item.receivedBytes) / speed))
                : null;
            return (
              <article className="download-row" key={item.id}>
                <div className={`download-icon state-${item.state}`}>
                  {item.state === 'completed' ? (
                    <CheckCircle2 size={20} />
                  ) : item.state === 'cancelled' || item.state === 'failed' || item.state === 'interrupted' ? (
                    <XCircle size={20} />
                  ) : (
                    <Download size={20} />
                  )}
                </div>
                <div className="download-main">
                  <div className="download-title">
                    <strong title={item.filename}>{item.filename}</strong>
                    {item.danger && (
                      <span className="danger-label">
                        <AlertTriangle size={12} /> executable
                      </span>
                    )}
                    <span className={`download-state state-${item.state}`}>
                      {item.state === 'interrupted' ? 'interrupted' : item.state}
                    </span>
                  </div>
                  <div className="download-sub">
                    <span>{hostFromUrl(item.url) || item.url}</span>
                    <span>{formatBytes(item.receivedBytes)}</span>
                    {item.totalBytes > 0 && <span>of {formatBytes(item.totalBytes)}</span>}
                    {['progressing', 'paused'].includes(item.state) && item.totalBytes > 0 && <span>{Math.floor(percent)}%</span>}
                    {speed > 0 && <span>{formatSpeed(speed)}</span>}
                    {left && <span>{left < 60 ? `${left}s left` : `${Math.ceil(left / 60)} min left`}</span>}
                    <span>{formatDate(item.startedAt)} · {formatTime(item.startedAt)}</span>
                    {!['progressing', 'paused'].includes(item.state) && <span>{relativeTime(item.endedAt || item.startedAt)}</span>}
                  </div>
                  {['progressing', 'paused'].includes(item.state) && (
                    <div className={`progress-track ${item.state === 'paused' ? 'is-paused' : ''}`}>
                      <span
                        style={{
                          width: item.totalBytes ? `${percent}%` : '30%',
                          animation: item.totalBytes ? undefined : 'indeterminate 1.4s ease-in-out infinite',
                        }}
                      />
                    </div>
                  )}
                </div>
                <div className="download-actions">
                  {item.state === 'progressing' && (
                    <button className="icon-button" aria-label="Pause" onClick={() => run('downloads:pause', item.id)}>
                      <Pause size={15} />
                    </button>
                  )}
                  {item.state === 'paused' && (
                    <button
                      className="icon-button"
                      aria-label={item.canResume ? 'Resume' : 'Cannot resume'}
                      disabled={!item.canResume}
                      onClick={() => run('downloads:resume', item.id)}
                    >
                      <Play size={15} />
                    </button>
                  )}
                  {['progressing', 'paused'].includes(item.state) && (
                    <button className="icon-button" aria-label="Cancel" onClick={() => run('downloads:cancel', item.id)}>
                      <X size={15} />
                    </button>
                  )}
                  {['failed', 'interrupted'].includes(item.state) && (
                    <button className="icon-button" aria-label="Retry" onClick={() => run('downloads:retry', item.id)}>
                      <RotateCcw size={15} />
                    </button>
                  )}
                  {item.state === 'completed' && (
                    <>
                      <button className="icon-button" aria-label="Open file" onClick={() => run('downloads:open', item.id)}>
                        <Download size={15} />
                      </button>
                      <button className="icon-button" aria-label="Show in folder" onClick={() => run('downloads:show', item.id)}>
                        <FolderOpen size={15} />
                      </button>
                      <button
                        className="button secondary"
                        onClick={() => scanDownload(item.id)}
                        disabled={scanResults[item.id] === 'scanning'}
                      >
                        {scanResults[item.id] === 'scanning' && <span className="tab-spinner" />}
                        Scan with Windows Defender
                      </button>
                      {scanResults[item.id] && scanResults[item.id] !== 'scanning' && (
                        <span className="download-scan-result">
                          {scanResults[item.id] === 'clean'
                            ? 'Clean'
                            : scanResults[item.id] === 'threat'
                              ? 'A threat was found'
                              : 'Could not scan'}
                        </span>
                      )}
                    </>
                  )}
                  {!['progressing', 'paused'].includes(item.state) && (
                    <button
                      className="icon-button"
                      aria-label="Remove from list"
                      onClick={() => run('downloads:remove', item.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </article>
            );
          })
        ) : (
          <EmptyState
            icon={<Download size={24} />}
            title={filter === 'All' ? 'No downloads yet' : `No ${filter.toLowerCase()} downloads`}
            description="Files you download appear here. Dusk keeps the transfer between you and the website."
          />
        )}
      </div>
      <p className="panel-footnote">
        Pause and resume depend on the website server. Dusk cannot resume every download. Downloads do not pass through
        a Dusk server.
      </p>
    </PanelShell>
  );
}
