'use client';

import { FormEvent, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface WfhApp {
  id: string;
  wfhDate: string;
  durationType: string;
  reason: string;
  status: string;
  employee: { employeeCode: string; fullName: string };
}

export default function WfhPage() {
  const [apps, setApps] = useState<WfhApp[]>([]);
  const [wfhDate, setWfhDate] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => {
    apiFetch<WfhApp[]>('/wfh').then(setApps).catch((e) => setMsg((e as Error).message));
  };

  useEffect(load, []);

  const apply = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/wfh/apply', { method: 'POST', body: JSON.stringify({ wfhDate, reason }) });
      setWfhDate('');
      setReason('');
      setMsg('WFH application submitted.');
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const decide = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await apiFetch(`/wfh/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision }) });
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <ErpShell title="WFH Management" subtitle="Date-specific remote work applications & IP waiver approvals">
      <div className="gfe-card p-6 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Apply for Work From Home</h2>
        <form onSubmit={apply} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input className="gfe-input" type="date" value={wfhDate} onChange={(e) => setWfhDate(e.target.value)} required />
          <input className="gfe-input md:col-span-2" placeholder="Reason for WFH" value={reason} onChange={(e) => setReason(e.target.value)} required />
          <button type="submit" className="gfe-btn-primary">Submit Application</button>
        </form>
        {msg && <p className="mt-2 text-xs text-slate-600">{msg}</p>}
      </div>

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {apps.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3 font-medium">{a.employee.fullName}</td>
                <td className="px-4 py-3">{a.wfhDate.slice(0, 10)}</td>
                <td className="px-4 py-3 text-slate-600">{a.reason}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold">{a.status}</span>
                </td>
                <td className="px-4 py-3 space-x-2">
                  {a.status === 'PENDING' && (
                    <>
                      <button onClick={() => decide(a.id, 'APPROVED')} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                      <button onClick={() => decide(a.id, 'REJECTED')} className="text-xs font-semibold text-rose-700 hover:underline">Reject</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
