'use client';

import { ErpShell } from '@/components/ErpShell';

export default function PerformancePage() {
  return (
    <ErpShell title="Performance Management" subtitle="Quarterly goals, appraisals, and department scorecards">
      <div className="gfe-card p-6 text-sm text-slate-600">
        Performance review cycles are backed by the PostgreSQL <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">PerformanceReview</code> model with department- and team-level RBAC scoping.
      </div>
    </ErpShell>
  );
}
