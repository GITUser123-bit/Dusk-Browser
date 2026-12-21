import { useEffect, useMemo, useRef } from 'react';
import { Pencil, Play, Trash2, X } from 'lucide-react';
import type { VideoPlaylist } from '../types';
import { hostFromUrl } from '../lib/format';
import { invoke } from '../lib/api';

type Props = {
  playlist: VideoPlaylist;
  side: 'left' | 'right' | 'top' | 'bottom';
  anchorRect: { left: number; top: number; right: number; bottom: number } | null;
  playingId: string | null;
  onPlay: (videoId: string) => void;
  onClose: () => void;
  onRename: () => void;
  onRemoveVideo: (videoId: string) => void;
};

/**
 * Small playlist window (part 2). It sits beside the sidebar in the
 * page area. The page view hides while it is open (App sends
 * ui:overlay), so the YouTube embed iframe can play. It never uses
 * the top overlay window, so no overlay fault can come back here.
 *
 * YouTube links become the embed player. Other saved addresses open
 * in the small frame when the site allows it, else as a link row.
 */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') return u.pathname.split('/').filter(Boolean)[0] || null;
    if (host.endsWith('youtube.com') || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
      if (m) return m[2];
    }
  } catch {}
  return null;
}

export function embedUrl(url: string): string {
  const id = youtubeId(url);
  if (id) {
    // The child view loads the normal watch page in the small
    // window. Tested: it plays. The plain embed page returned
    // blocked errors (153 with no page address, 152 when the
    // page address did not match the embed). enablejsapi is not
    // needed on the watch page.
    return `https://www.youtube.com/watch?v=${id}&autoplay=1`;
  }
  return url;
}

export function PlaylistPanel({
  playlist, side, anchorRect, playingId, onPlay, onClose, onRename, onRemoveVideo,
}: Props) {
  const videos = playlist.videos || [];
  const playing = videos.find((v) => v.id === playingId) || videos[0] || null;
  const panelRef = useRef<HTMLDivElement>(null);

  const style = useMemo((): React.CSSProperties => {
    const a = anchorRect;
    const base: React.CSSProperties = { position: 'absolute', zIndex: 40 };
    if (!a) return { ...base, left: 56, top: 104 };
    if (side === 'right') return { ...base, right: 56, top: Math.max(56, Math.min(a.top, window.innerHeight - 430)) };
    if (side === 'left') return { ...base, left: 56, top: Math.max(56, Math.min(a.top, window.innerHeight - 430)) };
    if (side === 'bottom') return { ...base, left: Math.max(8, Math.min(a.left, window.innerWidth - 348)), bottom: 56 };
    return { ...base, left: Math.max(8, Math.min(a.left, window.innerWidth - 348)), top: 56 };
  }, [side, anchorRect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The player hole is a native child view, not an iframe. The
  // main window is a file page, so an iframe embed sent no page
  // address and YouTube showed error 153. The child view runs at
  // https://dusk.browser/ and sends a real Referer header.
  const holeRef = useRef<HTMLDivElement>(null);
  const measure = () => {
    const hole = holeRef.current;
    if (!hole) return;
    const r = hole.getBoundingClientRect();
    invoke('playlist-player:bounds', { rect: { x: r.left, y: r.top, width: r.width, height: r.height } }).catch(() => {});
  };
  useEffect(() => {
    measure();
    const raf = requestAnimationFrame(measure);
    const observer = holeRef.current ? new ResizeObserver(measure) : null;
    if (observer && holeRef.current) observer.observe(holeRef.current);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      invoke('playlist-player:hide').catch(() => {});
      invoke('playlist-player:bounds', { rect: null }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing?.id]);

  useEffect(() => {
    if (!playing) return;
    const src = embedUrl(playing.url);
    if (/^https?:\/\//i.test(src)) {
      invoke('playlist-player:show', { src }).catch(() => {});
      const t = setTimeout(measure, 120);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing?.id, playing?.url]);

  return (
    <div ref={panelRef} className="playlist-panel" style={style} role="dialog" aria-label={playlist.name}>
      <div className="playlist-panel-head">
        <strong>{playlist.name}</strong>
        <span className="playlist-panel-count">{videos.length} {videos.length === 1 ? 'video' : 'videos'}</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="playlist-icon-btn" aria-label="Rename playlist" onClick={onRename}>
          <Pencil size={14} />
        </button>
        <button type="button" className="playlist-icon-btn" aria-label="Close playlist" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      {playing ? (
        <div className="playlist-player">
          <div ref={holeRef} className="playlist-frame" aria-label={playing.title} />
        </div>
      ) : (
        <div className="playlist-empty"><Play size={16} /> No videos yet</div>
      )}

      <div className="playlist-list">
        {videos.length === 0 && (
          <p className="playlist-empty-text">Play a video, then tap the video button in the sidebar to add it here.</p>
        )}
        {videos.map((video) => (
          <div key={video.id} className={`playlist-row ${playing && video.id === playing.id ? 'is-playing' : ''}`}>
            <button type="button" className="playlist-row-main" onClick={() => onPlay(video.id)}>
              <span className="playlist-row-play"><Play size={12} /></span>
              <span className="playlist-row-copy">
                <strong>{video.title}</strong>
                <small>{video.site || hostFromUrl(video.url)}</small>
              </span>
            </button>
            <button
              type="button"
              className="playlist-row-remove"
              aria-label={`Remove ${video.title}`}
              onClick={() => onRemoveVideo(video.id)}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
