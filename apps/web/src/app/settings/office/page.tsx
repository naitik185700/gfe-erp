'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

interface Office {
  id: string;
  code: string;
  name: string;
  city?: string | null;
  address?: string | null;
  timezone: string;
  isActive: boolean;
  _count: { employees: number; networkAgents: number };
}

interface ShiftSchedule {
  id: string;
  name: string;
  officeStartTime: string;
  officeEndTime: string;
  scheduledPresenceMins: number;
  requiredProductiveMins: number;
  breaksPaid: boolean;
  isDefault: boolean;
  _count: { employees: number; departments: number };
}

export default function OfficeSettingsPage() {
  const [offices, setOffices] = useState<Office[]>([]);
  const [shifts, setShifts] = useState<ShiftSchedule[]>([]);
  const [officeForm, setOfficeForm] = useState({ code: '', name: '', city: '', address: '', timezone: 'Asia/Kolkata' });
  const [shiftForm, setShiftForm] = useState({
    name: '',
    officeStartTime: '09:30',
    officeEndTime: '18:00',
    scheduledPresenceMins: '480',
    requiredProductiveMins: '435',
    breaksPaid: true,
  });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const canManage = hasPermission(getStoredUser(), 'settings.manage');

  const load = useCallback(async () => {
    const [oRes, sRes] = await Promise.allSettled([
      apiFetch<Office[]>('/offices'),
      apiFetch<ShiftSchedule[]>('/shift-schedules'),
    ]);
    if (oRes.status === 'fulfilled') setOffices(oRes.value);
    if (sRes.status === 'fulfilled') setShifts(sRes.value);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateOffice = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/offices', { method: 'POST', body: JSON.stringify(officeForm) });
      setOfficeForm({ code: '', name: '', city: '', address: '', timezone: 'Asia/Kolkata' });
      setMsg('Office location created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeactivateOffice = async (office: Office) => {
    if (!window.confirm(`Deactivate office "${office.name}"?`)) return;
    setMsg('');
    setError('');
    try {
      await apiFetch(`/offices/${office.id}`, { method: 'DELETE' });
      setMsg(`Deactivated ${office.name}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateShift = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/shift-schedules', {
        method: 'POST',
        body: JSON.stringify({
          ...shiftForm,
          scheduledPresenceMins: Number(shiftForm.scheduledPresenceMins),
          requiredProductiveMins: Number(shiftForm.requiredProductiveMins),
        }),
      });
      setShiftForm({ name: '', officeStartTime: '09:30', officeEndTime: '18:00', scheduledPresenceMins: '480', requiredProductiveMins: '435', breaksPaid: true });
      setMsg('Shift schedule created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ErpShell title="Office Settings" subtitle="Manage office locations, timezones, and shift schedules">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

      <div className="gfe-card p-6 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Office Locations</h2>
        {canManage && (
          <form onSubmit={handleCreateOffice} className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4">
            <input className="gfe-input" placeholder="Code (e.g. HQ)" value={officeForm.code} onChange={(e) => setOfficeForm({ ...officeForm, code: e.target.value })} required />
            <input className="gfe-input" placeholder="Office Name" value={officeForm.name} onChange={(e) => setOfficeForm({ ...officeForm, name: e.target.value })} required />
            <input className="gfe-input" placeholder="City" value={officeForm.city} onChange={(e) => setOfficeForm({ ...officeForm, city: e.target.value })} />
            <input className="gfe-input" placeholder="Timezone" value={officeForm.timezone} onChange={(e) => setOfficeForm({ ...officeForm, timezone: e.target.value })} />
            <button type="submit" className="gfe-btn-primary">Add Office</button>
          </form>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {offices.map((o) => (
            <div key={o.id} className="rounded-lg border border-slate-200 p-4 text-xs space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-mono font-bold text-gfe-gold">{o.code}</span>
                <span className={`rounded-full px-2 py-0.5 font-semibold ${o.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                  {o.isActive ? 'ACTIVE' : 'INACTIVE'}
                </span>
              </div>
              <div className="text-sm font-bold text-gfe-navy">{o.name}</div>
              <div className="text-slate-500">{o.city || '—'} · {o.timezone}</div>
              <div className="pt-2 flex justify-between items-center border-t border-slate-100">
                <span>{o._count.employees} employees · {o._count.networkAgents} agents</span>
                {canManage && o.isActive && (
                  <button onClick={() => void handleDeactivateOffice(o)} className="text-rose-600 font-semibold hover:underline">Deactivate</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="gfe-card p-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Shift Schedules</h2>
        {canManage && (
          <form onSubmit={handleCreateShift} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-4">
            <input className="gfe-input" placeholder="Shift Name" value={shiftForm.name} onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })} required />
            <input className="gfe-input" type="time" value={shiftForm.officeStartTime} onChange={(e) => setShiftForm({ ...shiftForm, officeStartTime: e.target.value })} required />
            <input className="gfe-input" type="time" value={shiftForm.officeEndTime} onChange={(e) => setShiftForm({ ...shiftForm, officeEndTime: e.target.value })} required />
            <input className="gfe-input" type="number" placeholder="Presence (m)" value={shiftForm.scheduledPresenceMins} onChange={(e) => setShiftForm({ ...shiftForm, scheduledPresenceMins: e.target.value })} />
            <input className="gfe-input" type="number" placeholder="Productive (m)" value={shiftForm.requiredProductiveMins} onChange={(e) => setShiftForm({ ...shiftForm, requiredProductiveMins: e.target.value })} />
            <button type="submit" className="gfe-btn-primary">Add Shift</button>
          </form>
        )}
        <div className="space-y-2 text-xs">
          {shifts.map((s) => (
            <div key={s.id} className="flex flex-wrap justify-between items-center rounded-lg border border-slate-200 px-4 py-3">
              <div>
                <span className="font-bold text-gfe-navy">{s.name}</span>{' '}
                {s.isDefault && <span className="rounded-full bg-gfe-gold/20 px-2 py-0.5 text-[10px] font-bold text-gfe-navy">DEFAULT</span>}
                <div className="text-slate-500 mt-0.5">
                  {s.officeStartTime} – {s.officeEndTime} · Presence: {s.scheduledPresenceMins}m · Productive: {s.requiredProductiveMins}m · Breaks {s.breaksPaid ? 'Paid' : 'Unpaid'}
                </div>
              </div>
              <div className="text-slate-500">{s._count.employees} employees · {s._count.departments} depts</div>
            </div>
          ))}
        </div>
      </div>
    </ErpShell>
  );
}
