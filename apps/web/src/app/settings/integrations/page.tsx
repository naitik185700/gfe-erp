'use client';

import { ErpShell } from '@/components/ErpShell';

export default function IntegrationsPage() {
  return (
    <ErpShell title="Integrations" subtitle="Network Agent API, S3/MinIO Storage & Redis/BullMQ">
      <div className="gfe-card p-6 space-y-3 text-sm text-slate-700">
        <div><strong>Local Network Agent Endpoint:</strong> <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">POST /api/v1/network/agent-events</code> (HMAC-SHA256 + timestamp replay window)</div>
        <div><strong>Real-time Transport:</strong> Socket.IO Gateway (PostgreSQL remains source of truth)</div>
        <div><strong>Object Storage:</strong> Local disk in dev / S3-compatible MinIO in Docker production</div>
      </div>
    </ErpShell>
  );
}
