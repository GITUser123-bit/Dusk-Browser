import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';
import { X } from 'lucide-react';
import { Select as DuskSelect } from './Select';
import { Tooltip } from './Tooltip';

export function IconButton({
  label,
  children,
  className = '',
  active = false,
  noTooltip = false,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ReactNode;
  active?: boolean;
  // Buttons that open the overlay (for example the main menu button)
  // must not show a tooltip: the tooltip uses the same overlay and
  // would replace the panel, and leaving the button would hide it.
  noTooltip?: boolean;
}) {
  // The app tooltip replaces the native title box on every icon button.
  const { title: _ignored, ...rest } = props;
  const button = (
    <button
      type="button"
      className={`icon-button ${active ? 'is-active' : ''} ${className}`}
      aria-label={label}
      {...rest}
    >
      {children}
    </button>
  );
  return noTooltip ? button : <Tooltip text={label}>{button}</Tooltip>;
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`toggle ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-thumb" />
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`field ${className}`}>
      <span className="field-copy">
        <span className="field-label">{label}</span>
        {hint && <span className="field-hint">{hint}</span>}
      </span>
      <span className="field-control">{children}</span>
    </label>
  );
}

export function TextInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`text-input ${className}`} {...props} />;
}

export function Select({
  value,
  onChange,
  children,
  label,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  label?: string;
  disabled?: boolean;
}) {
  // App-owned dropdown: no native white Windows list, ever.
  // No select-input class: its native-select padding would squish the field.
  return (
    <DuskSelect value={value} onChange={onChange} label={label} disabled={disabled}>
      {children}
    </DuskSelect>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  width = 560,
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  footer?: ReactNode;
}) {
  const [closing, setClosing] = useState(false);
  const done = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const requestClose = () => {
    if (done.current || closing) return;
    setClosing(true);
    window.setTimeout(() => {
      done.current = true;
      closeRef.current();
    }, 165);
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') requestCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className={`modal-backdrop ${closing ? 'is-closing' : ''}`} onMouseDown={(event) => event.target === event.currentTarget && requestClose()}>
      <section className={`modal-card ${closing ? 'is-closing' : ''}`} style={{ maxWidth: width }} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton label="Close" onClick={requestClose}>
            <X size={17} />
          </IconButton>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </section>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'accent' | 'danger' | 'success' }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
