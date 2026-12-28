'use client';

import { useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface NetworkOffice {
  id: string;
  name: string;
  ispName?: string;
  routerType: string;
  allowedPublicIps: string[];
  office: { name: string; code: string };
}

interface NetworkAgent {
  id: string;
  name: string;
  agentKey: string;
  status: string;
  lastHeartbeatAt?: string;
}

export default function NetworkPage() {
  const [networks, setNetworks] = useState<NetworkOffice[]>([]);
  const [agents, setAgents] = useState<NetworkAgent[]>([]);

  useEffect(() => {
    apiFetch<NetworkOffice[]>('/network/offices').then(setNetworks).catch(() => {});
    apiFetch<NetworkAgent[]>('/network/agents').then(setAgents).catch(() => {});
  }, []);

  return (
    <ErpShell title="Network Attendance" subtitle="Airtel Fibre allowlist & outbound-HTTPS local monitoring agents">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="gfe-card p-6">
          <h2 className="text-sm font-bold text-gfe-navy mb-3">Authorized Office Networks</h2>
          {networks.map((n) => (
            <div key={n.id} className="rounded-lg border border-slate-200 p-4 mb-3">
              <div className="font-semibold text-slate-900">{n.name}</div>
              <div className="text-xs text-slate-500">
                Office: {n.office.name} · ISP: {n.ispName || 'N/A'} · Mode: {n.routerType}
              </div>
              <div className="mt-2 text-xs text-slate-700">
                Allowed Public IPs: {n.allowedPublicIps.length ? n.allowedPublicIps.join(', ') : 'Not configured yet'}
              </div>
            </div>
          ))}
        </div>

        <div className="gfe-card p-6">
          <h2 className="text-sm font-bold text-gfe-navy mb-3">Registered Network Agents</h2>
          {agents.length === 0 ? (
            <p className="text-xs text-slate-500">No network agents registered yet. Router admin credentials are never stored in the cloud.</p>
          ) : (
            agents.map((a) => (
              <div key={a.id} className="flex items-center justify-between border-b border-slate-100 py-2.5">
                <div>
                  <div className="text-sm font-medium">{a.name}</div>
                  <div className="text-xs font-mono text-slate-400">{a.agentKey}</div>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold">{a.status}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </ErpShell>
  );
}
