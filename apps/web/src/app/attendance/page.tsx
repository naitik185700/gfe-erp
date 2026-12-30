'use client';

import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { Camera, Coffee, Edit3, Eye, LogIn, LogOut, RefreshCw, Upload, X } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { API_URL, apiFetch, getAccessToken, getStoredUser, hasPermission } from '@/lib/api';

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

  const getGpsCoords = (): Promise<{ latitude?: number; longitude?: number }> =>
    new Promise((resolve) => {
      if (typeof window === 'undefined' || !navigator.geolocation) {
        resolve({});
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
        () => resolve({}),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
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
    setError('');
    setMsg('');
    try {
      await apiFetch('/attendance/check-out', { method: 'POST' });
      setMsg('Checked out successfully. Daily metrics calculated.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBreak = async (action: 'start' | 'end', type = 'SHORT_BREAK_1') => {
    setError('');
    setMsg('');
    try {
      const res = await apiFetch<{ excessMins?: number; salaryDeductionTriggered?: boolean; durationMins?: number }>(
        `/breaks/${action}`,
        {
          method: 'POST',
          body: action === 'start' ? JSON.stringify({ type }) : undefined,
        },
      );
      if (action === 'end' && res?.salaryDeductionTriggered) {
        setError(
          `Break ended (${res.durationMins ?? 0}m). Exceeded allowed limit by ${res.excessMins}m — added to attendance deficit for salary deduction.`,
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
        <button onClick={() => void handleCheckOut()} className="gfe-btn-secondary border-rose-300 text-rose-700 hover:bg-rose-50">
          <LogOut className="h-4 w-4" /> Check Out
        </button>
      </div>

      {/* Live Camera Check-In Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-bold text-gfe-navy">Image-Based Check-In</h3>
                <p className="text-xs text-slate-500">Capture a fresh photograph to verify your attendance.</p>
              </div>
              <button onClick={closeModal} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            {cameraError && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {cameraError}
              </div>
            )}

            {error && (
              <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}

            <div className="relative overflow-hidden rounded-xl bg-slate-900 aspect-video flex items-center justify-center mb-4">
              {capturedImage ? (
                <img src={capturedImage} alt="Captured check-in snapshot" className="h-full w-full object-cover" />
              ) : (
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="gfe-btn-secondary cursor-pointer text-xs">
                <Upload className="h-3.5 w-3.5" /> Upload Photo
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
                      <Camera className="h-3.5 w-3.5" /> {busy ? 'Checking In...' : 'Confirm Check In'}
                    </button>
                  </>
                ) : (
                  <button onClick={captureSnapshot} className="gfe-btn-primary text-xs">
                    <Camera className="h-3.5 w-3.5" /> Capture Photo
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="gfe-card overflow-hidden">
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
