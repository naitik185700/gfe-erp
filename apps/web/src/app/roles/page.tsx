'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

const SCOPES = ['GLOBAL', 'OFFICE', 'DEPARTMENT', 'TEAM', 'SELF'] as const;
type ScopeType = (typeof SCOPES)[number];

interface Permission {
  id: string;
  code: string;
  module: string;
  action: string;
  description?: string | null;
}

interface Role {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  hierarchy: number;
  isSystem: boolean;
  rolePermissions: Array<{ scopeType: ScopeType; permission: { code: string; module: string } }>;
  _count: { userRoles: number };
}

interface RbacUser {
  id: string;
  email: string;
  isActive: boolean;
  employee?: { id: string; employeeCode: string; fullName: string } | null;
  userRoles: Array<{ id: string; scopeType: string; role: { code: string; name: string } }>;
  permissionOverrides: Array<{ id: string; effect: string; scopeType: string; permission: { code: string } }>;
}

interface DeptRef {
  id: string;
  name: string;
}

interface TeamRef {
  id: string;
  name: string;
  departmentId: string;
}

export default function RolesPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [users, setUsers] = useState<RbacUser[]>([]);
  const [departments, setDepartments] = useState<DeptRef[]>([]);
  const [teams, setTeams] = useState<TeamRef[]>([]);

  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [draftPerms, setDraftPerms] = useState<Record<string, ScopeType>>({});
  const [savingMatrix, setSavingMatrix] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [hierarchy, setHierarchy] = useState('50');

  const [assignForm, setAssignForm] = useState({
    userId: '',
    roleId: '',
    scopeType: 'DEPARTMENT' as ScopeType,
    departmentId: '',
    teamId: '',
  });

  const [overrideForm, setOverrideForm] = useState({
    userId: '',
    permissionCode: '',
    effect: 'ALLOW' as 'ALLOW' | 'DENY',
    scopeType: 'DEPARTMENT' as ScopeType,
    departmentId: '',
    teamId: '',
    reason: '',
  });

  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const currentUser = getStoredUser();
  const canCreate = hasPermission(currentUser, 'roles.create');
  const canEdit = hasPermission(currentUser, 'roles.edit');
  const canDelete = hasPermission(currentUser, 'roles.delete');
  const canAssign = hasPermission(currentUser, 'roles.assign');

  const load = useCallback(async () => {
    const [rRes, pRes, uRes, dRes, tRes] = await Promise.allSettled([
      apiFetch<Role[]>('/rbac/roles'),
      apiFetch<Permission[]>('/rbac/permissions'),
      apiFetch<RbacUser[]>('/rbac/users'),
      apiFetch<DeptRef[]>('/departments'),
      apiFetch<TeamRef[]>('/teams'),
    ]);
    if (rRes.status === 'fulfilled') setRoles(rRes.value);
    if (pRes.status === 'fulfilled') setPermissions(pRes.value);
    if (uRes.status === 'fulfilled') setUsers(uRes.value);
    if (dRes.status === 'fulfilled') setDepartments(dRes.value);
    if (tRes.status === 'fulfilled') setTeams(tRes.value);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) || null;

  useEffect(() => {
    if (!selectedRole) {
      setDraftPerms({});
      return;
    }
    const next: Record<string, ScopeType> = {};
    for (const rp of selectedRole.rolePermissions) {
      next[rp.permission.code] = rp.scopeType;
    }
    setDraftPerms(next);
  }, [selectedRole]);

  const permsByModule = useMemo(() => {
    const map: Record<string, Permission[]> = {};
    for (const p of permissions) {
      if (!map[p.module]) map[p.module] = [];
      map[p.module].push(p);
    }
    return map;
  }, [permissions]);

  const togglePermission = (permCode: string) => {
    setDraftPerms((prev) => {
      const next = { ...prev };
      if (next[permCode]) {
        delete next[permCode];
      } else {
        next[permCode] = 'DEPARTMENT';
      }
      return next;
    });
  };

  const setPermissionScope = (permCode: string, scopeType: ScopeType) => {
    setDraftPerms((prev) => ({ ...prev, [permCode]: scopeType }));
  };

  const handleSaveMatrix = async () => {
    if (!selectedRole) return;
    setSavingMatrix(true);
    setMsg('');
    setError('');
    try {
      const payload = Object.entries(draftPerms).map(([permissionCode, scopeType]) => ({
        permissionCode,
        scopeType,
      }));
      await apiFetch(`/rbac/roles/${selectedRole.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: payload }),
      });
      setMsg(`Saved ${payload.length} permissions for ${selectedRole.name}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingMatrix(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/rbac/roles', {
        method: 'POST',
        body: JSON.stringify({ code, name, description, hierarchy: Number(hierarchy) || 50 }),
      });
      setCode('');
      setName('');
      setDescription('');
      setHierarchy('50');
      setMsg('Custom role created successfully.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteRole = async (role: Role) => {
    if (!window.confirm(`Delete custom role "${role.name}"?`)) return;
    setMsg('');
    setError('');
    try {
      await apiFetch(`/rbac/roles/${role.id}`, { method: 'DELETE' });
      if (selectedRoleId === role.id) setSelectedRoleId('');
      setMsg(`Deleted role ${role.name}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAssignRole = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/rbac/assign-role', {
        method: 'POST',
        body: JSON.stringify({
          userId: assignForm.userId,
          roleId: assignForm.roleId,
          scopeType: assignForm.scopeType,
          departmentId: assignForm.departmentId || undefined,
          teamId: assignForm.teamId || undefined,
        }),
      });
      setMsg('Role assigned to user.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateOverride = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/rbac/overrides', {
        method: 'POST',
        body: JSON.stringify({
          userId: overrideForm.userId,
          permissionCode: overrideForm.permissionCode,
          effect: overrideForm.effect,
          scopeType: overrideForm.scopeType,
          departmentId: overrideForm.departmentId || undefined,
          teamId: overrideForm.teamId || undefined,
          reason: overrideForm.reason || undefined,
        }),
      });
      setMsg(`Created ${overrideForm.effect} override for ${overrideForm.permissionCode}.`);
      setOverrideForm({ ...overrideForm, reason: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ErpShell title="Roles & Permissions" subtitle="Dynamic RBAC, Scoped Permission Matrix & User Overrides">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

      {canCreate && (
        <div className="gfe-card p-6 mb-6">
          <h2 className="text-sm font-bold text-gfe-navy mb-3">Create Custom Role</h2>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <input className="gfe-input" placeholder="ROLE_CODE (e.g. REGIONAL_HEAD)" value={code} onChange={(e) => setCode(e.target.value)} required />
            <input className="gfe-input" placeholder="Display Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <input className="gfe-input" placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
            <input className="gfe-input" type="number" min="2" max="100" placeholder="Hierarchy" value={hierarchy} onChange={(e) => setHierarchy(e.target.value)} />
            <button type="submit" className="gfe-btn-primary">Create Role</button>
          </form>
        </div>
      )}

      {/* Roles Table */}
      <div className="gfe-card overflow-x-auto mb-6">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Hierarchy</th>
              <th className="px-4 py-3">Permissions</th>
              <th className="px-4 py-3">Users</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {roles.map((r) => (
              <tr key={r.id} className={`hover:bg-slate-50 ${selectedRoleId === r.id ? 'bg-amber-50/40' : ''}`}>
                <td className="px-4 py-3 font-semibold text-slate-900">{r.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.code}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.isSystem ? 'bg-slate-100 text-slate-700' : 'bg-gfe-gold/20 text-gfe-navy'}`}>
                    {r.isSystem ? 'System' : 'Custom'}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">{r.hierarchy}</td>
                <td className="px-4 py-3 text-slate-600">{r.rolePermissions.length}</td>
                <td className="px-4 py-3 text-slate-600">{r._count.userRoles}</td>
                <td className="px-4 py-3 text-right space-x-2">
                  <button
                    onClick={() => setSelectedRoleId(r.id)}
                    className="text-xs font-semibold text-gfe-navy hover:underline"
                  >
                    Manage Matrix
                  </button>
                  {canDelete && !r.isSystem && r._count.userRoles === 0 && (
                    <button onClick={() => void handleDeleteRole(r)} className="text-xs font-semibold text-rose-600 hover:underline">
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Interactive Permission Matrix */}
      {selectedRole && (
        <div className="gfe-card p-6 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-bold text-gfe-navy">
                Permission Matrix — {selectedRole.name} ({selectedRole.code})
              </h2>
              <p className="text-xs text-slate-500">
                {selectedRole.code === 'SUPER_ADMIN'
                  ? 'SUPER_ADMIN has unrestricted system access and cannot be restricted.'
                  : `${Object.keys(draftPerms).length} of ${permissions.length} permissions enabled.`}
              </p>
            </div>
            {canEdit && selectedRole.code !== 'SUPER_ADMIN' && (
              <button onClick={() => void handleSaveMatrix()} disabled={savingMatrix} className="gfe-btn-primary text-xs">
                {savingMatrix ? 'Saving...' : 'Save Permission Matrix'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(permsByModule).map(([mod, perms]) => (
              <div key={mod} className="rounded-lg border border-slate-200 p-3">
                <h3 className="text-xs font-bold uppercase text-gfe-navy mb-2">{mod}</h3>
                <div className="space-y-2">
                  {perms.map((p) => {
                    const enabled = selectedRole.code === 'SUPER_ADMIN' || Boolean(draftPerms[p.code]);
                    return (
                      <div key={p.code} className="flex items-center justify-between gap-2 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enabled}
                            disabled={selectedRole.code === 'SUPER_ADMIN' || !canEdit}
                            onChange={() => togglePermission(p.code)}
                          />
                          <span className="font-mono text-[11px]">{p.action}</span>
                        </label>
                        {enabled && selectedRole.code !== 'SUPER_ADMIN' && (
                          <select
                            className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px]"
                            value={draftPerms[p.code] || 'DEPARTMENT'}
                            disabled={!canEdit}
                            onChange={(e) => setPermissionScope(p.code, e.target.value as ScopeType)}
                          >
                            {SCOPES.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assign Role & Overrides */}
      {canAssign && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleAssignRole} className="gfe-card p-6 space-y-3">
            <h2 className="text-sm font-bold text-gfe-navy">Assign Role to User</h2>
            <select className="gfe-input w-full" value={assignForm.userId} onChange={(e) => setAssignForm({ ...assignForm, userId: e.target.value })} required>
              <option value="">-- Select User --</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.employee?.fullName || u.email} ({u.email})</option>
              ))}
            </select>
            <select className="gfe-input w-full" value={assignForm.roleId} onChange={(e) => setAssignForm({ ...assignForm, roleId: e.target.value })} required>
              <option value="">-- Select Role --</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.code})</option>)}
            </select>
            <select className="gfe-input w-full" value={assignForm.scopeType} onChange={(e) => setAssignForm({ ...assignForm, scopeType: e.target.value as ScopeType })}>
              {SCOPES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select className="gfe-input" value={assignForm.departmentId} onChange={(e) => setAssignForm({ ...assignForm, departmentId: e.target.value, teamId: '' })}>
                <option value="">Dept (optional)</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <select className="gfe-input" value={assignForm.teamId} onChange={(e) => setAssignForm({ ...assignForm, teamId: e.target.value })}>
                <option value="">Team (optional)</option>
                {teams.filter((t) => !assignForm.departmentId || t.departmentId === assignForm.departmentId).map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="gfe-btn-primary text-xs">Assign Role</button>
          </form>

          <form onSubmit={handleCreateOverride} className="gfe-card p-6 space-y-3">
            <h2 className="text-sm font-bold text-gfe-navy">User Permission Override (ALLOW / DENY)</h2>
            <select className="gfe-input w-full" value={overrideForm.userId} onChange={(e) => setOverrideForm({ ...overrideForm, userId: e.target.value })} required>
              <option value="">-- Select User --</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.employee?.fullName || u.email} ({u.email})</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select className="gfe-input" value={overrideForm.permissionCode} onChange={(e) => setOverrideForm({ ...overrideForm, permissionCode: e.target.value })} required>
                <option value="">-- Permission --</option>
                {permissions.map((p) => <option key={p.code} value={p.code}>{p.code}</option>)}
              </select>
              <select className="gfe-input" value={overrideForm.effect} onChange={(e) => setOverrideForm({ ...overrideForm, effect: e.target.value as 'ALLOW' | 'DENY' })}>
                <option value="ALLOW">ALLOW</option>
                <option value="DENY">DENY (takes precedence)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select className="gfe-input" value={overrideForm.scopeType} onChange={(e) => setOverrideForm({ ...overrideForm, scopeType: e.target.value as ScopeType })}>
                {SCOPES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className="gfe-input" value={overrideForm.departmentId} onChange={(e) => setOverrideForm({ ...overrideForm, departmentId: e.target.value })}>
                <option value="">Dept (optional)</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <input className="gfe-input w-full" placeholder="Reason for exception..." value={overrideForm.reason} onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })} required />
            <button type="submit" className="gfe-btn-primary text-xs">Save Override</button>
          </form>
        </div>
      )}
    </ErpShell>
  );
}
