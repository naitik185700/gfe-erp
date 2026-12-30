'use client';

import { FormEvent, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface PayrollRun {
  id: string;
  status: string;
  totalGross: string;
  totalDeficitMins?: number;
  totalNet: string;
  employeeCount: number;
  period: { year: number; month: number; status: string };
}

export default function PayrollPage() {
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [msg, setMsg] = useState('');

  const load = () => {
    apiFetch<PayrollRun[]>('/payroll/runs').then(setRuns).catch((e) => setMsg((e as Error).message));
  };

  useEffect(load, []);

  const runMonthly = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/payroll/runs', { method: 'POST', body: JSON.stringify({ year, month }) });
      setMsg(`Payroll preview generated for ${year}-${String(month).padStart(2, '0')}.`);
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const lockRun = async (id: string) => {
    try {
      await apiFetch(`/payroll/runs/${id}/approve-lock`, { method: 'POST' });
      setMsg('Payroll locked and payslips generated.');
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <ErpShell title="Payroll Management" subtitle="Decimal-safe Indian salary engine, preview, approval & locking">
      <div className="gfe-card p-6 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Generate Monthly Payroll Preview</h2>
        <form onSubmit={runMonthly} className="flex flex-wrap items-center gap-3">
          <input className="gfe-input w-28" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} />
          <input className="gfe-input w-24" type="number" min={1} max={12} value={month} onChange={(e) => setMonth(Number(e.target.value))} />
          <button type="submit" className="gfe-btn-primary">Run Payroll Preview</button>
          {msg && <span className="text-xs text-slate-600">{msg}</span>}
        </form>
      </div>

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3">Employees</th>
              <th className="px-4 py-3">Gross</th>
              <th className="px-4 py-3">Deduction Time</th>
              <th className="px-4 py-3">Net Payable</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-semibold">{r.period.year}-{String(r.period.month).padStart(2, '0')}</td>
                <td className="px-4 py-3">{r.employeeCount}</td>
                <td className="px-4 py-3">₹{r.totalGross}</td>
                <td className="px-4 py-3 text-rose-600 font-semibold">{r.totalDeficitMins ?? 0} mins</td>
                <td className="px-4 py-3 font-bold text-emerald-700">₹{r.totalNet}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold">{r.status}</span>
                </td>
                <td className="px-4 py-3">
                  {r.status !== 'LOCKED' && (
                    <button onClick={() => lockRun(r.id)} className="text-xs font-semibold text-gfe-navy hover:underline">
                      Approve & Lock
                    </button>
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
