'use client';

import { ErpShell } from '@/components/ErpShell';

export default function SystemSettingsPage() {
  return (
    <ErpShell title="System Settings" subtitle="Security posture, encryption, session rotation & retention">
      <div className="gfe-card p-6 space-y-3 text-sm text-slate-700">
        <div><strong>Authentication:</strong> JWT Access (15m) + Rotating Refresh Tokens (hashed in PostgreSQL)</div>
        <div><strong>Field Encryption:</strong> AES-256-GCM for sensitive bank & tax details</div>
        <div><strong>Audit Logging:</strong> Append-only immutable trail for privileged actions</div>
        <div><strong>API Documentation:</strong> Available at <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">/api/docs</code> (Swagger UI)</div>
      </div>
    </ErpShell>
  );
}
