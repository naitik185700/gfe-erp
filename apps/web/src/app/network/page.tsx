'use client';

import { useEffect, useState } from 'react';
import { Save, Wifi } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface NetworkOffice {
  id: string;
  name: string;
  ispName?: string;
  routerType: string;
  allowedPublicIps: string[];
  office: { id: string; name: string; code: string };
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
  const [ipInputs, setIpInputs] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    apiFetch<NetworkOffice[]>('/network/offices')
      .then((rows) => {
        setNetworks(rows);
        const next: Record<string, string> = {};
        rows.forEach((n) => {
          next[n.id] = n.allowedPublicIps.join(', ');
        });
        setIpInputs(next);
      })
      .catch((e) => setError((e as Error).message));
    apiFetch<NetworkAgent[]>('/network/agents').then(setAgents).catch(() => {});
  };

  useEffect(load, []);

  const saveIps = async (networkId: string) => {
    setSavingId(networkId);
    setMsg('');
    setError('');
    const allowedPublicIps = (ipInputs[networkId] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiFetch(`/network/offices/${networkId}/ips`, {
        method: 'PATCH',
        body: JSON.stringify({ allowedPublicIps }),
      });
      setMsg(`Saved allowed office IPs (${allowedPublicIps.length ? allowedPublicIps.join(', ') : 'none'}).`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <ErpShell title="Network Attendance" subtitle="Airtel Fibre allowlist & outbound-HTTPS local monitoring agents">
      {msg && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          {msg}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="gfe-card p-6">
          <div className="flex items-center gap-2 mb-3">
            <Wifi className="h-4 w-4 text-gfe-navy" />
            <h2 className="text-sm font-bold text-gfe-navy">Authorized Office Networks</h2>
          </div>
          {networks.map((n) => (
            <div key={n.id} className="rounded-lg border border-slate-200 p-4 mb-3 space-y-3">
              <div>
                <div className="font-semibold text-slate-900">{n.name}</div>
                <div className="text-xs text-slate-500">
                  Office: {n.office.name} · ISP: {n.ispName || 'N/A'} · Mode: {n.routerType}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Allowed Public IPs (comma-separated)
                </label>
                <input
                  className="gfe-input font-mono text-xs"
                  placeholder="e.g. 122.161.48.10, 127.0.0.1"
                  value={ipInputs[n.id] ?? ''}
                  onChange={(e) => setIpInputs({ ...ipInputs, [n.id]: e.target.value })}
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Currently active: {n.allowedPublicIps.length ? n.allowedPublicIps.join(', ') : 'Not configured yet'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void saveIps(n.id)}
                  disabled={savingId === n.id}
                  className="gfe-btn-primary text-xs"
                >
                  <Save className="h-3.5 w-3.5" /> {savingId === n.id ? 'Saving...' : 'Save Allowed IPs'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const current = (ipInputs[n.id] || '')
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean);
                    const merged = Array.from(new Set([...current, '127.0.0.1', '::1']));
                    setIpInputs({ ...ipInputs, [n.id]: merged.join(', ') });
                  }}
                  className="gfe-btn-secondary text-xs"
                >
                  + Add Localhost (127.0.0.1, ::1)
                </button>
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
