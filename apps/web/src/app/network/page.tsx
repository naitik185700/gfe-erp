'use client';

import { useEffect, useState } from 'react';
import { MapPin, Save, Wifi } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface NetworkOffice {
  id: string;
  name: string;
  ispName?: string;
  routerType: string;
  allowedPublicIps: string[];
  office: {
    id: string;
    name: string;
    code: string;
    latitude?: number | null;
    longitude?: number | null;
    geofenceRadiusMeters?: number | null;
    requireGeofence?: boolean;
  };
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
  const [geoInputs, setGeoInputs] = useState<
    Record<string, { lat: string; lng: string; radius: string; enabled: boolean }>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    apiFetch<NetworkOffice[]>('/network/offices')
      .then((rows) => {
        setNetworks(rows);
        const nextIps: Record<string, string> = {};
        const nextGeo: Record<string, { lat: string; lng: string; radius: string; enabled: boolean }> = {};
        rows.forEach((n) => {
          nextIps[n.id] = n.allowedPublicIps.join(', ');
          nextGeo[n.office.id] = {
            lat: n.office.latitude !== null && n.office.latitude !== undefined ? String(n.office.latitude) : '',
            lng: n.office.longitude !== null && n.office.longitude !== undefined ? String(n.office.longitude) : '',
            radius: String(n.office.geofenceRadiusMeters ?? 10),
            enabled: Boolean(n.office.requireGeofence),
          };
        });
        setIpInputs(nextIps);
        setGeoInputs(nextGeo);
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

  const saveGeofence = async (officeId: string) => {
    const g = geoInputs[officeId];
    if (!g) return;
    const latitude = Number(g.lat);
    const longitude = Number(g.lng);
    const geofenceRadiusMeters = Number(g.radius);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      setError('Enter valid Latitude and Longitude (or click "Use My Current Location").');
      return;
    }
    setSavingId(`geo-${officeId}`);
    setMsg('');
    setError('');
    try {
      await apiFetch(`/network/offices/${officeId}/geofence`, {
        method: 'PATCH',
        body: JSON.stringify({
          latitude,
          longitude,
          geofenceRadiusMeters: Number.isFinite(geofenceRadiusMeters) ? geofenceRadiusMeters : 10,
          requireGeofence: g.enabled,
        }),
      });
      setMsg(
        `Saved Office GPS Geofence (${g.enabled ? 'ENABLED' : 'DISABLED'} · ${latitude}, ${longitude} · ${geofenceRadiusMeters}m radius).`,
      );
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingId(null);
    }
  };

  const useCurrentLocation = (officeId: string) => {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoInputs((prev) => ({
          ...prev,
          [officeId]: {
            ...(prev[officeId] || { radius: '50', enabled: true }),
            lat: pos.coords.latitude.toFixed(6),
            lng: pos.coords.longitude.toFixed(6),
          },
        }));
        setMsg(`Captured current GPS location (±${Math.round(pos.coords.accuracy)}m accuracy). Click Save Geofence to apply.`);
      },
      () => setError('Location permission denied. Allow Location in your browser or paste coordinates from Google Maps.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <ErpShell title="Network & GPS Attendance" subtitle="Office GPS geofencing (no static IP needed) & Airtel Fibre IP allowlist">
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="gfe-card p-6">
          <div className="flex items-center gap-2 mb-3">
            <MapPin className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-gfe-navy">Office GPS Geofencing (Recommended — ₹0/mo)</h2>
          </div>
          <p className="text-xs text-slate-500 mb-3">
            When enabled, employees verify their physical presence inside your office GPS radius — works even if Airtel Fibre changes your dynamic IP!
          </p>
          {networks.map((n) => {
            const g = geoInputs[n.office.id] || { lat: '', lng: '', radius: '50', enabled: false };
            return (
              <div key={`geo-${n.office.id}`} className="rounded-lg border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-900">{n.office.name}</div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={g.enabled}
                      onChange={(e) =>
                        setGeoInputs((prev) => ({
                          ...prev,
                          [n.office.id]: { ...g, enabled: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300"
                    />
                    {g.enabled ? 'Enabled' : 'Disabled'}
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Latitude</label>
                    <input
                      className="gfe-input font-mono text-xs"
                      placeholder="e.g. 28.613939"
                      value={g.lat}
                      onChange={(e) =>
                        setGeoInputs((prev) => ({
                          ...prev,
                          [n.office.id]: { ...g, lat: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Longitude</label>
                    <input
                      className="gfe-input font-mono text-xs"
                      placeholder="e.g. 77.209021"
                      value={g.lng}
                      onChange={(e) =>
                        setGeoInputs((prev) => ({
                          ...prev,
                          [n.office.id]: { ...g, lng: e.target.value },
                        }))
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Allowed Radius (meters)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={5000}
                    className="gfe-input text-xs w-36"
                    value={g.radius}
                    onChange={(e) =>
                      setGeoInputs((prev) => ({
                        ...prev,
                        [n.office.id]: { ...g, radius: e.target.value },
                      }))
                    }
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Tip: Indoor phone GPS typically drifts 10–25m; 30–50m avoids false rejections inside your office.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => useCurrentLocation(n.office.id)}
                    className="gfe-btn-secondary text-xs"
                  >
                    <MapPin className="h-3.5 w-3.5" /> Use My Current Location
                  </button>
                  <button
                    onClick={() => void saveGeofence(n.office.id)}
                    disabled={savingId === `geo-${n.office.id}`}
                    className="gfe-btn-primary text-xs"
                  >
                    <Save className="h-3.5 w-3.5" /> {savingId === `geo-${n.office.id}` ? 'Saving...' : 'Save Geofence'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="gfe-card p-6">
          <div className="flex items-center gap-2 mb-3">
            <Wifi className="h-4 w-4 text-gfe-navy" />
            <h2 className="text-sm font-bold text-gfe-navy">Authorized Office Networks (Optional IP Mode)</h2>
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
              </div>
            </div>
          ))}
        </div>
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
    </ErpShell>
  );
}
