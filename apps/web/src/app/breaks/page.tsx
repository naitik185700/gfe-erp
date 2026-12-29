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
    employee: { employeeCode: string; fullName: string; department?: { name: string } };
  }>;
}

export default function BreaksPage() {
  const [data, setData] = useState<ActiveBreaksData | null>(null);

  useEffect(() => {
    apiFetch<ActiveBreaksData>('/breaks/active').then(setData).catch(() => {});
  }, []);

  return (
    <ErpShell title="Break Management" subtitle="Live concurrency slots enforced via PostgreSQL serializable transactions">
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
            <div className="font-semibold text-amber-900">Washroom / Misc — 7m + 1m grace</div>
            <div className="text-amber-800 mt-0.5">Unlimited count. Wi-Fi disconnect allowed during all breaks. Deduction starts after 8 mins.</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="gfe-card p-5">
          <div className="text-xs uppercase text-slate-500">Active Breaks</div>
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

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Break Type</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Started At</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.items ?? []).map((b) => (
              <tr key={b.id}>
                <td className="px-4 py-3 font-medium">{b.employee.fullName} ({b.employee.employeeCode})</td>
                <td className="px-4 py-3">{b.type}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{b.source}</td>
                <td className="px-4 py-3 text-slate-600">{new Date(b.startedAt).toLocaleTimeString()}</td>
              </tr>
            ))}
            {(!data || data.items.length === 0) && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                  No employees currently on break.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
