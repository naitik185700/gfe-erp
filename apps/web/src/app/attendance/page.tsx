'use client';

import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, Coffee, Edit3, Eye, LogIn, LogOut, RefreshCw, Upload, X } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { API_URL, apiFetch, getAccessToken, getStoredUser, hasPermission } from '@/lib/api';

interface RecoverySummary {
  visible: boolean;
  isAfter20th: boolean;
  currentDayIst: number;
  monthLabel: string;
  message?: string;
  totalDeficitMins?: number;
  post20thOvertimeMins?: number;
  recoveredMins?: number;
  remainingDeductionMins?: number;
  completionPercent?: number;
  remainingWorkingDays?: number;
  dailyOvertimeTargetMins?: number;
  dailyDetails?: Array<{
    date: string;
    time: string;
    kind: 'DEDUCTION' | 'RECOVERY';
    reason: string;
    minutes: number;
  }>;
}

interface AttendanceSession {
  id: string;
  workDate: string;
  state: string;
  method: string;
  checkInAt?: string;
  checkOutAt?: string;
  checkInImageKey?: string | null;
  lateArrivalMins?: number;
  usedRelaxation?: boolean;
  isHalfDay?: boolean;
  productiveMins: number;
  deficitMins: number;
  overtimeMins: number;
  employee: { employeeCode: string; fullName: string; department?: { name: string } };
}

export default function AttendancePage() {
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Live webcam modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [correcting, setCorrecting] = useState<AttendanceSession | null>(null);
  const [correctState, setCorrectState] = useState('WORKING');
  const [correctReason, setCorrectReason] = useState('');
  const [viewingPhoto, setViewingPhoto] = useState<{ name: string; date: string; url: string } | null>(null);
  const [recovery, setRecovery] = useState<RecoverySummary | null>(null);
  const [breakExceededPopup, setBreakExceededPopup] = useState<{
    durationMins: number;
    excessMins: number;
  } | null>(null);
  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const canCorrect = hasPermission(getStoredUser(), 'attendance.correct');

  const openPhoto = async (s: AttendanceSession) => {
    setError('');
    try {
      const token = getAccessToken();
      const res = await fetch(`${API_URL}/attendance/sessions/${s.id}/image`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Unable to load check-in photograph.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setViewingPhoto({ name: s.employee.fullName, date: s.workDate.slice(0, 10), url });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const closePhoto = () => {
    if (viewingPhoto?.url) URL.revokeObjectURL(viewingPhoto.url);
    setViewingPhoto(null);
  };

  const saveCorrection = async () => {
    if (!correcting || !correctReason.trim()) {
      setError('A description/reason is required to correct attendance.');
      return;
    }
    try {
      await apiFetch(`/attendance/sessions/${correcting.id}/correct`, {
        method: 'PATCH',
        body: JSON.stringify({ state: correctState, reason: correctReason.trim() }),
      });
      setMsg(`Corrected attendance for ${correcting.employee.fullName}.`);
      setCorrecting(null);
      setCorrectReason('');
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const load = () => {
    apiFetch<AttendanceSession[]>('/attendance/sessions')
      .then(setSessions)
      .catch((e) => setError((e as Error).message));
    apiFetch<RecoverySummary>('/attendance/my-recovery')
      .then(setRecovery)
      .catch(() => {});
  };

  useEffect(load, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const startCamera = async () => {
    setCameraError('');
    setCapturedImage(null);
    stopCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable in this browser. Use the Upload Photo option below.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setCameraError('Camera permission denied or no webcam found. You can upload a fresh photo below instead.');
    }
  };

  const openCheckInModal = () => {
    setError('');
    setMsg('');
    const user = getStoredUser();
    // Super Admin is exempt from mandatory image capture
    if (user?.isSuperAdmin) {
      void submitCheckIn(undefined);
      return;
    }
    setCameraOpen(true);
    void startCamera();
  };

  const closeModal = () => {
    stopCamera();
    setCameraOpen(false);
    setCapturedImage(null);
    setCameraError('');
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const captureSnapshot = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setCapturedImage(dataUrl);
    stopCamera();
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        stopCamera();
        setCapturedImage(reader.result);
        setCameraError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const getGpsCoords = (): Promise<{ latitude?: number; longitude?: number; accuracy?: number }> =>
    new Promise((resolve) => {
      if (typeof window === 'undefined' || !navigator.geolocation) {
        resolve({});
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 0),
          }),
        () => {
          // Indoor phones often time out on high-accuracy GPS — fall back to Wi-Fi/cell location
          navigator.geolocation.getCurrentPosition(
            (pos2) =>
              resolve({
                latitude: pos2.coords.latitude,
                longitude: pos2.coords.longitude,
                accuracy: Math.round(pos2.coords.accuracy || 0),
              }),
            () => resolve({}),
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
          );
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
      );
    });

  const submitCheckIn = async (imageBase64?: string) => {
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const coords = await getGpsCoords();
      await apiFetch('/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({
          ...(imageBase64 ? { imageBase64, imageMimeType: 'image/jpeg' } : {}),
          ...coords,
        }),
      });
      setMsg('Checked in successfully.');
      closeModal();
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOut = async () => {
    setConfirmCheckOutOpen(false);
    setBusy(true);
    setError('');
    setMsg('');
    try {
      await apiFetch('/attendance/check-out', { method: 'POST' });
      setMsg('Checked out successfully. Daily metrics calculated.');
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleBreak = async (action: 'start' | 'end', type = 'SHORT_BREAK_1') => {
    setError('');
    setMsg('');
    try {
      const payload = action === 'start' ? { type } : await getGpsCoords();
      const res = await apiFetch<{ excessMins?: number; salaryDeductionTriggered?: boolean; durationMins?: number }>(
        `/breaks/${action}`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      if (action === 'end' && res?.salaryDeductionTriggered) {
        setBreakExceededPopup({
          durationMins: res.durationMins ?? 0,
          excessMins: res.excessMins ?? 0,
        });
        setError(
          `Break ended (${res.durationMins ?? 0}m). Limit exceeded by ${res.excessMins}m — deduction time started.`,
        );
      } else {
        setMsg(action === 'start' ? 'Break started. Wi-Fi disconnect is permitted during your break.' : 'Break ended.');
      }
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ErpShell title="Smart Attendance" subtitle="Wi-Fi verification, image check-in & strict daily deficit tracking">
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

      <div className="gfe-card p-6 mb-6 flex flex-wrap items-center gap-3">
        <button onClick={openCheckInModal} disabled={busy} className="gfe-btn-primary">
          <Camera className="h-4 w-4" /> Check In
        </button>
        <button onClick={() => void handleBreak('start', 'SHORT_BREAK_1')} className="gfe-btn-secondary">
          <Coffee className="h-4 w-4" /> Morning Break (15m)
        </button>
        <button onClick={() => void handleBreak('start', 'LUNCH')} className="gfe-btn-secondary">
          <Coffee className="h-4 w-4" /> Lunch (1:00–1:45 PM)
        </button>
        <button onClick={() => void handleBreak('start', 'SHORT_BREAK_2')} className="gfe-btn-secondary">
          <Coffee className="h-4 w-4" /> Afternoon Break (3 PM+)
        </button>
        <button onClick={() => void handleBreak('start', 'MISCELLANEOUS')} className="gfe-btn-secondary border-amber-300 text-amber-800 hover:bg-amber-50">
          <Coffee className="h-4 w-4" /> Washroom / Misc (7m)
        </button>
        <button onClick={() => void handleBreak('end')} className="gfe-btn-secondary">
          <LogIn className="h-4 w-4" /> End Break
        </button>
        <button
          onClick={() => setConfirmCheckOutOpen(true)}
          disabled={busy}
          className="gfe-btn-secondary border-rose-300 text-rose-700 hover:bg-rose-50"
        >
          <LogOut className="h-4 w-4" /> Check Out
        </button>
      </div>

      {/* Post-20th Deduction Time Recovery Card (No ₹ Salary Amounts Shown) */}
      {recovery && (
        <div className="gfe-card p-5 mb-6 border-l-4 border-l-indigo-500">
          {!recovery.visible ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-gfe-navy">Deduction Time Recovery — {recovery.monthLabel}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {recovery.message || 'Deduction time and extra-time recovery tracking unlock on the 20th of the month.'}
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">
                Unlocks on 20th
              </span>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-bold text-gfe-navy">
                    Deduction Time Recovery — {recovery.monthLabel}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Extra working time completed from the 20th onwards automatically offsets your deduction minutes.
                  </p>
                </div>
                <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
                  {recovery.completionPercent ?? 0}% Completed
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-3">
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-[11px] font-medium uppercase text-slate-500">Total Deduction Time</div>
                  <div className="text-lg font-bold text-rose-600">{recovery.totalDeficitMins ?? 0} mins</div>
                </div>
                <div className="rounded-lg bg-emerald-50 p-3">
                  <div className="text-[11px] font-medium uppercase text-emerald-700">Completed (Extra Time)</div>
                  <div className="text-lg font-bold text-emerald-700">{recovery.recoveredMins ?? 0} mins</div>
                </div>
                <div className="rounded-lg bg-amber-50 p-3">
                  <div className="text-[11px] font-medium uppercase text-amber-700">Remaining Time</div>
                  <div className="text-lg font-bold text-amber-800">{recovery.remainingDeductionMins ?? 0} mins</div>
                </div>
                <div className="rounded-lg bg-indigo-50 p-3">
                  <div className="text-[11px] font-medium uppercase text-indigo-700">Daily Target</div>
                  <div className="text-lg font-bold text-indigo-800">{recovery.dailyOvertimeTargetMins ?? 0} mins/day</div>
                  <div className="text-[10px] text-indigo-600">across {recovery.remainingWorkingDays ?? 1} working day(s)</div>
                </div>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${recovery.completionPercent ?? 0}%` }}
                />
              </div>

              {recovery.dailyDetails && recovery.dailyDetails.length > 0 && (
                <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Time (IST)</th>
                        <th className="px-3 py-2">Detail / Reason</th>
                        <th className="px-3 py-2 text-right">Minutes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {recovery.dailyDetails.map((d, idx) => (
                        <tr key={`${d.date}-${d.time}-${idx}`} className={d.kind === 'RECOVERY' ? 'bg-emerald-50/40' : ''}>
                          <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{d.date}</td>
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{d.time}</td>
                          <td className="px-3 py-2 text-slate-700">{d.reason}</td>
                          <td
                            className={`px-3 py-2 text-right font-bold whitespace-nowrap ${
                              d.kind === 'RECOVERY' ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {d.kind === 'RECOVERY' ? `+${d.minutes}m completed` : `-${d.minutes}m`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Mobile / Modal Camera Check-In */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 sm:bg-black/60 sm:p-4">
          <div className="flex h-full w-full flex-col bg-slate-950 text-white sm:h-auto sm:max-w-lg sm:rounded-2xl sm:bg-white sm:text-slate-900 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 sm:p-0 sm:mb-4 border-b border-white/10 sm:border-0">
              <div>
                <h3 className="text-base sm:text-lg font-bold sm:text-gfe-navy">Live Selfie Check-In</h3>
                <p className="text-xs text-slate-300 sm:text-slate-500">
                  Use your front camera inside the office to capture a fresh photo.
                </p>
              </div>
              <button
                onClick={closeModal}
                aria-label="Close camera"
                className="rounded-lg p-2 text-slate-300 hover:bg-white/10 sm:text-slate-500 sm:hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {cameraError && (
              <div className="mx-4 mt-3 sm:mx-0 sm:mt-0 sm:mb-3 rounded-lg border border-amber-300/40 bg-amber-950/60 sm:bg-amber-50 px-3 py-2 text-xs text-amber-200 sm:text-amber-800">
                <strong>Camera permission needed:</strong> {cameraError} Tap the lock icon in your browser bar to allow Camera access, or use the Camera button below.
              </div>
            )}

            {error && (
              <div className="mx-4 mt-3 sm:mx-0 sm:mt-0 sm:mb-3 rounded-lg border border-rose-300/40 bg-rose-950/60 sm:bg-rose-50 px-3 py-2 text-xs font-medium text-rose-200 sm:text-rose-800">
                {error}
              </div>
            )}

            <div className="relative flex-1 sm:flex-none overflow-hidden bg-black sm:rounded-xl sm:aspect-video flex items-center justify-center sm:mb-4">
              {capturedImage ? (
                <img src={capturedImage} alt="Captured check-in snapshot" className="h-full w-full object-cover" />
              ) : (
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover scale-x-[-1]" />
              )}
              {!capturedImage && (
                <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-dashed border-gfe-gold/60" />
              )}
            </div>

            <div className="px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-0 border-t border-white/10 sm:border-0 flex flex-wrap items-center justify-between gap-2 bg-slate-950 sm:bg-transparent">
              <label className="gfe-btn-secondary cursor-pointer text-xs">
                <Upload className="h-3.5 w-3.5" /> Device Camera
                <input type="file" accept="image/*" capture="user" onChange={handleFileUpload} className="hidden" />
              </label>

              <div className="flex items-center gap-2">
                {capturedImage ? (
                  <>
                    <button onClick={() => void startCamera()} disabled={busy} className="gfe-btn-secondary text-xs">
                      <RefreshCw className="h-3.5 w-3.5" /> Retake
                    </button>
                    <button
                      onClick={() => void submitCheckIn(capturedImage)}
                      disabled={busy}
                      className="gfe-btn-primary text-xs"
                    >
                      <Camera className="h-3.5 w-3.5" /> {busy ? 'Verifying & Checking In...' : 'Confirm Check In'}
                    </button>
                  </>
                ) : (
                  <button onClick={captureSnapshot} className="gfe-btn-primary text-xs px-5 py-2.5">
                    <Camera className="h-4 w-4" /> Capture Selfie
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Cards View (< md) */}
      <div className="md:hidden space-y-3">
        {sessions.map((s) => (
          <div key={s.id} className="gfe-card p-4 space-y-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">{s.employee.fullName}</div>
                <div className="text-slate-500">{s.workDate.slice(0, 10)} • {s.employee.employeeCode}</div>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-800">
                {s.state}
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {s.isHalfDay && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">HALF DAY</span>}
              {s.usedRelaxation && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">RELAXED</span>}
              {!s.isHalfDay && !s.usedRelaxation && <span className="text-slate-400">On time</span>}
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-center">
              <div><div className="text-[10px] text-slate-500">Productive</div><strong>{s.productiveMins}m</strong></div>
              <div><div className="text-[10px] text-slate-500">Deficit</div><strong className="text-rose-600">{s.deficitMins}m</strong></div>
              <div><div className="text-[10px] text-slate-500">Overtime</div><strong className="text-emerald-600">{s.overtimeMins}m</strong></div>
            </div>
            <div className="flex gap-3 pt-1">
              {s.checkInImageKey && (
                <button onClick={() => void openPhoto(s)} className="inline-flex items-center gap-1 font-semibold text-gfe-navy">
                  <Eye className="h-3.5 w-3.5" /> Photo
                </button>
              )}
              {canCorrect && (
                <button
                  onClick={() => { setCorrecting(s); setCorrectState(s.state); setCorrectReason(''); }}
                  className="inline-flex items-center gap-1 font-semibold text-blue-600"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Edit
                </button>
              )}
            </div>
          </div>
        ))}
        {sessions.length === 0 && (
          <div className="gfe-card p-8 text-center text-xs text-slate-400">No attendance sessions recorded yet.</div>
        )}
      </div>

      {/* Desktop Table View (>= md) */}
      <div className="hidden md:block gfe-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Flags</th>
              <th className="px-4 py-3">Productive (m)</th>
              <th className="px-4 py-3">Deficit (m)</th>
              <th className="px-4 py-3">Overtime (m)</th>
              <th className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-medium text-slate-900">
                  {s.employee.fullName} <span className="text-xs text-slate-400">({s.employee.employeeCode})</span>
                </td>
                <td className="px-4 py-3 text-slate-600">{s.workDate.slice(0, 10)}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">{s.state}</span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">{s.method}</td>
                <td className="px-4 py-3 space-x-1">
                  {s.isHalfDay && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">HALF DAY</span>}
                  {s.usedRelaxation && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">RELAXED</span>}
                  {!s.isHalfDay && !s.usedRelaxation && <span className="text-xs text-slate-400">On time</span>}
                </td>
                <td className="px-4 py-3 text-slate-700">{s.productiveMins}</td>
                <td className="px-4 py-3 text-rose-600 font-medium">{s.deficitMins}</td>
                <td className="px-4 py-3 text-emerald-600 font-medium">{s.overtimeMins}</td>
                <td className="px-4 py-3 space-x-2 whitespace-nowrap">
                  {s.checkInImageKey && (
                    <button
                      onClick={() => void openPhoto(s)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-gfe-navy hover:underline"
                    >
                      <Eye className="h-3.5 w-3.5" /> Photo
                    </button>
                  )}
                  {canCorrect && (
                    <button
                      onClick={() => {
                        setCorrecting(s);
                        setCorrectState(s.state);
                        setCorrectReason('');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {sessions.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  No attendance sessions recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Check Out Confirmation Modal */}
      {confirmCheckOutOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border-t-4 border-t-rose-600 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-rose-700">
                <LogOut className="h-5 w-5 shrink-0" />
                <h3 className="text-base font-bold">Confirm Check Out</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmCheckOutOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              Are you sure you want to <strong>Check Out</strong> for today? This will end your working shift and calculate your daily attendance metrics.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmCheckOutOpen(false)}
                className="gfe-btn-secondary text-xs"
              >
                Cancel — Keep Working
              </button>
              <button
                type="button"
                onClick={() => void handleCheckOut()}
                disabled={busy}
                className="gfe-btn-primary text-xs bg-rose-600 hover:bg-rose-700 text-white"
              >
                <LogOut className="h-3.5 w-3.5" /> {busy ? 'Checking Out...' : 'Yes, Check Out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Break Exceeded — Deduction Started Pop-up */}
      {breakExceededPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border-t-4 border-t-rose-600">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2 text-rose-700">
                <AlertTriangle className="h-6 w-6 shrink-0" />
                <h3 className="text-base font-bold">Break Limit Exceeded — Deduction Started</h3>
              </div>
              <button
                onClick={() => setBreakExceededPopup(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed mb-3">
              Your break lasted <strong>{breakExceededPopup.durationMins} minutes</strong>, exceeding the allowed limit by{' '}
              <strong className="text-rose-700">{breakExceededPopup.excessMins} minute(s)</strong>. Deduction time has started.
            </p>
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 mb-5">
              You will be able to view your total deduction time and complete it by working extra time from the{' '}
              <strong>20th of this month</strong>.
            </div>
            <button
              onClick={() => setBreakExceededPopup(null)}
              className="gfe-btn-primary w-full justify-center"
            >
              I Understand
            </button>
          </div>
        </div>
      )}

      {viewingPhoto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-base font-bold text-gfe-navy">{viewingPhoto.name} — Check-In Photo</h3>
                <p className="text-xs text-slate-500">Work Date: {viewingPhoto.date}</p>
              </div>
              <button onClick={closePhoto} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <img src={viewingPhoto.url} alt={`Check-in evidence for ${viewingPhoto.name}`} className="w-full rounded-xl object-contain max-h-[60vh] bg-slate-900" />
          </div>
        </div>
      )}

      {correcting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gfe-navy">Edit Attendance — {correcting.employee.fullName}</h3>
              <button onClick={() => setCorrecting(null)} className="p-1 text-slate-500 hover:bg-slate-100 rounded"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Attendance State</label>
                <select className="gfe-input" value={correctState} onChange={(e) => setCorrectState(e.target.value)}>
                  <option value="WORKING">WORKING</option>
                  <option value="WFH">WFH</option>
                  <option value="CHECKED_OUT">CHECKED_OUT</option>
                  <option value="ABSENT">ABSENT</option>
                  <option value="ON_LEAVE">ON_LEAVE</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Description / Reason *</label>
                <textarea className="gfe-input" rows={3} placeholder="Explain why attendance is being corrected..." value={correctReason} onChange={(e) => setCorrectReason(e.target.value)} required />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setCorrecting(null)} className="gfe-btn-secondary text-xs">Cancel</button>
              <button onClick={() => void saveCorrection()} className="gfe-btn-primary text-xs">Save Correction</button>
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
