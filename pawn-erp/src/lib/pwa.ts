import { useSyncExternalStore } from 'react';

/**
 * Installable app (PWA): service worker registration, "new version" prompt and the
 * browser's install prompt. The worker (public/sw.js) is registered only in production
 * builds, or in development when VITE_PWA_DEV=true, so `vite` dev is never cached.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  canInstall: boolean;
  updateReady: boolean;
}

let state: PwaState = { canInstall: false, updateReady: false };
let installEvent: BeforeInstallPromptEvent | null = null;
let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<PwaState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function usePwa() {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
  return { ...s, install: promptInstall, applyUpdate };
}

async function promptInstall() {
  const e = installEvent;
  if (!e) return;
  installEvent = null;
  set({ canInstall: false });
  await e.prompt();
  await e.userChoice.catch(() => undefined);
}

/** Switch to the waiting version; the page reloads once it takes over. */
function applyUpdate() {
  if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
  else window.location.reload();
}

function watchForUpdate(reg: ServiceWorkerRegistration) {
  const offer = (sw: ServiceWorker | null) => {
    // Only an update when a version already controls the page (not the first install).
    if (sw && navigator.serviceWorker.controller) {
      waiting = sw;
      set({ updateReady: true });
    }
  };
  if (reg.waiting) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const sw = reg.installing;
    sw?.addEventListener('statechange', () => {
      if (sw.state === 'installed') offer(sw);
    });
  });
  // Check for a new deploy hourly and when the tab comes back.
  window.setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void reg.update().catch(() => {});
  });
}

export function setupPwa() {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // show our own button instead of the mini-infobar
    installEvent = e as BeforeInstallPromptEvent;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    set({ canInstall: false });
  });

  if (!('serviceWorker' in navigator)) return;
  const enabled = import.meta.env.PROD || import.meta.env.VITE_PWA_DEV === 'true';
  if (!enabled) {
    // Development: remove a worker left by an earlier production preview on this address.
    void navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => void r.unregister()));
    return;
  }

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !waiting) return;
    reloading = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(watchForUpdate)
      .catch((err) => console.warn('Service worker not registered:', err));
  });
}
