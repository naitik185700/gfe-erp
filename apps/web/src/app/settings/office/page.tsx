'use client';

import { ErpShell } from '@/components/ErpShell';

export default function OfficeSettingsPage() {
  return (
    <ErpShell title="Office Settings" subtitle="Guardian Financial Experts headquarters, timezone & network profile">
      <div className="gfe-card p-6 space-y-3 text-sm text-slate-700">
        <div><strong>Organization:</strong> Guardian Financial Experts (GFE)</div>
        <div><strong>Default Timezone:</strong> Asia/Kolkata (IST)</div>
        <div><strong>Currency:</strong> INR (₹)</div>
        <div><strong>Primary Network:</strong> Airtel Fibre (Agent-Managed)</div>
      </div>
    </ErpShell>
  );
}
