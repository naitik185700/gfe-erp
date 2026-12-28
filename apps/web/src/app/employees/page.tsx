'use client';

import { FormEvent, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface Employee {
  id: string;
  employeeCode: string;
  fullName: string;
  officialEmail: string;
  designation?: string;
  status: string;
  department?: { name: string };
  team?: { name: string };
}

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [fullName, setFullName] = useState('');
  const [officialEmail, setOfficialEmail] = useState('');
  const [designation, setDesignation] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => {
    apiFetch<Employee[]>('/employees').then(setEmployees).catch((e) => setMsg((e as Error).message));
  };

  useEffect(load, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/employees', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          officialEmail,
          designation,
          joiningDate: new Date().toISOString().slice(0, 10),
        }),
      });
      setFullName('');
      setOfficialEmail('');
      setDesignation('');
      setMsg('Employee onboarded successfully.');
      load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <ErpShell title="Employees" subtitle="Directory, onboarding, transfers & scoped access">
      <div className="gfe-card p-6 mb-6">
        <h2 className="text-sm font-bold text-gfe-navy mb-3">Onboard Employee</h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input className="gfe-input" placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          <input className="gfe-input" type="email" placeholder="Official Email" value={officialEmail} onChange={(e) => setOfficialEmail(e.target.value)} required />
          <input className="gfe-input" placeholder="Designation" value={designation} onChange={(e) => setDesignation(e.target.value)} />
          <button type="submit" className="gfe-btn-primary">Add Employee</button>
        </form>
        {msg && <p className="mt-2 text-xs text-slate-600">{msg}</p>}
      </div>

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Designation</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {employees.map((emp) => (
              <tr key={emp.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono text-xs font-semibold text-gfe-navy">{emp.employeeCode}</td>
                <td className="px-4 py-3 font-medium text-slate-900">{emp.fullName}</td>
                <td className="px-4 py-3 text-slate-600">{emp.officialEmail}</td>
                <td className="px-4 py-3 text-slate-600">{emp.department?.name || 'Unassigned'}</td>
                <td className="px-4 py-3 text-slate-600">{emp.designation || '—'}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    {emp.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
