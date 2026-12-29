'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

interface DepartmentRef {
  id: string;
  code: string;
  name: string;
}

interface EmployeeRef {
  id: string;
  employeeCode: string;
  fullName: string;
  designation?: string | null;
  status?: string;
}

interface Team {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  departmentId: string;
  leaderEmployeeId?: string | null;
  isActive: boolean;
  department: DepartmentRef;
  leaderEmployee?: EmployeeRef | null;
  employees?: EmployeeRef[];
  _count: { employees: number };
}

export default function TeamsPage() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [departments, setDepartments] = useState<DepartmentRef[]>([]);
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [filterDeptId, setFilterDeptId] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [form, setForm] = useState({
    departmentId: '',
    code: '',
    name: '',
    description: '',
    leaderEmployeeId: '',
  });
  const [editing, setEditing] = useState<Team | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const user = getStoredUser();
  const canCreate = hasPermission(user, 'teams.create');
  const canEdit = hasPermission(user, 'teams.edit');
  const canDelete = hasPermission(user, 'teams.delete');

  const load = useCallback(async () => {
    try {
      const q = filterDeptId ? `?departmentId=${filterDeptId}` : '';
      const [tRes, dRes, eRes] = await Promise.allSettled([
        apiFetch<Team[]>(`/teams${q}`),
        apiFetch<DepartmentRef[]>('/departments'),
        apiFetch<EmployeeRef[]>('/employees'),
      ]);
      if (tRes.status === 'fulfilled') setTeams(tRes.value);
      if (dRes.status === 'fulfilled') setDepartments(dRes.value);
      if (eRes.status === 'fulfilled') setEmployees(eRes.value);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [filterDeptId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      if (editing) {
        await apiFetch(`/teams/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name.trim(),
            description: form.description.trim() || null,
            leaderEmployeeId: form.leaderEmployeeId || null,
          }),
        });
        setMsg(`Updated team ${form.name}.`);
        setEditing(null);
      } else {
        await apiFetch('/teams', {
          method: 'POST',
          body: JSON.stringify({
            departmentId: form.departmentId,
            code: form.code.trim(),
            name: form.name.trim(),
            description: form.description.trim() || undefined,
            leaderEmployeeId: form.leaderEmployeeId || undefined,
          }),
        });
        setMsg('Team created.');
      }
      setForm({ departmentId: '', code: '', name: '', description: '', leaderEmployeeId: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeactivate = async (team: Team) => {
    if (!window.confirm(`Deactivate team "${team.name}"?`)) return;
    setMsg('');
    setError('');
    try {
      await apiFetch(`/teams/${team.id}`, { method: 'DELETE' });
      setMsg(`Deactivated ${team.name}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ErpShell title="Teams" subtitle="Department sub-teams, leaders, members & scoped permissions">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

      {(canCreate || (editing && canEdit)) && (
        <div className="gfe-card p-6 mb-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-gfe-navy">{editing ? `Edit Team — ${editing.code}` : 'Create Team'}</h2>
            {editing && (
              <button
                onClick={() => {
                  setEditing(null);
                  setForm({ departmentId: '', code: '', name: '', description: '', leaderEmployeeId: '' });
                }}
                className="text-xs text-slate-500 hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {!editing && (
              <>
                <select className="gfe-input" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} required>
                  <option value="">-- Department --</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
                </select>
                <input className="gfe-input" placeholder="Code (e.g. DEV-FE)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
              </>
            )}
            <input className="gfe-input" placeholder="Team Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <select className="gfe-input" value={form.leaderEmployeeId} onChange={(e) => setForm({ ...form, leaderEmployeeId: e.target.value })}>
              <option value="">Team Leader (optional)</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeCode} - {e.fullName}</option>)}
            </select>
            <input className="gfe-input" placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <button type="submit" className="gfe-btn-primary">
              {editing ? 'Update Team' : 'Create Team'}
            </button>
          </form>
        </div>
      )}

      <div className="mb-4 flex items-center gap-3">
        <select className="gfe-input max-w-xs" value={filterDeptId} onChange={(e) => setFilterDeptId(e.target.value)}>
          <option value="">All Departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>

      <div className="gfe-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Team</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Team Leader</th>
              <th className="px-4 py-3">Members</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {teams.map((t) => (
              <>
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-gfe-navy">{t.code}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{t.name}</td>
                  <td className="px-4 py-3 text-slate-600">{t.department.name}</td>
                  <td className="px-4 py-3 text-slate-600">{t.leaderEmployee?.fullName || 'Unassigned'}</td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}
                      className="text-xs font-semibold text-gfe-navy hover:underline"
                    >
                      {t._count.employees} member(s)
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${t.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      {t.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {canEdit && (
                      <button
                        onClick={() => {
                          setEditing(t);
                          setForm({
                            departmentId: t.departmentId,
                            code: t.code,
                            name: t.name,
                            description: t.description || '',
                            leaderEmployeeId: t.leaderEmployeeId || '',
                          });
                        }}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        Edit
                      </button>
                    )}
                    {canDelete && (
                      <button onClick={() => void handleDeactivate(t)} className="text-xs font-semibold text-rose-600 hover:underline">
                        Deactivate
                      </button>
                    )}
                  </td>
                </tr>
                {expandedId === t.id && (
                  <tr key={`${t.id}-members`} className="bg-slate-50/70">
                    <td colSpan={7} className="px-6 py-3">
                      <div className="text-xs font-semibold text-slate-600 mb-1">Team Members:</div>
                      {(t.employees || []).length === 0 ? (
                        <p className="text-xs text-slate-400">No active members assigned.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {(t.employees || []).map((m) => (
                            <span key={m.id} className="rounded bg-white border border-slate-200 px-2.5 py-1 text-xs text-slate-700">
                              {m.employeeCode} — {m.fullName}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </>
            ))}
            {teams.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">No teams configured yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
