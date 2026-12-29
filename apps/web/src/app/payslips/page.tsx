'use client';

import { useEffect, useState } from 'react';
import { Download, Edit3, X } from 'lucide-react';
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
    otherDeductions: string;
    deficitDeduction: string;
    grossEarnings: string;
    totalDeductions: string;
  };
}

export default function PayslipsPage() {
  const [items, setItems] = useState<Payslip[]>([]);
  const [editing, setEditing] = useState<Payslip | null>(null);
  const [bonusAmount, setBonusAmount] = useState('0');
  const [overtimeAmount, setOvertimeAmount] = useState('0');
  const [otherDeductions, setOtherDeductions] = useState('0');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const user = getStoredUser();
  const canEdit = hasPermission(user, 'payroll.manage');

  const load = () => {
    apiFetch<Payslip[]>('/payroll/payslips').then(setItems).catch((e) => setError((e as Error).message));
  };

  useEffect(load, []);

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
    setOtherDeductions(p.entry?.otherDeductions || '0');
    setReason('');
    setMsg('');
    setError('');
  };

  const saveEdit = async () => {
    if (!editing || !reason.trim()) {
      setError('A description/reason is required to edit a payslip.');
      return;
    }
    try {
      await apiFetch(`/payroll/entries/${editing.entryId}/adjust`, {
        method: 'PATCH',
        body: JSON.stringify({
          bonusAmount: Number(bonusAmount),
          overtimeAmount: Number(overtimeAmount),
          otherDeductions: Number(otherDeductions),
          reason: reason.trim(),
        }),
      });
      setMsg(`Updated ${editing.payslipNumber} and notified employee.`);
      setEditing(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <ErpShell title="Payslips" subtitle="View, download & adjust Guardian Financial Experts monthly payslips">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">{error}</div>}

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Payslip No</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3">Net Payable</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3 font-mono text-xs">{p.payslipNumber}</td>
                <td className="px-4 py-3 font-medium">{p.employee.fullName}</td>
                <td className="px-4 py-3">{p.periodYear}-{String(p.periodMonth).padStart(2, '0')}</td>
                <td className="px-4 py-3 font-bold text-emerald-700">₹{p.netPayable}</td>
                <td className="px-4 py-3">{p.paymentStatus}</td>
                <td className="px-4 py-3 space-x-3">
                  <button onClick={() => void downloadPdf(p.id, p.payslipNumber)} className="inline-flex items-center gap-1 text-xs font-semibold text-gfe-navy hover:underline">
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                  {canEdit && (
                    <button onClick={() => openEdit(p)} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline">
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">No payslips generated yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gfe-navy">Edit Payslip — {editing.payslipNumber}</h3>
              <button onClick={() => setEditing(null)} className="p-1 text-slate-500 hover:bg-slate-100 rounded">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Bonus (INR)</label>
                <input className="gfe-input" type="number" value={bonusAmount} onChange={(e) => setBonusAmount(e.target.value)} />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Overtime (INR)</label>
                <input className="gfe-input" type="number" value={overtimeAmount} onChange={(e) => setOvertimeAmount(e.target.value)} />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Other Deductions (INR)</label>
                <input className="gfe-input" type="number" value={otherDeductions} onChange={(e) => setOtherDeductions(e.target.value)} />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Reason / Description *</label>
                <textarea className="gfe-input" rows={3} placeholder="Explain why this payslip is being adjusted..." value={reason} onChange={(e) => setReason(e.target.value)} required />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="gfe-btn-secondary text-xs">Cancel</button>
              <button onClick={() => void saveEdit()} className="gfe-btn-primary text-xs">Save Adjustment</button>
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
