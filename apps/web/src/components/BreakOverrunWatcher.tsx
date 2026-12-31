'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, BellRing, X } from 'lucide-react';
import { DEFAULT_EXEMPT_EMAILS } from '@gfe/shared';
import { CurrentUser, apiFetch } from '@/lib/api';

interface ActiveBreakItem {
  id: string;
  type: string;
  startedAt: string;
  employee: { id: string; fullName: string };
}

const BREAK_LIMIT_MINS: Record<string, number> = {
  SHORT_BREAK_1: 15,
  SHORT_BREAK_2: 15,
  LUNCH: 45,
  MISCELLANEOUS: 7,
};

const BREAK_LABEL: Record<string, string> = {
  SHORT_BREAK_1: 'Morning Break',
  SHORT_BREAK_2: 'Afternoon Break',
  LUNCH: 'Lunch Break',
  MISCELLANEOUS: 'Washroom / Misc Break',
};

async function fireMobileNotification(title: string, body: string) {
  if (typeof window === 'undefined') return;
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate([250, 120, 250]);
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(title, {
          body,
          icon: '/gfe-icon.svg',
          badge: '/gfe-icon.svg',
          tag: 'gfe-break-warning',
          renotify: true,
          data: { url: '/attendance' },
        } as NotificationOptions);
      } else {
        new Notification(title, { body, icon: '/gfe-icon.svg', tag: 'gfe-break-warning' });
      }
    }
  } catch {
    // ignore notification errors on unsupported browsers
  }
}

export function BreakOverrunWatcher({ user }: { user: CurrentUser | null }) {
  const [banner, setBanner] = useState<{
    level: 'warn' | 'critical';
    title: string;
    message: string;
  } | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>('default');
  const lastAlertKeyRef = useRef<string>('');

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPerm(Notification.permission);
    }
  }, []);

  useEffect(() => {
    if (
      !user ||
      !user.employeeId ||
      user.isSuperAdmin ||
      (DEFAULT_EXEMPT_EMAILS as readonly string[]).includes(user.email.trim().toLowerCase())
    )
      return;

    const check = async () => {
      try {
        const res = await apiFetch<{ items: ActiveBreakItem[] }>('/breaks/active');
        const mine = res.items.find((b) => b.employee?.id === user.employeeId);
        if (!mine) {
          setBanner(null);
          lastAlertKeyRef.current = '';
          return;
        }

        const limitMins = BREAK_LIMIT_MINS[mine.type];
        if (!limitMins) {
          setBanner(null);
          return;
        }

        const elapsedMins = Math.floor((Date.now() - new Date(mine.startedAt).getTime()) / 60_000);
        const label = BREAK_LABEL[mine.type] || mine.type;

        if (elapsedMins >= limitMins) {
          const overBy = elapsedMins - limitMins;
          const title = `${label} Exceeded — Deduction Started!`;
          const message =
            overBy === 0
              ? `Your ${limitMins}-min ${label.toLowerCase()} is over. Deduction time has started — end break now. You can complete it with extra time from the 20th of the month.`
              : `Exceeded by ${overBy} min(s) (${elapsedMins}m / ${limitMins}m). Deduction time has started — return and click End Break now. You can complete it via extra time after the 20th.`;

          setBanner({ level: 'critical', title, message });

          // Repeat mobile warning notification every minute while exceeded
          const key = `${mine.id}-over-${elapsedMins}`;
          if (lastAlertKeyRef.current !== key) {
            lastAlertKeyRef.current = key;
            void fireMobileNotification(title, message);
          }
        } else if (elapsedMins === limitMins - 1) {
          const title = `1 Min Left — ${label}`;
          const message = `Your ${label.toLowerCase()} ends in 1 minute (${elapsedMins}m / ${limitMins}m). Please prepare to return.`;
          setBanner({ level: 'warn', title, message });

          const key = `${mine.id}-warn-${elapsedMins}`;
          if (lastAlertKeyRef.current !== key) {
            lastAlertKeyRef.current = key;
            void fireMobileNotification(title, message);
          }
        } else {
          setBanner(null);
        }
      } catch {
        // ignore transient polling errors
      }
    };

    void check();
    const timer = setInterval(() => void check(), 15_000);
    return () => clearInterval(timer);
  }, [user]);

  const requestAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  if (!banner) return null;

  return (
    <div
      className={`fixed top-16 left-0 right-0 z-50 px-4 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3 ${
        banner.level === 'critical'
          ? 'bg-rose-600 text-white'
          : 'bg-amber-400 text-slate-900'
      }`}
    >
      <div className="flex items-center gap-2.5 text-sm font-semibold">
        <AlertTriangle className="h-5 w-5 shrink-0" />
        <div>
          <span className="font-bold">{banner.title}</span>{' '}
          <span className="font-normal">{banner.message}</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {notifPerm === 'default' && (
          <button
            onClick={() => void requestAlerts()}
            className="inline-flex items-center gap-1 rounded-lg bg-white/20 px-3 py-1 text-xs font-bold hover:bg-white/30"
          >
            <BellRing className="h-3.5 w-3.5" /> Enable Phone Alerts
          </button>
        )}
        <Link
          href="/attendance"
          className={`rounded-lg px-3 py-1 text-xs font-bold ${
            banner.level === 'critical'
              ? 'bg-white text-rose-700 hover:bg-rose-50'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          End Break
        </Link>
        <button
          onClick={() => setBanner(null)}
          className="rounded p-1 hover:bg-black/10"
          aria-label="Dismiss warning"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
