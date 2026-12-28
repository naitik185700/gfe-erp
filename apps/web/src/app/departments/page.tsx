'use client';

import { FormEvent, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface Department {
  id: string;
  code: string;
  name: string;
  description?: string;
  _count: { employees: number; teams: number };
}

export default function DepartmentsPage() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => {
    apiFetch<Department[]>('/departments').then(setDepartments).catch((e) => setMsg((e as Error).message));
  };

  useEffect(load, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/departments', {
        method: 'POST',
        body: JSON.stringify({ code, name, description }),
      });
      setCode('');
      setName('');
      setDescription('');
      setMsg('Department created.');
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <ErpShell title="Departments" subtitle="Manage organizational departments, heads, and schedules">
      <div className="gfe-card p-6 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Add Department</h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input className="gfe-input" placeholder="Code (e.g. AUDIT)" value={code} onChange={(e) => setCode(e.target.value)} required />
          <input className="gfe-input" placeholder="Department Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <input className="gfe-input" placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <button type="submit" className="gfe-btn-primary">Create Department</button>
        </form>
        {msg && <p className="mt-2 text-xs text-slate-600">{msg}</p>}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {departments.map((d) => (
          <div key={d.id} className="gfe-card p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-gfe-gold">{d.code}</span>
              <span className="text-xs text-slate-500">{d._count.teams} teams</span>
            </div>
            <h3 className="mt-1 text-base font-bold text-gfe-navy">{d.name}</h3>
            <p className="mt-1 text-xs text-slate-500">{d.description || 'No description'}</p>
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs font-medium text-slate-700">
              {d._count.employees} employees
            </div>
          </div>
        ))}
      </div>
    </ErpShell>
  );
}
