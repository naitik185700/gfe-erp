'use client';

import { ErpShell } from '@/components/ErpShell';

export default function ReportsPage() {
  return (
    <ErpShell title="Reports & Exports" subtitle="Permission-gated attendance, payroll, and compliance analytics">
      <div className="gfe-card p-6 text-sm text-slate-600">
        Analytical exports are gated behind <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">reports.export</code>, <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">attendance.export</code>, and <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">payroll.export</code> permissions.
      </div>
    </ErpShell>
  );
}
