'use client';

import { useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface AuditRow {
  id: string;
  action: string;
  module: string;
  entityType: string;
  actorEmail?: string;
  reason?: string;
  createdAt: string;
}

export default function AuditPage() {
  const [items, setItems] = useState<AuditRow[]>([]);

  useEffect(() => {
    apiFetch<{ items: AuditRow[] }>('/audit').then((d) => setItems(d.items)).catch(() => {});
  }, []);

  return (
    <ErpShell title="Audit Logs" subtitle="Immutable compliance trail of all administrative & security actions">
      <div className="gfe-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Module</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Entity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3 text-xs text-slate-500">{new Date(a.createdAt).toLocaleString()}</td>
                <td className="px-4 py-3 text-xs">{a.actorEmail || 'SYSTEM'}</td>
                <td className="px-4 py-3 font-mono text-xs">{a.module}</td>
                <td className="px-4 py-3 font-semibold text-xs text-gfe-navy">{a.action}</td>
                <td className="px-4 py-3 text-xs text-slate-600">{a.entityType}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
