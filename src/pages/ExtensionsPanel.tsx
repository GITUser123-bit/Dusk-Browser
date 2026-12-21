import { useEffect, useState } from 'react';
import { Pin, Puzzle, Trash2, Upload } from 'lucide-react';
import type { ExtensionInfo } from '../types';
import { invoke } from '../lib/api';
import { PanelShell } from '../components/PanelShell';
import { EmptyState, Toggle } from '../components/ui';

type Props = {
  extensions: ExtensionInfo[];
  onExtensions: (extensions: ExtensionInfo[]) => void;
};

export function ExtensionsPanel({ extensions, onExtensions }: Props) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    invoke<ExtensionInfo[]>('extensions:list')
      .then((list) => onExtensions(list))
      .catch(() => {});
  }, [onExtensions]);

  const loadUnpackedFolder = async () => {
    setBusy('load-folder');
    setMessage('');
    try {
      const result = await invoke<ExtensionInfo | null>('extensions:install');
      const list = await invoke<ExtensionInfo[]>('extensions:list');
      onExtensions(list);
      if (result) setMessage(`Loaded ${result.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load the extension.');
    } finally {
      setBusy('');
    }
  };

  const loadCrx = async () => {
    setBusy('load-crx');
    setMessage('');
    try {
      const result = await invoke<ExtensionInfo | null>('extensions:install-crx');
      const list = await invoke<ExtensionInfo[]>('extensions:list');
      onExtensions(list);
      if (result) setMessage(`Loaded ${result.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load the extension.');
    } finally {
      setBusy('');
    }
  };

  const openOptions = async (extension: ExtensionInfo) => {
    setBusy(extension.id);
    setMessage('');
    try {
      await invoke('extensions:open', { id: extension.id });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open the extension.');
    } finally {
      setBusy('');
    }
  };

  const setEnabled = async (extension: ExtensionInfo, enabled: boolean) => {
    setBusy(extension.id);
    setMessage('');
    try {
      const list = await invoke<ExtensionInfo[]>('extensions:enable', { id: extension.id, enabled });
      onExtensions(list);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not change the extension.');
    } finally {
      setBusy('');
    }
  };

  const togglePin = async (extension: ExtensionInfo) => {
    setBusy(extension.id);
    setMessage('');
    try {
      const list = await invoke<ExtensionInfo[]>('extensions:pin', { id: extension.id, pinned: !extension.pinned });
      onExtensions(list);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not change the pin.');
    } finally {
      setBusy('');
    }
  };

  const remove = async (extension: ExtensionInfo) => {
    if (!window.confirm(`Remove ${extension.name} and its local extension data?`)) return;
    setBusy(extension.id);
    setMessage('');
    try {
      await invoke('extensions:remove', { id: extension.id });
      const list = await invoke<ExtensionInfo[]>('extensions:list');
      onExtensions(list);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not remove the extension.');
    } finally {
      setBusy('');
    }
  };

  return (
    <PanelShell
      title="Extensions"
      subtitle="Extensions you load from a folder on this computer."
      actions={
        <>
          <button className="button secondary" onClick={loadCrx} disabled={busy === 'load-crx'}>
            <Upload size={15} /> Load .crx file
          </button>
          <button className="button primary" onClick={loadUnpackedFolder} disabled={busy === 'load-folder'}>
            <Upload size={15} /> Load unpacked folder
          </button>
        </>
      }
    >
      <div className="manager-card extensions-card">
        {message && <p className="manager-message" role="status">{message}</p>}
        {extensions.length ? (
          <div className="extension-list">
            {extensions.map((extension) => {
              const permissions = [...(extension.permissions || []), ...(extension.hostPermissions || [])];
              return (
                <article className="extension-row" key={extension.id}>
                  <div className="extension-icon">
                    {extension.iconUrl ? <img src={extension.iconUrl} alt="" style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'contain' }} /> : <Puzzle size={20} />}
                  </div>
                  <div className="extension-copy">
                    <strong>{extension.name}</strong>
                    <span>Version {extension.version} · Manifest v{extension.manifestVersion || 3}</span>
                    {extension.description && <p>{extension.description}</p>}
                    {permissions.length ? (
                      <p className="permission-note">This extension asks for permissions: {permissions.join(', ')}.</p>
                    ) : null}
                  </div>
                  <div className="extension-actions">
                    <button
                      className="mini-button"
                      disabled={busy === extension.id}
                      onClick={() => togglePin(extension)}
                      aria-pressed={Boolean(extension.pinned)}
                    >
                      <Pin size={13} /> {extension.pinned ? 'Unpin' : 'Pin'}
                    </button>
                    {extension.optionsUrl && (
                      <button className="mini-button" disabled={busy === extension.id} onClick={() => openOptions(extension)}>
                        Options
                      </button>
                    )}
                    <Toggle
                      checked={extension.enabled}
                      label={`${extension.enabled ? 'Turn off' : 'Turn on'} ${extension.name}`}
                      disabled={busy === extension.id}
                      onChange={(value) => setEnabled(extension, value)}
                    />
                    <button
                      className="icon-button"
                      title="Remove extension"
                      aria-label={`Remove ${extension.name}`}
                      disabled={busy === extension.id}
                      onClick={() => remove(extension)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<Puzzle size={24} />}
            title="No extensions loaded"
            description="Dusk only loads unpacked extensions for now."
          />
        )}
      </div>
    </PanelShell>
  );
}
