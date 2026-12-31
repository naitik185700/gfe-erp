'use client';

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  Building2,
  CalendarClock,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  Coffee,
  Laptop,
  LayoutGrid,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Shield,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
} from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { API_URL, apiFetch, clearTokens, getAccessToken } from '@/lib/api';
import { formatIstDate, formatIstTime } from '@/lib/timers';

type TabKey =
  | 'overview'
  | 'personal'
  | 'employment'
  | 'attendance'
  | 'breaks'
  | 'leave_wfh'
  | 'security'
  | 'sessions';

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
  mfaEnabled?: boolean;
  lastLoginAt?: string | null;
  lastLoginIp?: string | null;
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
    emergencyContact?: Record<string, string> | null;
    address?: Record<string, string> | null;
    joiningDate: string;
    employmentType: string;
    status: string;
    department?: { name: string; code: string } | null;
    team?: { name: string } | null;
    reportingManager?: {
      employeeCode: string;
      fullName: string;
      designation?: string | null;
      officialEmail: string;
    } | null;
    office?: OfficeInfo | null;
    shiftSchedule?: { name: string; officeStartTime: string; officeEndTime: string } | null;
  } | null;
}

interface HistoryData {
  attendance: Array<{
    id: string;
    workDate: string;
    state: string;
    checkInAt?: string | null;
    checkOutAt?: string | null;
    productiveMins: number;
    deficitMins?: number;
    overtimeMins: number;
    lateArrivalMins: number;
    usedRelaxation: boolean;
    isHalfDay: boolean;
  }>;
  breaks: Array<{
    id: string;
    type: string;
    source: string;
    startedAt: string;
    endedAt?: string | null;
    durationMins?: number | null;
    isActive: boolean;
    reason?: string | null;
  }>;
  leaves: Array<{
    id: string;
    startDate: string;
    endDate: string;
    totalDays: number;
    reason: string;
    status: string;
    leaveType: { name: string; code: string };
  }>;
  wfh: Array<{
    id: string;
    wfhDate: string;
    durationType: string;
    reason: string;
    status: string;
  }>;
}

interface SessionItem {
  id: string;
  deviceInfo?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: string;
  revokedAt?: string | null;
  createdAt: string;
  isActive: boolean;
}

const TABS: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Overview', icon: LayoutGrid },
  { key: 'personal', label: 'Personal', icon: User },
  { key: 'employment', label: 'Employment', icon: Briefcase },
  { key: 'attendance', label: 'Attendance', icon: Clock },
  { key: 'breaks', label: 'Breaks', icon: Coffee },
  { key: 'leave_wfh', label: 'Leave & WFH', icon: CalendarClock },
  { key: 'security', label: 'Security', icon: ShieldCheck },
  { key: 'sessions', label: 'Active Sessions', icon: Laptop },
];

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  WORKING: 'bg-emerald-100 text-emerald-800',
  WFH: 'bg-indigo-100 text-indigo-800',
  ON_BREAK: 'bg-amber-100 text-amber-800',
  ON_LUNCH: 'bg-blue-100 text-blue-800',
  CHECKED_OUT: 'bg-slate-200 text-slate-700',
};

const BREAK_LABEL: Record<string, string> = {
  SHORT_BREAK_1: 'Morning Break',
  SHORT_BREAK_2: 'Afternoon Break',
  LUNCH: 'Lunch Break',
  MISCELLANEOUS: 'Washroom / Misc',
  AUTO_DISCONNECT: 'GPS Interrupted',
  EMERGENCY: 'Emergency',
};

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
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [history, setHistory] = useState<HistoryData | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mobile, setMobile] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Photo state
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

  const loadAll = async () => {
    setLoading(true);
    try {
      const [p, h, s] = await Promise.all([
        apiFetch<ProfileData>('/auth/profile'),
        apiFetch<HistoryData>('/auth/profile/history').catch(() => ({ attendance: [], breaks: [], leaves: [], wfh: [] })),
        apiFetch<SessionItem[]>('/auth/sessions').catch(() => []),
      ]);
      setProfile(p);
      setMobile(p.employee?.mobileNumber || '');
      setHistory(h);
      setSessions(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    void loadPhoto();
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

  const revokeOneSession = async (sessionId: string) => {
    setMsg('');
    setError('');
    try {
      await apiFetch(`/auth/sessions/${sessionId}`, { method: 'DELETE' });
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, isActive: false, revokedAt: new Date().toISOString() } : s)));
      setMsg('Session revoked successfully.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const revokeAllOther = async () => {
    setMsg('');
    setError('');
    try {
      await apiFetch('/auth/revoke-all-sessions', { method: 'POST' });
      const fresh = await apiFetch<SessionItem[]>('/auth/sessions');
      setSessions(fresh);
      setMsg('All active sessions have been revoked.');
    } catch (err) {
      setError((err as Error).message);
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
        inside = distance <= radius + Math.min(accuracy, 100);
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

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearTokens();
    window.location.href = '/login';
  };

  const emp = profile?.employee;
  const office = emp?.office ?? profile?.office;

  return (
    <ErpShell title="My Profile" subtitle="Enterprise employee self-service workspace">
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

      {loading && !profile ? (
        <div className="space-y-4 animate-pulse">
          <div className="h-44 rounded-xl bg-slate-200" />
          <div className="h-12 rounded-xl bg-slate-200" />
          <div className="h-64 rounded-xl bg-slate-200" />
        </div>
      ) : !profile ? (
        <div className="gfe-card p-8 text-center text-sm text-rose-600">Unable to load profile data.</div>
      ) : (
        <div className="space-y-5">
          {/* Dynamics-style Enterprise Profile Header */}
          <div className="gfe-card overflow-hidden">
            <div className="h-20 sm:h-24 bg-gradient-to-r from-gfe-navy via-slate-800 to-gfe-navy" />
            <div className="px-4 sm:px-6 pb-5">
              <div className="-mt-12 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4 min-w-0">
                  <div className="relative shrink-0">
                    <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-full border-4 border-white bg-gfe-navy text-white shadow-lg overflow-hidden flex items-center justify-center text-2xl sm:text-3xl font-bold">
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

                  <div className="pb-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg sm:text-xl font-bold text-gfe-navy truncate">
                        {emp?.fullName || 'Administrator'}
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          STATUS_BADGE[emp?.status || 'ACTIVE'] || 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" /> {emp?.status || 'ACTIVE'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      {emp?.employeeCode && <span className="font-mono font-semibold text-slate-700">{emp.employeeCode}</span>}
                      <span>{emp?.designation || 'Team Member'}</span>
                      {emp?.department?.name && (
                        <span>
                          {emp.department.name}
                          {emp.team?.name ? ` • ${emp.team.name}` : ''}
                        </span>
                      )}
                      {emp?.reportingManager && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <UserCheck className="h-3 w-3" /> Reports to: <strong className="text-slate-700">{emp.reportingManager.fullName}</strong>
                        </span>
                      )}
                      {emp?.joiningDate && (
                        <span>Joined {formatIstDate(emp.joiningDate)}</span>
                      )}
                    </div>
                  </div>
                </div>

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
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="gfe-btn-secondary text-xs border-rose-200 text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign out
                  </button>
                </div>
              </div>
            </div>

            {/* Tab Bar */}
            <div className="border-t border-slate-200 bg-slate-50/70 px-2 sm:px-4 overflow-x-auto">
              <div className="flex gap-1 min-w-max py-1.5">
                {TABS.map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setActiveTab(t.key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
                        active
                          ? 'bg-gfe-navy text-white shadow-sm'
                          : 'text-slate-600 hover:bg-slate-200/70 hover:text-gfe-navy'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Tab Content */}
          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="gfe-card p-5 lg:col-span-2 space-y-4">
                <h3 className="text-sm font-bold text-gfe-navy">Profile Summary</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">Attendance Logs (30d)</div>
                    <div className="text-lg font-bold text-gfe-navy mt-0.5">{history?.attendance.length ?? 0}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">Breaks Recorded (30d)</div>
                    <div className="text-lg font-bold text-amber-700 mt-0.5">{history?.breaks.length ?? 0}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">Active Sessions</div>
                    <div className="text-lg font-bold text-emerald-700 mt-0.5">
                      {sessions.filter((s) => s.isActive).length}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h4 className="text-xs font-bold text-gfe-navy flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-blue-600" /> Live GPS Signal Check
                    </h4>
                    <button type="button" onClick={checkMyGps} disabled={gpsLoading} className="gfe-btn-secondary text-xs py-1 px-2.5">
                      {gpsLoading ? 'Checking...' : 'Check My GPS'}
                    </button>
                  </div>
                  {gpsError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{gpsError}</div>}
                  {gpsInfo && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div className="rounded-lg bg-slate-50 p-2.5 font-mono text-slate-700">
                        {gpsInfo.lat.toFixed(5)}, {gpsInfo.lng.toFixed(5)}
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2.5 text-slate-700">
                        Accuracy: <strong>±{gpsInfo.accuracy}m</strong>
                      </div>
                      <div className={`rounded-lg p-2.5 font-bold ${gpsInfo.inside ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                        {gpsInfo.distance !== undefined
                          ? `${gpsInfo.distance}m (max ${gpsInfo.radius}m) • ${gpsInfo.inside ? 'INSIDE' : 'OUTSIDE'}`
                          : 'No geofence configured'}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="gfe-card p-5 space-y-3">
                <h3 className="text-sm font-bold text-gfe-navy">Quick Actions</h3>
                <div className="grid grid-cols-1 gap-2 text-xs">
                  <Link href="/attendance" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-gfe-navy hover:bg-slate-50 transition">
                    Open Smart Attendance →
                  </Link>
                  <Link href="/wfh" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-gfe-navy hover:bg-slate-50 transition">
                    Apply / View WFH →
                  </Link>
                  <Link href="/leave" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-gfe-navy hover:bg-slate-50 transition">
                    Apply / View Leave →
                  </Link>
                  <Link href="/announcements" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-gfe-navy hover:bg-slate-50 transition">
                    Company Announcements →
                  </Link>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'personal' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="gfe-card p-6 space-y-3 text-xs">
                <h3 className="text-sm font-bold text-gfe-navy mb-2">Personal Information</h3>
                <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 p-3">
                  <User className="h-4 w-4 text-slate-400" />
                  <div>
                    <div className="text-slate-500">Full Name</div>
                    <div className="font-semibold text-slate-900">{emp?.fullName || '—'}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 p-3">
                  <Mail className="h-4 w-4 text-slate-400" />
                  <div className="min-w-0">
                    <div className="text-slate-500">Official Email</div>
                    <div className="font-semibold text-slate-900 break-all">{profile.email}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 p-3">
                  <CalendarDays className="h-4 w-4 text-slate-400" />
                  <div>
                    <div className="text-slate-500">Working Schedule</div>
                    <div className="font-semibold text-slate-900">{profile.workingDays}</div>
                  </div>
                </div>
              </div>

              <div className="gfe-card p-6">
                <h3 className="text-sm font-bold text-gfe-navy mb-3 flex items-center gap-2">
                  <Phone className="h-4 w-4" /> Update Contact Number
                </h3>
                {emp ? (
                  <form onSubmit={saveMobile} className="space-y-3">
                    <input
                      className="gfe-input w-full text-sm"
                      placeholder="+91 ..."
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                    />
                    <button type="submit" disabled={saving} className="gfe-btn-primary text-xs">
                      {saving ? 'Saving...' : 'Save Mobile Number'}
                    </button>
                  </form>
                ) : (
                  <p className="text-xs text-slate-500">No employee profile linked to this account.</p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'employment' && (
            <div className="gfe-card p-6">
              <h3 className="text-sm font-bold text-gfe-navy mb-4 flex items-center gap-2">
                <Building2 className="h-4 w-4" /> Employment Details
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Employee ID</div>
                  <div className="font-mono font-bold text-slate-900 mt-0.5">{emp?.employeeCode || '—'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Designation</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{emp?.designation || '—'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Department</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{emp?.department?.name || 'Unassigned'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Team</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{emp?.team?.name || 'Unassigned'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Reporting Manager</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {emp?.reportingManager
                      ? `${emp.reportingManager.fullName} (${emp.reportingManager.employeeCode})`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Employment Type</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{emp?.employmentType || 'FULL_TIME'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Office Location</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {office?.name || '—'} {office?.city ? `(${office.city})` : ''}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Shift Schedule</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {emp?.shiftSchedule
                      ? `${emp.shiftSchedule.officeStartTime} – ${emp.shiftSchedule.officeEndTime} IST`
                      : '10:30 AM – 6:00 PM IST'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Joining Date</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{formatIstDate(emp?.joiningDate)}</div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'attendance' && (
            <div className="gfe-card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-gfe-navy">Attendance History (Last 30 Days)</h3>
                <Link href="/attendance" className="text-xs font-semibold text-blue-600 hover:underline">
                  Open Attendance →
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Check In</th>
                      <th className="px-4 py-2.5">Check Out</th>
                      <th className="px-4 py-2.5">Productive</th>
                      <th className="px-4 py-2.5">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(history?.attendance ?? []).map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 font-medium whitespace-nowrap">{formatIstDate(a.workDate)}</td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[a.state] || 'bg-slate-100 text-slate-700'}`}>
                            {a.state}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatIstTime(a.checkInAt)}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatIstTime(a.checkOutAt)}</td>
                        <td className="px-4 py-2.5">{a.productiveMins}m</td>
                        <td className="px-4 py-2.5 space-x-1">
                          {a.isHalfDay && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">HALF DAY</span>}
                          {a.usedRelaxation && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">GRACE</span>}
                          {!a.isHalfDay && !a.usedRelaxation && <span className="text-slate-400">—</span>}
                        </td>
                      </tr>
                    ))}
                    {(history?.attendance.length ?? 0) === 0 && (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No attendance records found.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'breaks' && (
            <div className="gfe-card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-3">
                <h3 className="text-sm font-bold text-gfe-navy">My Break History (Last 30 Days)</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5">Started</th>
                      <th className="px-4 py-2.5">Ended</th>
                      <th className="px-4 py-2.5">Duration</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(history?.breaks ?? []).map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatIstDate(b.startedAt)}</td>
                        <td className="px-4 py-2.5 font-semibold">{BREAK_LABEL[b.type] || b.type}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatIstTime(b.startedAt)}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatIstTime(b.endedAt)}</td>
                        <td className="px-4 py-2.5">{b.durationMins ?? '—'}m</td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${b.isActive ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                            {b.isActive ? 'ACTIVE' : 'ENDED'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {(history?.breaks.length ?? 0) === 0 && (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No break records found.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'leave_wfh' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="gfe-card overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-3 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-gfe-navy">Leave History</h3>
                  <Link href="/leave" className="text-xs font-semibold text-blue-600 hover:underline">Apply →</Link>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {(history?.leaves ?? []).map((l) => (
                    <div key={l.id} className="px-5 py-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-800">{l.leaveType.name} ({l.totalDays}d)</div>
                        <div className="text-slate-500">{formatIstDate(l.startDate)} – {formatIstDate(l.endDate)}</div>
                      </div>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[l.status] || 'bg-slate-100 text-slate-700'}`}>
                        {l.status}
                      </span>
                    </div>
                  ))}
                  {(history?.leaves.length ?? 0) === 0 && (
                    <div className="px-5 py-8 text-center text-slate-400">No leave requests yet.</div>
                  )}
                </div>
              </div>

              <div className="gfe-card overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-3 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-gfe-navy">WFH History</h3>
                  <Link href="/wfh" className="text-xs font-semibold text-blue-600 hover:underline">Apply →</Link>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {(history?.wfh ?? []).map((w) => (
                    <div key={w.id} className="px-5 py-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-800">{formatIstDate(w.wfhDate)}</div>
                        <div className="text-slate-500">{w.reason}</div>
                      </div>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[w.status] || 'bg-slate-100 text-slate-700'}`}>
                        {w.status}
                      </span>
                    </div>
                  ))}
                  {(history?.wfh.length ?? 0) === 0 && (
                    <div className="px-5 py-8 text-center text-slate-400">No WFH applications yet.</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="gfe-card p-6 space-y-4">
              <h3 className="text-sm font-bold text-gfe-navy flex items-center gap-2">
                <Shield className="h-4 w-4" /> Account &amp; Security
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Account Status</div>
                  <div className="font-semibold text-emerald-700 mt-0.5">{profile.isActive ? 'Active & Verified' : 'Disabled'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Two-Factor Auth (MFA)</div>
                  <div className={`font-semibold mt-0.5 ${profile.mfaEnabled ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {profile.mfaEnabled ? 'Enabled' : 'Not Configured (Phase 8)'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Last Login</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {profile.lastLoginAt ? `${formatIstDate(profile.lastLoginAt)}, ${formatIstTime(profile.lastLoginAt)}` : '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Assigned Roles</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {profile.roles.map((r) => (
                      <span key={r.code} className="rounded-full bg-gfe-gold/20 px-2 py-0.5 text-[10px] font-bold text-gfe-navy">
                        {r.name}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Last Login IP</div>
                  <div className="font-mono font-semibold text-slate-800 mt-0.5">{profile.lastLoginIp || '—'}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3.5">
                  <div className="uppercase text-slate-500">Member Since</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{formatIstDate(profile.createdAt)}</div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'sessions' && (
            <div className="gfe-card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-gfe-navy">Active &amp; Recent Sessions</h3>
                <button
                  type="button"
                  onClick={() => void revokeAllOther()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <LogOut className="h-3.5 w-3.5" /> Revoke All Sessions
                </button>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {sessions.map((s) => (
                  <div key={s.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 truncate">{s.deviceInfo || 'Web / Mobile Browser'}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${s.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                          {s.isActive ? 'ACTIVE' : 'REVOKED / EXPIRED'}
                        </span>
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        IP: <span className="font-mono">{s.ipAddress || '—'}</span> • Signed in {formatIstDate(s.createdAt)} {formatIstTime(s.createdAt)}
                      </div>
                    </div>
                    {s.isActive && (
                      <button
                        type="button"
                        onClick={() => void revokeOneSession(s.id)}
                        className="text-xs font-semibold text-rose-600 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
                {sessions.length === 0 && (
                  <div className="px-5 py-8 text-center text-slate-400">No session history found.</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </ErpShell>
  );
}
