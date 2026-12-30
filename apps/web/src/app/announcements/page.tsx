'use client';

import { FormEvent, useEffect, useState } from 'react';
import { BellRing, Megaphone, Trash2 } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser } from '@/lib/api';
import { playNotificationSound } from '@/lib/notify';

interface Announcement {
  id: string;
  title: string;
  message: string;
  priority: 'NORMAL' | 'IMPORTANT' | 'URGENT';
  createdByEmail: string;
  createdAt: string;
}

const PRIORITY_STYLE: Record<string, string> = {
  NORMAL: 'bg-slate-100 text-slate-700',
  IMPORTANT: 'bg-amber-100 text-amber-800',
  URGENT: 'bg-rose-100 text-rose-800',
};

export default function AnnouncementsPage() {
  const [items, setItems] = useState<Announcement[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<'NORMAL' | 'IMPORTANT' | 'URGENT'>('NORMAL');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [notifPerm, setNotifPerm] = useState<string>('default');

  const user = getStoredUser();
  const canPublish = Boolean(
    user?.isSuperAdmin ||
      user?.roles?.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code)),
  );

  const load = () => {
    apiFetch<Announcement[]>('/announcements')
      .then(setItems)
      .catch((e) => setError((e as Error).message));
  };

  useEffect(() => {
    load();
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPerm(Notification.permission);
    }
  }, []);

  const enableAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      playNotificationSound();
      setMsg('Mobile alerts & notification sound enabled!');
    }
  };

  const publish = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const res = await apiFetch<{ notifiedCount: number }>('/announcements', {
        method: 'POST',
        body: JSON.stringify({ title, message, priority }),
      });
      setTitle('');
      setMessage('');
      setPriority('NORMAL');
      setMsg(`Announcement published and sent to ${res.notifiedCount} user(s) with mobile alert + sound!`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this announcement?')) return;
    try {
      await apiFetch(`/announcements/${id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <ErpShell title="Announcements" subtitle="Company-wide broadcasts with mobile notification & sound alerts">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">{error}</div>}

      {notifPerm !== 'granted' && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-blue-900">
            <strong>Turn on Phone Alerts &amp; Sound:</strong> Enable notifications so you hear a chime and get a mobile alert whenever HR or Super Admin posts an announcement.
          </div>
          <button onClick={() => void enableAlerts()} className="gfe-btn-primary text-xs py-1.5 px-3">
            <BellRing className="h-3.5 w-3.5" /> Enable Alerts &amp; Sound
          </button>
        </div>
      )}

      {canPublish && (
        <div className="gfe-card p-6 mb-6">
          <div className="flex items-center gap-2 mb-3">
            <Megaphone className="h-4 w-4 text-gfe-navy" />
            <h2 className="text-sm font-bold text-gfe-navy">Publish New Announcement</h2>
          </div>
          <form onSubmit={publish} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                className="gfe-input md:col-span-2"
                placeholder="Announcement Title (e.g. Saturday WFH Notice)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
              <select
                className="gfe-input"
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'NORMAL' | 'IMPORTANT' | 'URGENT')}
              >
                <option value="NORMAL">Normal</option>
                <option value="IMPORTANT">Important</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <textarea
              className="gfe-input"
              rows={3}
              placeholder="Write your message for all employees..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
            <button type="submit" disabled={busy} className="gfe-btn-primary text-xs">
              <Megaphone className="h-3.5 w-3.5" /> {busy ? 'Sending...' : 'Publish & Notify All Employees'}
            </button>
          </form>
        </div>
      )}

      <div className="space-y-3">
        {items.map((a) => (
          <div key={a.id} className="gfe-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${PRIORITY_STYLE[a.priority] || PRIORITY_STYLE.NORMAL}`}>
                    {a.priority}
                  </span>
                  <h3 className="text-base font-bold text-gfe-navy">{a.title}</h3>
                </div>
                <p className="mt-2 text-sm text-slate-700 whitespace-pre-wrap">{a.message}</p>
                <p className="mt-2 text-[11px] text-slate-400">
                  Posted by {a.createdByEmail} • {new Date(a.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                </p>
              </div>
              {canPublish && (
                <button
                  onClick={() => void remove(a.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  title="Delete announcement"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="gfe-card p-10 text-center text-sm text-slate-400">
            No announcements published yet.
          </div>
        )}
      </div>
    </ErpShell>
  );
}
