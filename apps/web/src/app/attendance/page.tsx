'use client';

import { useEffect, useState } from 'react';
import { Camera, LogIn, LogOut, Coffee } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface AttendanceSession {
  id: string;
  workDate: string;
  state: string;
  method: string;
  checkInAt?: string;
  checkOutAt?: string;
  productiveMins: number;
  deficitMins: number;
  overtimeMins: number;
  employee: { employeeCode: string; fullName: string; department?: { name: string } };
}

export default function AttendancePage() {
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [msg, setMsg] = useState('');

  const load = () => {
    apiFetch<AttendanceSession[]>('/attendance/sessions')
      .then(setSessions)
      .catch((e) => setMsg((e as Error).message));
  };

  useEffect(load, []);

  const handleCheckIn = async () => {
    setMsg('');
    try {
      await apiFetch('/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setMsg('Checked in successfully.');
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const handleCheckOut = async () => {
    setMsg('');
    try {
      await apiFetch('/attendance/check-out', { method: 'POST' });
      setMsg('Checked out successfully. Daily metrics calculated.');
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const handleBreak = async (action: 'start' | 'end', type = 'SHORT_BREAK_1') => {
    setMsg('');
    try {
      await apiFetch(`/breaks/${action}`, {
        method: 'POST',
        body: action === 'start' ? JSON.stringify({ type }) : undefined,
      });
      setMsg(action === 'start' ? 'Break started.' : 'Break ended.');
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <ErpShell title="Smart Attendance" subtitle="Wi-Fi verification, image check-in & strict daily deficit tracking">
      <div className="gfe-card p-6 mb-6 flex flex-wrap items-center gap-3">
        <button onClick={handleCheckIn} className="gfe-btn-primary">
          <Camera className="h-4 w-4" /> Check In
        </button>
        <button onClick={() => handleBreak('start', 'SHORT_BREAK_1')} className="gfe-btn-secondary">
          <Coffee className="h-4 w-4" /> Start Break
        </button>
        <button onClick={() => handleBreak('end')} className="gfe-btn-secondary">
          <LogIn className="h-4 w-4" /> End Break
        </button>
        <button onClick={handleCheckOut} className="gfe-btn-secondary border-rose-300 text-rose-700 hover:bg-rose-50">
          <LogOut className="h-4 w-4" /> Check Out
        </button>
        {msg && <span className="ml-auto text-xs font-medium text-slate-700">{msg}</span>}
      </div>

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Productive (m)</th>
              <th className="px-4 py-3">Deficit (m)</th>
              <th className="px-4 py-3">Overtime (m)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-medium text-slate-900">
                  {s.employee.fullName} <span className="text-xs text-slate-400">({s.employee.employeeCode})</span>
                </td>
                <td className="px-4 py-3 text-slate-600">{s.workDate.slice(0, 10)}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">{s.state}</span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">{s.method}</td>
                <td className="px-4 py-3 text-slate-700">{s.productiveMins}</td>
                <td className="px-4 py-3 text-rose-600 font-medium">{s.deficitMins}</td>
                <td className="px-4 py-3 text-emerald-600 font-medium">{s.overtimeMins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
