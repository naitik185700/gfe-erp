'use client';

import { useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface ActiveBreaksData {
  activeCount: number;
  maxSimultaneousBreaks: number;
  availableSlots: number;
  items: Array<{
    id: string;
    type: string;
    source: string;
    startedAt: string;
    reason?: string | null;
    employee: { employeeCode: string; fullName: string; department?: { name: string } };
  }>;
}

const BREAK_LABEL: Record<string, string> = {
  SHORT_BREAK_1: 'Morning Break (15m)',
  SHORT_BREAK_2: 'Afternoon Break (15m)',
  LUNCH: 'Lunch Break (45m)',
  MISCELLANEOUS: 'Washroom / Misc (7m)',
  AUTO_DISCONNECT: 'GPS Off Auto Break',
  EMERGENCY: 'Emergency Break',
};

const BREAK_BADGE: Record<string, string> = {
  SHORT_BREAK_1: 'bg-amber-100 text-amber-800',
  SHORT_BREAK_2: 'bg-orange-100 text-orange-800',
  LUNCH: 'bg-blue-100 text-blue-800',
  MISCELLANEOUS: 'bg-purple-100 text-purple-800',
  AUTO_DISCONNECT: 'bg-rose-100 text-rose-800',
  EMERGENCY: 'bg-slate-200 text-slate-800',
};

export default function BreaksPage() {
  const [data, setData] = useState<ActiveBreaksData | null>(null);
  const [history, setHistory] = useState<
    Array<{
      id: string;
      type: string;
      source: string;
      startedAt: string;
      endedAt?: string | null;
      durationMins?: number | null;
      isActive: boolean;
      employee: { employeeCode: string; fullName: string; department?: { name: string } };
    }>
  >([]);

  useEffect(() => {
    const load = () => {
      apiFetch<ActiveBreaksData>('/breaks/active').then(setData).catch(() => {});
      apiFetch<typeof history>('/breaks/today').then(setHistory).catch(() => {});
    };
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <ErpShell title="Break Management" subtitle="Live breaks & lunch — auto-refreshes every 15 seconds">
      <div className="gfe-card p-5 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-2">GFE Daily Break Schedule (IST)</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs text-slate-700">
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="font-semibold text-gfe-navy">Morning Break — 15 mins</div>
            <div className="text-slate-500 mt-0.5">Allowed after 90 mins from check-in (before 1:00 PM IST).</div>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="font-semibold text-gfe-navy">Lunch Break — 45 mins</div>
            <div className="text-slate-500 mt-0.5">Window: 1:00 PM to 1:45 PM IST daily.</div>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="font-semibold text-gfe-navy">Afternoon Break — 15 mins</div>
            <div className="text-slate-500 mt-0.5">Allowed at or after 3:00 PM IST (after lunch break).</div>
          </div>
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
            <div className="font-semibold text-amber-900">Washroom / Misc — 7 mins</div>
            <div className="text-amber-800 mt-0.5">Unlimited count. Deduction starts after limit exceeded.</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="gfe-card p-5">
          <div className="text-xs uppercase text-slate-500">Active Breaks & Lunch</div>
          <div className="mt-2 text-2xl font-bold text-amber-600">{data?.activeCount ?? 0}</div>
        </div>
        <div className="gfe-card p-5">
          <div className="text-xs uppercase text-slate-500">Simultaneous Limit</div>
          <div className="mt-2 text-2xl font-bold text-gfe-navy">{data?.maxSimultaneousBreaks ?? 2}</div>
        </div>
        <div className="gfe-card p-5">
          <div className="text-xs uppercase text-slate-500">Available Slots</div>
          <div className="mt-2 text-2xl font-bold text-emerald-600">{data?.availableSlots ?? 2}</div>
        </div>
      </div>

      <div className="gfe-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Break / Lunch Type</th>
              <th className="px-4 py-3">Started (IST)</th>
              <th className="px-4 py-3">Elapsed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.items ?? []).map((b) => {
              const elapsed = Math.max(0, Math.round((Date.now() - new Date(b.startedAt).getTime()) / 60_000));
              return (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium">
                    {b.employee.fullName} <span className="font-mono text-xs text-slate-400">({b.employee.employeeCode})</span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{b.employee.department?.name || 'Unassigned'}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${BREAK_BADGE[b.type] || 'bg-slate-100 text-slate-700'}`}>
                      {BREAK_LABEL[b.type] || b.type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {new Date(b.startedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-800">{elapsed}m</td>
                </tr>
              );
            })}
            {(!data || data.items.length === 0) && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No employees currently on break or lunch.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Today's Completed & Active Break History */}
      <div className="mt-6 gfe-card overflow-x-auto">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wide text-gfe-navy">
            Today&apos;s Break &amp; Lunch Log ({history.length})
          </h3>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50/50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Employee</th>
              <th className="px-4 py-2.5">Type</th>
              <th className="px-4 py-2.5">Started (IST)</th>
              <th className="px-4 py-2.5">Ended (IST)</th>
              <th className="px-4 py-2.5">Duration</th>
              <th className="px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {history.map((h) => (
              <tr key={h.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-medium">
                  {h.employee.fullName} <span className="font-mono text-xs text-slate-400">({h.employee.employeeCode})</span>
                </td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${BREAK_BADGE[h.type] || 'bg-slate-100 text-slate-700'}`}>
                    {BREAK_LABEL[h.type] || h.type}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-xs text-slate-600">
                  {new Date(h.startedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
                </td>
                <td className="px-4 py-2.5 text-xs text-slate-600">
                  {h.endedAt
                    ? new Date(h.endedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
                    : '—'}
                </td>
                <td className="px-4 py-2.5 text-xs font-semibold text-slate-800">
                  {h.durationMins !== null && h.durationMins !== undefined ? `${h.durationMins}m` : 'Active'}
                </td>
                <td className="px-4 py-2.5 text-xs">
                  {h.isActive ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-800">ON BREAK</span>
                  ) : (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">COMPLETED</span>
                  )}
                </td>
              </tr>
            ))}
            {history.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-400">
                  No breaks recorded today yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
