'use client';

import { FormEvent, useEffect, useState } from 'react';
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  Phone,
  Shield,
  User,
} from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface OfficeInfo {
  name: string;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geofenceRadiusMeters?: number | null;
}

interface ProfileData {
  id: string;
  email: string;
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
  workingDays: string;
  roles: Array<{ code: string; name: string }>;
  office?: OfficeInfo | null;
  employee?: {
    id: string;
    employeeCode: string;
    fullName: string;
    designation?: string | null;
    mobileNumber?: string | null;
    joiningDate: string;
    employmentType: string;
    status: string;
    department?: { name: string; code: string } | null;
    team?: { name: string } | null;
    office?: OfficeInfo | null;
    shiftSchedule?: { name: string; officeStartTime: string; officeEndTime: string } | null;
  } | null;
}

function calcDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [mobile, setMobile] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // GPS diagnostic state
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsInfo, setGpsInfo] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    distance?: number;
    radius?: number;
    inside?: boolean;
  } | null>(null);
  const [gpsError, setGpsError] = useState('');

  const load = () => {
    apiFetch<ProfileData>('/auth/profile')
      .then((res) => {
        setProfile(res);
        setMobile(res.employee?.mobileNumber || '');
      })
      .catch((e) => setError((e as Error).message));
  };

  useEffect(load, []);

  const saveMobile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setError('');
    try {
      const updated = await apiFetch<ProfileData>('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ mobileNumber: mobile }),
      });
      setProfile(updated);
      setMsg('Mobile number updated successfully.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const checkMyGps = () => {
    setGpsLoading(true);
    setGpsError('');
    setGpsInfo(null);
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setGpsError('Geolocation is not supported by this browser.');
      setGpsLoading(false);
      return;
    }

    const handlePos = (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const accuracy = Math.round(pos.coords.accuracy || 0);
      const office = profile?.employee?.office ?? profile?.office;
      let distance: number | undefined;
      let radius: number | undefined;
      let inside: boolean | undefined;

      if (
        office?.latitude !== null &&
        office?.latitude !== undefined &&
        office?.longitude !== null &&
        office?.longitude !== undefined
      ) {
        distance = calcDistanceMeters(lat, lng, office.latitude, office.longitude);
        radius = office.geofenceRadiusMeters || 25;
        const allowedWithAccuracy = radius + Math.min(accuracy, 100);
        inside = distance <= allowedWithAccuracy;
      }

      setGpsInfo({ lat, lng, accuracy, distance, radius, inside });
      setGpsLoading(false);
    };

    navigator.geolocation.getCurrentPosition(
      handlePos,
      () => {
        navigator.geolocation.getCurrentPosition(
          handlePos,
          (err) => {
            setGpsError(err.message || 'Unable to read GPS location.');
            setGpsLoading(false);
          },
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  };

  const emp = profile?.employee;
  const office = emp?.office ?? profile?.office;

  return (
    <ErpShell title="My Profile" subtitle="Personal details, shift schedule & live GPS check">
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

      {!profile ? (
        <div className="gfe-card p-8 text-center text-sm text-slate-500">Loading your profile...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Header / Identity Card */}
          <div className="gfe-card p-6 lg:col-span-1 flex flex-col items-center text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gfe-navy text-white text-2xl font-bold mb-4">
              {(emp?.fullName || profile.email).slice(0, 1).toUpperCase()}
            </div>
            <h2 className="text-lg font-bold text-gfe-navy">{emp?.fullName || 'Administrator'}</h2>
            {emp?.employeeCode && (
              <span className="mt-1 rounded-full bg-slate-100 px-3 py-0.5 font-mono text-xs text-slate-600">
                {emp.employeeCode}
              </span>
            )}
            <p className="mt-2 text-xs text-slate-500">{emp?.designation || 'Team Member'}</p>

            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {profile.roles.map((r) => (
                <span
                  key={r.code}
                  className="inline-flex items-center gap-1 rounded-full bg-gfe-gold/20 px-2.5 py-0.5 text-[11px] font-semibold text-gfe-navy"
                >
                  <Shield className="h-3 w-3" /> {r.name}
                </span>
              ))}
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" /> {emp?.status || 'ACTIVE'}
              </span>
            </div>

            <div className="mt-6 w-full space-y-2 border-t border-slate-100 pt-4 text-left text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{profile.email}</span>
              </div>
              <div className="flex items-center gap-2">
                <CalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span>Working Days: <strong className="text-slate-800">{profile.workingDays}</strong></span>
              </div>
              {emp?.joiningDate && (
                <div className="flex items-center gap-2">
                  <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span>Joined: <strong className="text-slate-800">{emp.joiningDate.slice(0, 10)}</strong></span>
                </div>
              )}
            </div>
          </div>

          {/* Right Side Details */}
          <div className="lg:col-span-2 space-y-6">
            {/* Work Details */}
            <div className="gfe-card p-6">
              <h3 className="text-sm font-bold text-gfe-navy mb-4 flex items-center gap-2">
                <Building2 className="h-4 w-4" /> Work &amp; Schedule Details
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-[11px] uppercase text-slate-500">Department</div>
                  <div className="font-semibold text-slate-900">{emp?.department?.name || 'Unassigned'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-[11px] uppercase text-slate-500">Team</div>
                  <div className="font-semibold text-slate-900">{emp?.team?.name || 'Unassigned'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-[11px] uppercase text-slate-500">Office Location</div>
                  <div className="font-semibold text-slate-900">
                    {office?.name || '—'} {office?.city ? `(${office.city})` : ''}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-[11px] uppercase text-slate-500 flex items-center gap-1">
                    <Clock className="h-3 w-3" /> Shift Schedule
                  </div>
                  <div className="font-semibold text-slate-900">
                    {emp?.shiftSchedule
                      ? `${emp.shiftSchedule.officeStartTime} – ${emp.shiftSchedule.officeEndTime} IST`
                      : '10:30 AM – 6:00 PM IST'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-[11px] uppercase text-slate-500">Employment Type</div>
                  <div className="font-semibold text-slate-900">{emp?.employmentType || 'FULL_TIME'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-[11px] uppercase text-slate-500">Last Login</div>
                  <div className="font-semibold text-slate-900">
                    {profile.lastLoginAt ? new Date(profile.lastLoginAt).toLocaleString() : '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Contact Update */}
            {emp && (
              <form onSubmit={saveMobile} className="gfe-card p-6">
                <h3 className="text-sm font-bold text-gfe-navy mb-3 flex items-center gap-2">
                  <Phone className="h-4 w-4" /> Contact Number
                </h3>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    className="gfe-input max-w-xs"
                    placeholder="+91 ..."
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                  />
                  <button type="submit" disabled={saving} className="gfe-btn-primary text-xs">
                    {saving ? 'Saving...' : 'Update Mobile'}
                  </button>
                </div>
              </form>
            )}

            {/* Live GPS Diagnostics */}
            <div className="gfe-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-bold text-gfe-navy flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-blue-600" /> My GPS Location Check
                  </h3>
                  <p className="text-xs text-slate-500">
                    Test your phone/laptop GPS signal and distance from the office right now.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={checkMyGps}
                  disabled={gpsLoading}
                  className="gfe-btn-secondary text-xs"
                >
                  {gpsLoading ? 'Checking GPS...' : 'Check My GPS'}
                </button>
              </div>
              {gpsError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                  {gpsError}
                </div>
              )}
              {gpsInfo && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs mt-2">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">Coordinates</div>
                    <div className="font-mono font-semibold text-slate-800">
                      {gpsInfo.lat.toFixed(6)}, {gpsInfo.lng.toFixed(6)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">GPS Accuracy</div>
                    <div className="font-semibold text-slate-800">±{gpsInfo.accuracy}m</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">Distance from Office</div>
                    <div className={`font-bold ${gpsInfo.inside ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {gpsInfo.distance !== undefined
                        ? `${gpsInfo.distance}m (radius ${gpsInfo.radius}m) • ${gpsInfo.inside ? 'INSIDE' : 'OUTSIDE'}`
                        : 'Office GPS not configured'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
