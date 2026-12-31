'use client';

import { useEffect, useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaRegister() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsOffline(!navigator.onLine);
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                setUpdateReady(true);
              }
            });
          });
        })
        .catch(() => {});
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  return (
    <>
      {isOffline && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-rose-700 text-white px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 shadow-lg">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>You are offline — attendance actions require a live connection and will not be recorded offline.</span>
        </div>
      )}

      {updateReady && (
        <div className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-50 flex items-center gap-3 rounded-xl bg-emerald-700 px-4 py-3 text-white shadow-2xl">
          <RefreshCw className="h-4 w-4 shrink-0" />
          <div className="text-xs flex-1">
            <div className="font-bold">Update Available</div>
            <div className="text-emerald-100 text-[11px]">Reload to get the latest GFE ERP version.</div>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
          >
            Reload
          </button>
        </div>
      )}

      {deferredPrompt && !dismissed && !updateReady && (
        <div className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-50 flex items-center gap-3 rounded-xl bg-gfe-navy px-4 py-3 text-white shadow-2xl border border-gfe-gold/40">
          <Download className="h-4 w-4 text-gfe-gold shrink-0" />
          <div className="text-xs flex-1">
            <div className="font-bold">Install GFE ERP App</div>
            <div className="text-slate-300 text-[11px]">Add to your home screen for quick access</div>
          </div>
          <button
            onClick={() => void handleInstall()}
            className="rounded-lg bg-gfe-gold px-3 py-1.5 text-xs font-bold text-gfe-navy hover:opacity-90"
          >
            Install
          </button>
          <button onClick={() => setDismissed(true)} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
}
