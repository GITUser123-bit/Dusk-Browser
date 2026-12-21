import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './ui';

export function PanelShell({
  title,
  subtitle,
  onClose,
  actions,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  // Optional: pages inside a tab have no close button.
  onClose?: () => void;
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`panel-page ${wide ? 'is-wide' : ''}`}>
      <header className="panel-header">
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="panel-header-actions">
          {actions}
          {onClose && (
            <IconButton label="Close" onClick={onClose}>
              <X size={18} />
            </IconButton>
          )}
        </div>
      </header>
      <div className="panel-scroll">{children}</div>
    </div>
  );
}
