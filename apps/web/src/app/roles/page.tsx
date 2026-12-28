'use client';

import { FormEvent, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface Role {
  id: string;
  code: string;
  name: string;
  description?: string;
  hierarchy: number;
  isSystem: boolean;
  rolePermissions: Array<{ scopeType: string; permission: { code: string; module: string } }>;
  _count: { userRoles: number };
}

export default function RolesPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [message, setMessage] = useState('');

  const load = () => {
    apiFetch<Role[]>('/rbac/roles').then(setRoles).catch((e) => setMessage((e as Error).message));
  };

  useEffect(load, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setMessage('');
    try {
      await apiFetch('/rbac/roles', {
        method: 'POST',
        body: JSON.stringify({ code, name, description, hierarchy: 50 }),
      });
      setCode('');
      setName('');
      setDescription('');
      setMessage('Custom role created successfully.');
      load();
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  return (
    <ErpShell title="Roles & Permissions" subtitle="Dynamic RBAC & Hierarchical Permission Matrix">
      <div className="gfe-card p-6 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Create Custom Role</h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input className="gfe-input" placeholder="ROLE_CODE (e.g. REGIONAL_HEAD)" value={code} onChange={(e) => setCode(e.target.value)} required />
          <input className="gfe-input" placeholder="Display Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <input className="gfe-input" placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <button type="submit" className="gfe-btn-primary">Create Role</button>
        </form>
        {message && <p className="mt-3 text-xs text-slate-600">{message}</p>}
      </div>

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Permissions</th>
              <th className="px-4 py-3">Assigned Users</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {roles.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-semibold text-slate-900">{r.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.code}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.isSystem ? 'bg-slate-100 text-slate-700' : 'bg-gfe-gold/20 text-gfe-navy'}`}>
                    {r.isSystem ? 'System' : 'Custom'}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-600">{r.rolePermissions.length} permissions</td>
                <td className="px-4 py-3 text-slate-600">{r._count.userRoles}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
