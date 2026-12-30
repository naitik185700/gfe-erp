'use client';

import { useEffect, useState } from 'react';
import { MapPin, Save } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface OfficeRow {
  id: string;
  name: string;
  code: string;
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

export default function NetworkPage() {
  const [rows, setRows] = useState<OfficeRow[]>([]);
  const [geoInputs, setGeoInputs] = useState<
    Record<string, { lat: string; lng: string; radius: string; enabled: boolean }>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    apiFetch<OfficeRow[]>('/network/offices')
      .then((data) => {
        setRows(data);
        const nextGeo: Record<string, { lat: string; lng: string; radius: string; enabled: boolean }> = {};
        data.forEach((n) => {
          nextGeo[n.office.id] = {
            lat: n.office.latitude !== null && n.office.latitude !== undefined ? String(n.office.latitude) : '',
            lng: n.office.longitude !== null && n.office.longitude !== undefined ? String(n.office.longitude) : '',
            radius: String(n.office.geofenceRadiusMeters ?? 25),
            enabled: true,
          };
        });
        setGeoInputs(nextGeo);
      })
      .catch((e) => setError((e as Error).message));
  };

  useEffect(load, []);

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
    setSavingId(officeId);
    setMsg('');
    setError('');
    try {
      await apiFetch(`/network/offices/${officeId}/geofence`, {
        method: 'PATCH',
        body: JSON.stringify({
          latitude,
          longitude,
          geofenceRadiusMeters: Number.isFinite(geofenceRadiusMeters) ? geofenceRadiusMeters : 25,
          requireGeofence: true,
        }),
      });
      setMsg(
        `Saved Office GPS Geofence (${latitude}, ${longitude} · ${geofenceRadiusMeters}m radius). IP checking is completely removed.`,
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
            ...(prev[officeId] || { radius: '25', enabled: true }),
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
    <ErpShell title="Office GPS Location" subtitle="Pure GPS geofence attendance — IP restriction completely removed">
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

      <div className="max-w-2xl space-y-4">
        <div className="gfe-card p-6">
          <div className="flex items-center gap-2 mb-2">
            <MapPin className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-gfe-navy">Mandatory Office GPS Geofence</h2>
          </div>
          <p className="text-xs text-slate-600 mb-4">
            Every employee must keep GPS Location <strong>ON</strong> inside your office radius during their shift (exempt accounts excluded). If Location is turned OFF or leaves the radius, an automatic break starts immediately — and if it exceeds <strong>8 minutes</strong>, salary deduction begins automatically.
          </p>

          {rows.map((n) => {
            const g = geoInputs[n.office.id] || { lat: '', lng: '', radius: '25', enabled: true };
            return (
              <div key={n.office.id} className="rounded-lg border border-slate-200 p-4 space-y-3">
                <div className="font-semibold text-slate-900">{n.office.name}</div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Latitude</label>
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
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Longitude</label>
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
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Allowed Radius (meters)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={5000}
                    className="gfe-input text-xs w-40"
                    value={g.radius}
                    onChange={(e) =>
                      setGeoInputs((prev) => ({
                        ...prev,
                        [n.office.id]: { ...g, radius: e.target.value },
                      }))
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => useCurrentLocation(n.office.id)}
                    className="gfe-btn-secondary text-xs"
                  >
                    <MapPin className="h-3.5 w-3.5" /> Use My Current Location
                  </button>
                  <button
                    onClick={() => void saveGeofence(n.office.id)}
                    disabled={savingId === n.office.id}
                    className="gfe-btn-primary text-xs"
                  >
                    <Save className="h-3.5 w-3.5" /> {savingId === n.office.id ? 'Saving...' : 'Save Office GPS'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ErpShell>
  );
}
