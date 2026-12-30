'use client';

import { useEffect, useState } from 'react';
import { Download, Edit3, ShieldAlert, X } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { API_URL, apiFetch, getAccessToken, getStoredUser, hasPermission } from '@/lib/api';

interface Payslip {
  id: string;
  entryId: string;
  payslipNumber: string;
  periodYear: number;
  periodMonth: number;
  netPayable: string;
  paymentStatus: string;
  employee: { employeeCode: string; fullName: string };
  entry: {
    bonusAmount: string;
    overtimeAmount: string;
    totalDeficitMins: number;
    rawDeficitMins?: number;
    recoveredDeficitMins?: number;
    remainingDeficitMins?: number;
    grossEarnings: string;
  };
}

export default function PayslipsPage() {
  const [items, setItems] = useState<Payslip[]>([]);
  const [editing, setEditing] = useState<Payslip | null>(null);
  const [bonusAmount, setBonusAmount] = useState('0');
  const [overtimeAmount, setOvertimeAmount] = useState('0');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const user = getStoredUser();
  const canReadAll = Boolean(user?.isSuperAdmin || hasPermission(user, 'payslips.read_all'));
  const canEdit = Boolean(user?.isSuperAdmin || hasPermission(user, 'payroll.manage'));

  const load = () => {
    if (!canReadAll) return;
    apiFetch<Payslip[]>('/payroll/payslips').then(setItems).catch((e) => setError((e as Error).message));
  };

  useEffect(load, [canReadAll]);

  const downloadPdf = async (id: string, filename: string) => {
    const token = getAccessToken();
    const res = await fetch(`${API_URL}/payroll/payslips/${id}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openEdit = (p: Payslip) => {
    setEditing(p);
    setBonusAmount(p.entry?.bonusAmount || '0');
    setOvertimeAmount(p.entry?.overtimeAmount || '0');
    setReason('');
    setMsg('');
    setError('');
  };

  const saveEdit = async () => {
    if (!editing || !reason.trim()) {
      setError('A description/reason is required to adjust payslips.');
      return;
    }
    try {
      await apiFetch(`/payroll/entries/${editing.entryId}/adjust`, {
        method: 'PATCH',
        body: JSON.stringify({
          bonusAmount: Number(bonusAmount),
          overtimeAmount: Number(overtimeAmount),
          reason: reason.trim(),
        }),
      });
      setMsg(`Updated payslip ${editing.payslipNumber} (saved to Audit Logs).`);
      setEditing(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const waiveDeductions = async () => {
    if (!editing || !reason.trim()) {
      setError('Please enter a reason before clearing deduction time.');
      return;
    }
    try {
      await apiFetch(`/payroll/entries/${editing.entryId}/adjust`, {
        method: 'PATCH',
        body: JSON.stringify({
          deficitDeduction: 0,
          unpaidLeaveDeduction: 0,
          otherDeductions: 0,
          reason: reason.trim(),
        }),
      });
      setMsg(`Cleared all deductions for ${editing.payslipNumber} (saved to Audit Logs).`);
      setEditing(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!canReadAll) {
    return (
      <ErpShell title="Payslips" subtitle="Restricted Module">
        <div className="gfe-card p-8 text-center space-y-2 max-w-lg mx-auto">
          <ShieldAlert className="h-8 w-8 text-rose-600 mx-auto" />
          <h2 className="text-base font-bold text-gfe-navy">HR &amp; Super Admin Only</h2>
          <p className="text-xs text-slate-600">
            Salary details, deductions, and payslips are strictly confidential and accessible only to HR and Super Admin.
          </p>
        </div>
      </ErpShell>
    );
  }

  return (
    <ErpShell title="Payslips & Deductions (HR Only)" subtitle="Per-minute automatic breach deductions based on exact employee salary">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">{error}</div>}

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Payslip No</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3">Gross</th>
              <th className="px-4 py-3">Deduction Time</th>
              <th className="px-4 py-3">Net Payable</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3 font-mono text-xs">{p.payslipNumber}</td>
                <td className="px-4 py-3 font-medium">
                  {p.employee.fullName}
                  {p.entry?.totalDeficitMins > 0 && (
                    <div className="text-[11px] text-rose-600">{p.entry.totalDeficitMins}m breached</div>
                  )}
                </td>
                <td className="px-4 py-3">{p.periodYear}-{String(p.periodMonth).padStart(2, '0')}</td>
                <td className="px-4 py-3 text-slate-700">₹{p.entry?.grossEarnings ?? '0'}</td>
                <td className="px-4 py-3 text-rose-600 font-semibold">
                  {p.entry?.remainingDeficitMins ?? p.entry?.totalDeficitMins ?? 0} mins
                  {(p.entry?.recoveredDeficitMins ?? 0) > 0 && (
                    <div className="text-[10px] font-normal text-emerald-700">
                      {p.entry.recoveredDeficitMins}m recovered
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 font-bold text-emerald-700">₹{p.netPayable}</td>
                <td className="px-4 py-3 space-x-3 whitespace-nowrap">
                  <button onClick={() => void downloadPdf(p.id, p.payslipNumber)} className="inline-flex items-center gap-1 text-xs font-semibold text-gfe-navy hover:underline">
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                  {canEdit && (
                    <button onClick={() => openEdit(p)} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline">
                      <Edit3 className="h-3.5 w-3.5" /> Edit Deductions
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">No payslips generated yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gfe-navy">Manage Deductions — {editing.employee.fullName}</h3>
              <button onClick={() => setEditing(null)} className="p-1 text-slate-500 hover:bg-slate-100 rounded">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1 text-slate-700">
                <div className="flex justify-between">
                  <span>Total Breached Time:</span>
                  <strong>{editing.entry?.rawDeficitMins ?? editing.entry?.totalDeficitMins ?? 0} mins</strong>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Completed (Post-20th Extra Time):</span>
                  <strong>{editing.entry?.recoveredDeficitMins ?? 0} mins</strong>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>Remaining Deduction Time:</span>
                  <strong>{editing.entry?.remainingDeficitMins ?? editing.entry?.totalDeficitMins ?? 0} mins</strong>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Bonus (INR)</label>
                  <input className="gfe-input" type="number" step="0.01" value={bonusAmount} onChange={(e) => setBonusAmount(e.target.value)} />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Overtime (INR)</label>
                  <input className="gfe-input" type="number" step="0.01" value={overtimeAmount} onChange={(e) => setOvertimeAmount(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Reason / Description *</label>
                <textarea className="gfe-input" rows={2} placeholder="Required: explain adjustment..." value={reason} onChange={(e) => setReason(e.target.value)} required />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void waiveDeductions()}
                className="text-xs font-semibold text-rose-600 hover:underline"
              >
                Clear All Deductions
              </button>
              <div className="flex gap-2">
                <button onClick={() => setEditing(null)} className="gfe-btn-secondary text-xs">Cancel</button>
                <button onClick={() => void saveEdit()} className="gfe-btn-primary text-xs">Save Changes</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
