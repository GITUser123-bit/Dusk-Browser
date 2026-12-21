import type { DuskEvent } from '../types';

declare global {
  interface Window {
    dusk: {
      invoke<T = unknown>(method: string, payload?: Record<string, unknown>): Promise<T>;
      onEvent(callback: (event: DuskEvent) => void): () => void;
      platform: string;
      versions: { chrome: string; electron: string };
    };
  }
}

export function invoke<T = unknown>(method: string, payload: Record<string, unknown> = {}) {
  if (!window.dusk) return Promise.reject(new Error('Dusk desktop bridge is unavailable.'));
  return window.dusk.invoke<T>(method, payload);
}

export function onEvent(callback: (event: DuskEvent & Record<string, unknown>) => void) {
  return window.dusk?.onEvent(callback) ?? (() => {});
}

export function isDesktop() {
  return Boolean(window.dusk);
}
