'use client';

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  Megaphone,
  Phone,
  Shield,
  Trash2,
  User,
} from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { API_URL, apiFetch, getAccessToken } from '@/lib/api';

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

  // Profile photo state
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const loadPhoto = async () => {
    try {
      const token = getAccessToken();
      const res = await fetch(`${API_URL}/auth/profile/photo?t=${Date.now()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) {
        setPhotoUrl(null);
        return;
      }
      const blob = await res.blob();
      setPhotoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
    } catch {
      setPhotoUrl(null);
    }
  };

  const load = () => {
    apiFetch<ProfileData>('/auth/profile')
      .then((res) => {
        setProfile(res);
        setMobile(res.employee?.mobileNumber || '');
      })
      .catch((e) => setError((e as Error).message));
    void loadPhoto();
  };

  useEffect(() => {
    load();
    return () => {
      setPhotoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please select a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Profile photo must be smaller than 5 MB.');
      return;
    }

    setPhotoBusy(true);
    setError('');
    setMsg('');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (typeof reader.result !== 'string') throw new Error('Unable to read image.');
        await apiFetch('/auth/profile/photo', {
          method: 'POST',
          body: JSON.stringify({ imageBase64: reader.result }),
        });
        await loadPhoto();
        setMsg('Profile photo updated successfully.');
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setPhotoBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const removePhoto = async () => {
    setPhotoBusy(true);
    setError('');
    setMsg('');
    try {
      await apiFetch('/auth/profile/photo', { method: 'DELETE' });
      setPhotoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setMsg('Profile photo removed.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  };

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
    <ErpShell title="My Profile" subtitle="Profile photo, personal details, shift schedule & live GPS check">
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
        <div className="space-y-6">
          {/* Top Profile Banner */}
          <div className="gfe-card overflow-hidden">
            <div className="h-24 bg-gradient-to-r from-gfe-navy via-slate-800 to-gfe-navy" />
            <div className="px-6 pb-6">
              <div className="-mt-12 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  {/* Avatar with Upload Overlay */}
                  <div className="relative group">
                    <div className="h-24 w-24 rounded-full border-4 border-white bg-gfe-navy text-white shadow-lg overflow-hidden flex items-center justify-center text-3xl font-bold">
                      {photoUrl ? (
                        <img src={photoUrl} alt="Profile" className="h-full w-full object-cover" />
                      ) : (
                        (emp?.fullName || profile.email).slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={photoBusy}
                      className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-gfe-gold text-gfe-navy shadow-md border-2 border-white hover:scale-105 transition"
                      title="Upload profile photo"
                    >
                      <Camera className="h-4 w-4" />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoChange}
                      className="hidden"
                    />
                  </div>

                  <div className="pb-1">
                    <h2 className="text-xl font-bold text-gfe-navy">{emp?.fullName || 'Administrator'}</h2>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-600">
                      <span>{emp?.designation || 'Team Member'}</span>
                      {emp?.employeeCode && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                          {emp.employeeCode}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" /> {emp?.status || 'ACTIVE'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Photo Actions & Quick Links */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoBusy}
                    className="gfe-btn-secondary text-xs"
                  >
                    <Camera className="h-3.5 w-3.5" /> {photoBusy ? 'Uploading...' : photoUrl ? 'Change Photo' : 'Add Photo'}
                  </button>
                  {photoUrl && (
                    <button
                      type="button"
                      onClick={() => void removePhoto()}
                      disabled={photoBusy}
                      className="gfe-btn-secondary text-xs border-rose-200 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {profile.roles.map((r) => (
                  <span
                    key={r.code}
                    className="inline-flex items-center gap-1 rounded-full bg-gfe-gold/20 px-3 py-0.5 text-[11px] font-semibold text-gfe-navy"
                  >
                    <Shield className="h-3 w-3" /> {r.name}
                  </span>
                ))}
                <Link href="/attendance" className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200">
                  <Clock className="h-3 w-3" /> Attendance
                </Link>
                <Link href="/announcements" className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200">
                  <Megaphone className="h-3 w-3" /> Announcements
                </Link>
              </div>
            </div>
          </div>

          {/* Main Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Personal Info */}
            <div className="gfe-card p-6 lg:col-span-1 space-y-4">
              <h3 className="text-sm font-bold text-gfe-navy flex items-center gap-2">
                <User className="h-4 w-4" /> Account &amp; Personal Info
              </h3>
              <div className="space-y-3 text-xs">
                <div className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3">
                  <Mail className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500">Official Email</div>
                    <div className="font-semibold text-slate-800 break-all">{profile.email}</div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3">
                  <CalendarDays className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500">Working Days</div>
                    <div className="font-semibold text-slate-800">{profile.workingDays}</div>
                  </div>
                </div>
                {emp?.joiningDate && (
                  <div className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3">
                    <User className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-[11px] text-slate-500">Joining Date</div>
                      <div className="font-semibold text-slate-800">{emp.joiningDate.slice(0, 10)}</div>
                    </div>
                  </div>
                )}
              </div>

              {emp && (
                <form onSubmit={saveMobile} className="pt-3 border-t border-slate-100 space-y-2">
                  <label className="text-xs font-bold text-gfe-navy flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" /> Mobile Number
                  </label>
                  <input
                    className="gfe-input w-full text-xs"
                    placeholder="+91 ..."
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                  />
                  <button type="submit" disabled={saving} className="gfe-btn-primary text-xs w-full justify-center">
                    {saving ? 'Saving...' : 'Save Mobile Number'}
                  </button>
                </form>
              )}
            </div>

            {/* Work & GPS */}
            <div className="lg:col-span-2 space-y-6">
              <div className="gfe-card p-6">
                <h3 className="text-sm font-bold text-gfe-navy mb-4 flex items-center gap-2">
                  <Building2 className="h-4 w-4" /> Work &amp; Schedule Details
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="rounded-lg bg-slate-50 p-3.5">
                    <div className="text-[11px] uppercase text-slate-500">Department</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{emp?.department?.name || 'Unassigned'}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3.5">
                    <div className="text-[11px] uppercase text-slate-500">Team</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{emp?.team?.name || 'Unassigned'}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3.5">
                    <div className="text-[11px] uppercase text-slate-500">Office Location</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {office?.name || '—'} {office?.city ? `(${office.city})` : ''}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3.5">
                    <div className="text-[11px] uppercase text-slate-500 flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Shift Schedule
                    </div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {emp?.shiftSchedule
                        ? `${emp.shiftSchedule.officeStartTime} – ${emp.shiftSchedule.officeEndTime} IST`
                        : '10:30 AM – 6:00 PM IST'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3.5">
                    <div className="text-[11px] uppercase text-slate-500">Employment Type</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{emp?.employmentType || 'FULL_TIME'}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3.5">
                    <div className="text-[11px] uppercase text-slate-500">Last Login</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {profile.lastLoginAt ? new Date(profile.lastLoginAt).toLocaleString() : '—'}
                    </div>
                  </div>
                </div>
              </div>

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
                      <div className="font-mono font-semibold text-slate-800 mt-0.5">
                        {gpsInfo.lat.toFixed(6)}, {gpsInfo.lng.toFixed(6)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <div className="text-slate-500">GPS Accuracy</div>
                      <div className="font-semibold text-slate-800 mt-0.5">±{gpsInfo.accuracy}m</div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <div className="text-slate-500">Distance from Office</div>
                      <div className={`font-bold mt-0.5 ${gpsInfo.inside ? 'text-emerald-700' : 'text-rose-600'}`}>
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
        </div>
      )}
    </ErpShell>
  );
}
