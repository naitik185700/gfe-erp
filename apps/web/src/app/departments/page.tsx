'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

interface EmployeeRef {
  id: string;
  fullName: string;
  employeeCode: string;
}

interface ShiftRef {
  id: string;
  name: string;
  officeStartTime?: string;
  officeEndTime?: string;
}

interface PolicyRef {
  id: string;
  name: string;
}

interface Department {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  headEmployeeId?: string | null;
  hrEmployeeId?: string | null;
  shiftScheduleId?: string | null;
  attendancePolicyId?: string | null;
  headEmployee?: EmployeeRef | null;
  hrEmployee?: EmployeeRef | null;
  shiftSchedule?: ShiftRef | null;
  attendancePolicy?: PolicyRef | null;
  teams?: Array<{ id: string; code: string; name: string; isActive: boolean }>;
  _count: { employees: number; teams: number };
}

export default function DepartmentsPage() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [shifts, setShifts] = useState<ShiftRef[]>([]);
  const [policies, setPolicies] = useState<PolicyRef[]>([]);
  const [search, setSearch] = useState('');

  const [form, setForm] = useState({
    code: '',
    name: '',
    description: '',
    headEmployeeId: '',
    hrEmployeeId: '',
    shiftScheduleId: '',
    attendancePolicyId: '',
  });
  const [editing, setEditing] = useState<Department | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const user = getStoredUser();
  const canCreate = hasPermission(user, 'departments.create');
  const canEdit = hasPermission(user, 'departments.edit');
  const canDelete = hasPermission(user, 'departments.delete');

  const load = useCallback(async () => {
    try {
      const [depts, emps, sh, pol] = await Promise.allSettled([
        apiFetch<Department[]>('/departments'),
        apiFetch<EmployeeRef[]>('/employees'),
        apiFetch<ShiftRef[]>('/shift-schedules'),
        apiFetch<PolicyRef[]>('/policies'),
      ]);
      if (depts.status === 'fulfilled') setDepartments(depts.value);
      if (emps.status === 'fulfilled') setEmployees(emps.value);
      if (sh.status === 'fulfilled') setShifts(sh.value);
      if (pol.status === 'fulfilled') setPolicies(pol.value);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      if (editing) {
        await apiFetch(`/departments/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name.trim(),
            description: form.description.trim() || null,
            headEmployeeId: form.headEmployeeId || null,
            hrEmployeeId: form.hrEmployeeId || null,
            shiftScheduleId: form.shiftScheduleId || null,
            attendancePolicyId: form.attendancePolicyId || null,
          }),
        });
        setMsg(`Updated department ${form.name}.`);
        setEditing(null);
      } else {
        await apiFetch('/departments', {
          method: 'POST',
          body: JSON.stringify({
            code: form.code.trim(),
            name: form.name.trim(),
            description: form.description.trim() || undefined,
            headEmployeeId: form.headEmployeeId || undefined,
            hrEmployeeId: form.hrEmployeeId || undefined,
            shiftScheduleId: form.shiftScheduleId || undefined,
            attendancePolicyId: form.attendancePolicyId || undefined,
          }),
        });
        setMsg('Department created.');
      }
      setForm({ code: '', name: '', description: '', headEmployeeId: '', hrEmployeeId: '', shiftScheduleId: '', attendancePolicyId: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeactivate = async (dept: Department) => {
    if (!window.confirm(`Deactivate department "${dept.name}"?`)) return;
    setMsg('');
    setError('');
    try {
      await apiFetch(`/departments/${dept.id}`, { method: 'DELETE' });
      setMsg(`Deactivated ${dept.name}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filtered = departments.filter((d) => {
    const q = search.trim().toLowerCase();
    return !q || d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q);
  });

  return (
    <ErpShell title="Departments" subtitle="Manage organizational departments, heads, HR reps, shifts & policies">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

      {(canCreate || (editing && canEdit)) && (
        <div className="gfe-card p-6 mb-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-gfe-navy">{editing ? `Edit Department — ${editing.code}` : 'Add Department'}</h2>
            {editing && (
              <button
                onClick={() => {
                  setEditing(null);
                  setForm({ code: '', name: '', description: '', headEmployeeId: '', hrEmployeeId: '', shiftScheduleId: '', attendancePolicyId: '' });
                }}
                className="text-xs text-slate-500 hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {!editing && (
              <input className="gfe-input" placeholder="Code (e.g. AUDIT)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
            )}
            <input className="gfe-input" placeholder="Department Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <input className="gfe-input" placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <select className="gfe-input" value={form.headEmployeeId} onChange={(e) => setForm({ ...form, headEmployeeId: e.target.value })}>
              <option value="">Department Head (optional)</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} - {e.fullName}</option>)}
            </select>
            <select className="gfe-input" value={form.hrEmployeeId} onChange={(e) => setForm({ ...form, hrEmployeeId: e.target.value })}>
              <option value="">HR Representative (optional)</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} - {e.fullName}</option>)}
            </select>
            <select className="gfe-input" value={form.shiftScheduleId} onChange={(e) => setForm({ ...form, shiftScheduleId: e.target.value })}>
              <option value="">Shift Schedule (optional)</option>
              {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select className="gfe-input" value={form.attendancePolicyId} onChange={(e) => setForm({ ...form, attendancePolicyId: e.target.value })}>
              <option value="">Attendance Policy (optional)</option>
              {policies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="submit" className="gfe-btn-primary">
              {editing ? 'Update Department' : 'Create Department'}
            </button>
          </form>
        </div>
      )}

      <div className="mb-4">
        <input
          className="gfe-input max-w-sm"
          placeholder="Filter departments by name or code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {filtered.map((d) => (
          <div key={d.id} className="gfe-card p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-gfe-gold">{d.code}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${d.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                  {d.isActive ? 'ACTIVE' : 'INACTIVE'}
                </span>
              </div>
              <h3 className="mt-1 text-base font-bold text-gfe-navy">{d.name}</h3>
              <p className="mt-1 text-xs text-slate-500">{d.description || 'No description'}</p>
              <div className="mt-3 space-y-1 text-xs text-slate-600">
                <div>Head: <strong>{d.headEmployee?.fullName || 'Unassigned'}</strong></div>
                <div>HR Rep: <strong>{d.hrEmployee?.fullName || 'Unassigned'}</strong></div>
                <div>Shift: <strong>{d.shiftSchedule?.name || 'Default'}</strong></div>
                <div>Policy: <strong>{d.attendancePolicy?.name || 'Default'}</strong></div>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">
                {d._count.employees} employees • {d._count.teams} teams
              </span>
              <div className="space-x-2">
                {canEdit && (
                  <button
                    onClick={() => {
                      setEditing(d);
                      setForm({
                        code: d.code,
                        name: d.name,
                        description: d.description || '',
                        headEmployeeId: d.headEmployeeId || '',
                        hrEmployeeId: d.hrEmployeeId || '',
                        shiftScheduleId: d.shiftScheduleId || '',
                        attendancePolicyId: d.attendancePolicyId || '',
                      });
                    }}
                    className="font-semibold text-blue-600 hover:underline"
                  >
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button onClick={() => void handleDeactivate(d)} className="font-semibold text-rose-600 hover:underline">
                    Deactivate
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </ErpShell>
  );
}
