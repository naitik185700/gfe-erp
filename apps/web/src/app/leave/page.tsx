'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

interface LeaveType {
  id: string;
  code: string;
  name: string;
  isPaid: boolean;
  annualEntitlement: string;
  isActive: boolean;
}

interface LeaveBalance {
  id: string;
  allocated: string;
  carriedOver: string;
  used: string;
  pending: string;
  leaveType: { code: string; name: string };
}

interface LeaveApp {
  id: string;
  startDate: string;
  endDate: string;
  totalDays: string;
  reason: string;
  status: string;
  leaveType: { name: string };
  employee: { id: string; fullName: string; employeeCode: string };
}

interface Holiday {
  id: string;
  name: string;
  date: string;
  isPaid: boolean;
  isOptional: boolean;
}

export default function LeavePage() {
  const [items, setItems] = useState<LeaveApp[]>([]);
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);

  const [applyForm, setApplyForm] = useState({
    leaveTypeId: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    isHalfDay: false,
    reason: '',
  });

  const [typeForm, setTypeForm] = useState({ code: '', name: '', annualEntitlement: '12', isPaid: true });
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '', isPaid: true });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const user = getStoredUser();
  const canApply = hasPermission(user, 'leave.apply');
  const canApprove = hasPermission(user, 'leave.approve');
  const canManage = hasPermission(user, 'leave.manage');

  const load = useCallback(async () => {
    const [appsRes, typesRes, balRes, holRes] = await Promise.allSettled([
      apiFetch<LeaveApp[]>('/leave'),
      apiFetch<LeaveType[]>('/leave/types'),
      user?.employeeId ? apiFetch<LeaveBalance[]>('/leave/balances') : Promise.resolve([]),
      apiFetch<Holiday[]>('/leave/holidays'),
    ]);
    if (appsRes.status === 'fulfilled') setItems(appsRes.value);
    if (typesRes.status === 'fulfilled') setTypes(typesRes.value);
    if (balRes.status === 'fulfilled') setBalances(balRes.value);
    if (holRes.status === 'fulfilled') setHolidays(holRes.value);
  }, [user?.employeeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleApply = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/leave/apply', {
        method: 'POST',
        body: JSON.stringify(applyForm),
      });
      setMsg('Leave application submitted.');
      setApplyForm({ ...applyForm, reason: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDecide = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    setMsg('');
    setError('');
    try {
      await apiFetch(`/leave/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setMsg(`Leave request ${decision.toLowerCase()}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateType = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/leave/types', {
        method: 'POST',
        body: JSON.stringify({
          code: typeForm.code,
          name: typeForm.name,
          annualEntitlement: Number(typeForm.annualEntitlement) || 12,
          isPaid: typeForm.isPaid,
        }),
      });
      setTypeForm({ code: '', name: '', annualEntitlement: '12', isPaid: true });
      setMsg('Leave type created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateHoliday = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/leave/holidays', {
        method: 'POST',
        body: JSON.stringify(holidayForm),
      });
      setHolidayForm({ name: '', date: '', isPaid: true });
      setMsg('Holiday added.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ErpShell title="Leave Management" subtitle="Balances, overlap prevention, holidays & approval workflows">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

      {/* Leave Balances */}
      {balances.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {balances.map((b) => {
            const avail = Number(b.allocated) + Number(b.carriedOver) - Number(b.used) - Number(b.pending);
            return (
              <div key={b.id} className="gfe-card p-4">
                <div className="text-xs font-semibold text-slate-500">{b.leaveType.name}</div>
                <div className="mt-1 text-2xl font-bold text-gfe-navy">{avail.toFixed(1)}</div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Allocated: {b.allocated} · Used: {b.used} · Pending: {b.pending}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Apply for Leave */}
      {canApply && (
        <div className="gfe-card p-6 mb-6">
          <h2 className="text-sm font-bold text-gfe-navy mb-3">Apply for Leave</h2>
          <form onSubmit={handleApply} className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <select className="gfe-input" value={applyForm.leaveTypeId} onChange={(e) => setApplyForm({ ...applyForm, leaveTypeId: e.target.value })} required>
              <option value="">-- Leave Type --</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.isPaid ? 'Paid' : 'Unpaid'})</option>
              ))}
            </select>
            <input className="gfe-input" type="date" value={applyForm.startDate} onChange={(e) => setApplyForm({ ...applyForm, startDate: e.target.value })} required />
            <input className="gfe-input" type="date" value={applyForm.endDate} onChange={(e) => setApplyForm({ ...applyForm, endDate: e.target.value })} required />
            <input className="gfe-input" placeholder="Reason" value={applyForm.reason} onChange={(e) => setApplyForm({ ...applyForm, reason: e.target.value })} required />
            <button type="submit" className="gfe-btn-primary">Submit Request</button>
            <label className="flex items-center gap-2 text-xs text-slate-600 md:col-span-5">
              <input type="checkbox" checked={applyForm.isHalfDay} onChange={(e) => setApplyForm({ ...applyForm, isHalfDay: e.target.checked })} />
              Half-day leave (when start & end date match)
            </label>
          </form>
        </div>
      )}

      {/* Leave Applications */}
      <div className="gfe-card overflow-x-auto mb-6">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">From</th>
              <th className="px-4 py-3">To</th>
              <th className="px-4 py-3">Days</th>
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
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
                <td className="px-4 py-3 text-xs text-slate-600">{l.reason}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${l.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700' : l.status === 'REJECTED' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                    {l.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right space-x-2">
                  {canApprove && l.status === 'PENDING' && (
                    <>
                      <button onClick={() => void handleDecide(l.id, 'APPROVED')} className="text-xs font-semibold text-emerald-700 hover:underline">Approve</button>
                      <button onClick={() => void handleDecide(l.id, 'REJECTED')} className="text-xs font-semibold text-rose-600 hover:underline">Reject</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No leave requests recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Admin: Leave Types & Holiday Calendar */}
      {canManage && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="gfe-card p-6">
            <h2 className="text-sm font-bold text-gfe-navy mb-3">Leave Types</h2>
            <form onSubmit={handleCreateType} className="grid grid-cols-2 gap-2 mb-4">
              <input className="gfe-input text-xs" placeholder="Code (e.g. CL)" value={typeForm.code} onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value })} required />
              <input className="gfe-input text-xs" placeholder="Name (e.g. Casual Leave)" value={typeForm.name} onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })} required />
              <input className="gfe-input text-xs" type="number" min="0" placeholder="Annual Days" value={typeForm.annualEntitlement} onChange={(e) => setTypeForm({ ...typeForm, annualEntitlement: e.target.value })} />
              <button type="submit" className="gfe-btn-primary text-xs">Add Leave Type</button>
            </form>
            <div className="space-y-1.5 text-xs">
              {types.map((t) => (
                <div key={t.id} className="flex justify-between rounded bg-slate-50 px-3 py-2">
                  <span><strong>{t.code}</strong> — {t.name}</span>
                  <span>{t.annualEntitlement}d / yr ({t.isPaid ? 'Paid' : 'Unpaid'})</span>
                </div>
              ))}
            </div>
          </div>

          <div className="gfe-card p-6">
            <h2 className="text-sm font-bold text-gfe-navy mb-3">Holiday Calendar</h2>
            <form onSubmit={handleCreateHoliday} className="grid grid-cols-3 gap-2 mb-4">
              <input className="gfe-input text-xs" placeholder="Holiday Name" value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} required />
              <input className="gfe-input text-xs" type="date" value={holidayForm.date} onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })} required />
              <button type="submit" className="gfe-btn-primary text-xs">Add Holiday</button>
            </form>
            <div className="space-y-1.5 text-xs">
              {holidays.map((h) => (
                <div key={h.id} className="flex justify-between rounded bg-slate-50 px-3 py-2">
                  <span><strong>{h.date.slice(0, 10)}</strong> — {h.name}</span>
                  <span className="text-slate-500">{h.isPaid ? 'Paid' : 'Unpaid'}</span>
                </div>
              ))}
              {holidays.length === 0 && <p className="text-slate-400">No holidays added yet.</p>}
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
