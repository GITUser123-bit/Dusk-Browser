import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { MusicApp } from '../types';

type Props = {
  app: MusicApp;
  side: 'left' | 'right' | 'top' | 'bottom';
  anchorRect: { left: number; top: number; right: number; bottom: number } | null;
  onClose: () => void;
  onMinimize?: () => void;
  onBounds: (rect: { left: number; top: number; width: number; height: number } | null) => void;
  onLoading: (loading: boolean) => void;
};

/**
 * Small music window inside Dusk (fix 2). The renderer draws only
 * the soft Dusk shell: title, reload, close, and a loading line.
 * The web page itself lives in a native child view placed exactly
 * over the hole below the head (main process, music-panel:bounds).
 * It stays loaded while the panel is closed, so her place is kept.
 * The desktop app is never brought to the front by this panel.
 */
export function MusicPanel({ app, side, anchorRect, onClose, onMinimize, onBounds, onLoading }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const holeRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { onMinimize?.(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onMinimize]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!panelRef.current) return;
      if (panelRef.current.contains(e.target as Node)) return;
      onMinimize?.();
    };
    const t = setTimeout(() => document.addEventListener('mousedown', handler), 0);
    return () => { clearTimeout(t); document.removeEventListener('mousedown', handler); };
  }, [onMinimize]);

  const measure = useCallback(() => {
    const hole = holeRef.current;
    if (!hole) { onBounds(null); return; }
    const r = hole.getBoundingClientRect();
    onBounds({ left: r.left, top: r.top, width: r.width, height: r.height });
  }, [onBounds]);

  useEffect(() => {
    measure();
    const raf = requestAnimationFrame(measure);
    const observer = typeof ResizeObserver !== 'undefined' && holeRef.current
      ? new ResizeObserver(measure)
      : null;
    if (observer && holeRef.current) observer.observe(holeRef.current);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [app.id, measure]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('dusk:app-panel-pos');
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.left === 'number' && typeof p.top === 'number') {
          const w = panelRef.current?.offsetWidth || 340;
          const h = panelRef.current?.offsetHeight || 420;
          setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, p.left)), top: Math.max(8, Math.min(window.innerHeight - h - 8, p.top)) });
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    const onResize = () => {
      setPos((prev) => {
        if (!prev) return prev;
        const w = panelRef.current?.offsetWidth || 340;
        const h = panelRef.current?.offsetHeight || 420;
        return { left: Math.max(8, Math.min(window.innerWidth - w - 8, prev.left)), top: Math.max(8, Math.min(window.innerHeight - h - 8, prev.top)) };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => { const raf = requestAnimationFrame(measure); return () => cancelAnimationFrame(raf); }, [pos, measure]);

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setDragging(true);
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
  };
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const w = panelRef.current?.offsetWidth || 340;
      const h = panelRef.current?.offsetHeight || 420;
      let left = e.clientX - dragOffset.current.x;
      let top = e.clientY - dragOffset.current.y;
      left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
      top = Math.max(8, Math.min(window.innerHeight - h - 8, top));
      setPos({ left, top });
    };
    const onUp = () => {
      setDragging(false);
      setPos((prev) => {
        if (!prev) return prev;
        const w = panelRef.current?.offsetWidth || 340;
        const h = panelRef.current?.offsetHeight || 420;
        let { left, top } = prev;
        const snap = 16;
        if (left < snap) left = 8;
        if (left + w > window.innerWidth - snap) left = window.innerWidth - w - 8;
        if (top < snap) top = 8;
        if (top + h > window.innerHeight - snap) top = window.innerHeight - h - 8;
        left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
        top = Math.max(8, Math.min(window.innerHeight - h - 8, top));
        try { localStorage.setItem('dusk:app-panel-pos', JSON.stringify({ left, top })); } catch {}
        return { left, top };
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging]);

  const style = (() => {
    const base: React.CSSProperties = { position: 'absolute', zIndex: 42 };
    if (pos) {
      return { ...base, left: pos.left, top: pos.top, height: Math.min(560, Math.max(380, window.innerHeight - 150)), boxShadow: dragging ? '0 24px 70px rgba(0,0,0,0.55)' : undefined };
    }
    const a = anchorRect;
    const height = Math.min(560, Math.max(380, window.innerHeight - 150));
    if (!a) return { ...base, right: 24, bottom: 24, height };
    if (side === 'right') {
      const top = Math.max(24, Math.min(a.top, window.innerHeight - height - 24));
      return { ...base, right: 24, top, height };
    }
    if (side === 'left') {
      const top = Math.max(24, Math.min(a.top, window.innerHeight - height - 24));
      return { ...base, left: 24, top, height };
    }
    if (side === 'bottom') {
      return { ...base, left: Math.max(24, Math.min(a.left, window.innerWidth - 368)), bottom: 24, height };
    }
    return { ...base, left: Math.max(24, Math.min(a.left, window.innerWidth - 368)), top: 24, height };
  })();

  return (
    <div ref={panelRef} className="music-panel" style={style} role="dialog" aria-label={`${app.name} web player`}>
      <div className="music-panel-head" onPointerDown={startDrag} style={{ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none' }}>
        {app.icon ? (
          <img src={app.icon} alt="" className="music-panel-icon" draggable={false} />
        ) : (
          <span className="music-panel-letter" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</span>
        )}
        <strong>{app.name}</strong>
        <span className="playlist-panel-count">web player</span>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="playlist-icon-btn"
          aria-label={`Reload ${app.name}`}
          onClick={() => onLoading(true)}
        >
          <RotateCcw size={14} />
        </button>
        <button type="button" className="playlist-icon-btn" aria-label="Close music player" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div ref={holeRef} className="music-panel-hole" aria-hidden="true" />
    </div>
  );
}
