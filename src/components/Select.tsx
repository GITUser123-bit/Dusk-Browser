import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { Check, ChevronDown } from 'lucide-react';
import { showOverlay, hideOverlay, registerOverlayHandlers } from '../lib/overlay';

/**
 * App-owned dropdown. Replaces the native <select>, whose open list is drawn
 * by Windows (white box, blue highlight, sharp corners).
 *
 * The list is rendered in a portal with fixed positioning so it is never
 * clipped by a card's overflow or a scrolling panel.
 *
 * Two shapes are supported:
 *  - options: plain {value,label} list (new code).
 *  - children: existing <option> elements, read into the same list so call
 *    sites keep their markup.
 */
export type SelectOption = { value: string; label: string };

function optionsFromChildren(children: ReactNode): SelectOption[] {
  const list: SelectOption[] = [];
  const walk = (node: ReactNode) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node && typeof node === 'object' && 'props' in node) {
      const props = (node as { props?: Record<string, unknown> }).props ?? {};
      const value = props.value !== undefined ? String(props.value) : '';
      const label =
        typeof props.children === 'string' || typeof props.children === 'number'
          ? String(props.children)
          : value;
      list.push({ value, label });
    }
  };
  walk(children);
  return list;
}

type Placement = { left: number; top: number; width: number };

// Marker so other code (and tests) can tell a Dusk dropdown list from
// a native <select> popup. The list is drawn in the overlay window.
export const DUSK_SELECT_LIST_CLASS = 'dusk-select-list';

export function Select({
  value,
  onChange,
  options,
  children,
  label,
  disabled = false,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  options?: SelectOption[];
  children?: ReactNode;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const requestClose = useCallback(() => {
    setOpen(false);
    hideOverlay();
  }, []);
  const [placement, setPlacement] = useState<Placement>({ left: 0, top: 0, width: 200 });
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listRefSafe = listRef;
  const list = options ?? optionsFromChildren(children);
  const current = list.find((item) => item.value === value) ?? list[0];

  const place = useCallback(() => {
    const field = fieldRef.current;
    if (!field) return;
    const rect = field.getBoundingClientRect();
    const estimatedHeight = Math.min(280, list.length * 38 + 16);
    const spaceBelow = window.innerHeight - rect.bottom;
    const above = spaceBelow < estimatedHeight + 16 && rect.top > estimatedHeight + 16;
    setPlacement({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      top: above ? rect.top - estimatedHeight - 6 : rect.bottom + 6,
      width: Math.max(rect.width, 190),
    });
  }, [list.length]);

  useEffect(() => {
    if (!open) return;
    place();
    const r = fieldRef.current?.getBoundingClientRect();
    if (r) {
      const estimatedHeight = Math.min(280, list.length * 38 + 16);
      const spaceBelow = window.innerHeight - r.bottom;
      const above = spaceBelow < estimatedHeight + 16 && r.top > estimatedHeight + 16;
      const p = {
        left: Math.max(8, Math.min(r.left, window.innerWidth - r.width - 8)),
        top: above ? r.top - estimatedHeight - 6 : r.bottom + 6,
        width: Math.max(r.width, 190),
      };
      setPlacement(p);
      showOverlay({
        kind: 'select',
        left: p.left,
        top: p.top,
        width: p.width,
        value,
        options: list.map((o) => ({ value: o.value, label: o.label })),
        activeIndex: Math.max(0, list.findIndex((o) => o.value === value)),
      });
      registerOverlayHandlers({
        onSelect: (v: string) => {
          onChange(v);
          setOpen(false);
          hideOverlay();
          fieldRef.current?.focus();
        },
        onOverlayDismiss: () => requestClose(),
      });
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      requestClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
    };
    const onScroll = (event: Event) => {
      // Scrolling inside the list itself is fine; page scroll closes it.
      if (event.target instanceof Node && listRef.current?.contains(event.target)) return;
      requestClose();
    };
    const onResize = () => place();
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, place, requestClose]);

  const choose = (option: SelectOption) => {
    onChange(option.value);
    requestClose();
    fieldRef.current?.focus();
  };

  return (
    <div className={`dusk-select ${open ? 'is-open' : ''} ${className}`} ref={rootRef}>
      <button
        ref={fieldRef}
        type="button"
        className="dusk-select-field"
        aria-label={label ?? current?.label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!open) place();
          setOpen((state) => !state);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            place();
            setOpen(true);
          }
        }}
      >
        <span className="dusk-select-value">{current?.label ?? ''}</span>
        <ChevronDown size={14} className="dusk-select-chevron" />
      </button>
      {open && (
        <div
          ref={listRef}
          className="dusk-select-list"
          role="listbox"
          aria-label={label ?? 'Options'}
          style={{ left: placement.left, top: placement.top, width: placement.width }}
        >
          {list.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`dusk-select-option ${option.value === value ? 'is-selected' : ''}`}
              onClick={() => choose(option)}
            >
              <span>{option.label}</span>
              {option.value === value && <Check size={13} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
