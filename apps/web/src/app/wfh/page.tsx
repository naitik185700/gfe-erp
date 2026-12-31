'use client';

import { FormEvent, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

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
  const [bulkDate, setBulkDate] = useState('');
  const [bulkReason, setBulkReason] = useState('Saturday Occasional WFH');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const user = getStoredUser();
  const canApprove = hasPermission(user, 'wfh.approve');

  const load = () => {
    apiFetch<WfhApp[]>('/wfh').then(setApps).catch((e) => setError((e as Error).message));
  };

  useEffect(load, []);

  const apply = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/wfh/apply', { method: 'POST', body: JSON.stringify({ wfhDate, reason }) });
      setWfhDate('');
      setReason('');
      setMsg('WFH application submitted. HR & Super Admin have been notified.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const allowBulk = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      const res = await apiFetch<{ grantedCount: number; wfhDate: string }>('/wfh/bulk-allow', {
        method: 'POST',
        body: JSON.stringify({ wfhDate: bulkDate, reason: bulkReason }),
      });
      setBulkDate('');
      setMsg(`Occasional WFH approved for ${res.grantedCount} employees on ${res.wfhDate}. Notifications sent.`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const decide = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    setMsg('');
    setError('');
    try {
      await apiFetch(`/wfh/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision }) });
      setMsg(`WFH request ${decision.toLowerCase()}. Employee has been notified.`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ErpShell title="WFH Management" subtitle="Date-specific remote work, Saturday occasional WFH & approval notifications">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">{error}</div>}

      <div className="gfe-card p-6 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Apply for Work From Home</h2>
        <form onSubmit={apply} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input className="gfe-input" type="date" value={wfhDate} onChange={(e) => setWfhDate(e.target.value)} required />
          <input className="gfe-input md:col-span-2" placeholder="Reason for WFH" value={reason} onChange={(e) => setReason(e.target.value)} required />
          <button type="submit" className="gfe-btn-primary">Submit Application</button>
        </form>
      </div>

      {canApprove && (
        <div className="gfe-card p-6 mb-6 border-indigo-200 bg-indigo-50/40">
          <h2 className="text-sm font-bold text-gfe-navy mb-1">Allow Occasional / Saturday WFH (All Employees)</h2>
          <p className="text-xs text-slate-600 mb-3">Working schedule is Monday–Saturday. Use this to grant WFH to all active employees on a specific Saturday or occasion.</p>
          <form onSubmit={allowBulk} className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input className="gfe-input" type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} required />
            <input className="gfe-input md:col-span-2" placeholder="Occasion / description" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} required />
            <button type="submit" className="gfe-btn-primary">Allow WFH for All</button>
          </form>
        </div>
      )}

      <div className="gfe-card overflow-x-auto">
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
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${a.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : a.status === 'REJECTED' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                    {a.status}
                  </span>
                </td>
                <td className="px-4 py-3 space-x-2">
                  {canApprove && a.status === 'PENDING' && (
                    <>
                      <button onClick={() => void decide(a.id, 'APPROVED')} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                      <button onClick={() => void decide(a.id, 'REJECTED')} className="text-xs font-semibold text-rose-700 hover:underline">Reject</button>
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
