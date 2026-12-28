'use client';

import { useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface Team {
  id: string;
  code: string;
  name: string;
  department: { name: string };
  _count: { employees: number };
}

export default function TeamsPage() {
  const [teams, setTeams] = useState<Team[]>([]);
  useEffect(() => {
    apiFetch<Team[]>('/teams').then(setTeams).catch(() => {});
  }, []);

  return (
    <ErpShell title="Teams" subtitle="Department sub-teams, leaders, and scoped permissions">
      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Team</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Members</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {teams.map((t) => (
              <tr key={t.id}>
                <td className="px-4 py-3 font-mono text-xs">{t.code}</td>
                <td className="px-4 py-3 font-medium">{t.name}</td>
                <td className="px-4 py-3">{t.department.name}</td>
                <td className="px-4 py-3">{t._count.employees}</td>
              </tr>
            ))}
            {teams.length === 0 && (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">No teams configured yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
