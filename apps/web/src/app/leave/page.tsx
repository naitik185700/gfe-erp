'use client';

import { useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface LeaveApp {
  id: string;
  startDate: string;
  endDate: string;
  totalDays: string;
  reason: string;
  status: string;
  leaveType: { name: string };
  employee: { fullName: string; employeeCode: string };
}

export default function LeavePage() {
  const [items, setItems] = useState<LeaveApp[]>([]);

  const load = () => {
    apiFetch<LeaveApp[]>('/leave').then(setItems).catch(() => {});
  };

  useEffect(load, []);

  return (
    <ErpShell title="Leave Management" subtitle="Entitlements, overlap prevention & approval workflows">
      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">From</th>
              <th className="px-4 py-3">To</th>
              <th className="px-4 py-3">Days</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-3 font-medium">{l.employee.fullName}</td>
                <td className="px-4 py-3">{l.leaveType.name}</td>
                <td className="px-4 py-3">{l.startDate.slice(0, 10)}</td>
                <td className="px-4 py-3">{l.endDate.slice(0, 10)}</td>
                <td className="px-4 py-3">{l.totalDays}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold">{l.status}</span>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">No leave requests recorded yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
