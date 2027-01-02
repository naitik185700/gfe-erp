'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coffee,
  Home,
  User,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  computeElapsedSeconds,
  computeRemainingSeconds,
  computeServerOffsetMs,
  formatDurationHms,
  formatIstDate,
  formatIstTime,
  getSyncedNowMs,
} from '@/lib/timers';

interface WorkspaceData {
  serverNow: string;
  hasEmployeeProfile: boolean;
  isExempt?: boolean;
  employee?: {
    fullName: string;
    employeeCode: string;
    designation: string;
    shiftStart: string;
    shiftEnd: string;
  };
  today?: {
    state: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    expectedCheckOutAt: string;
    totalBreakMinsToday: number;
    breaksTakenCount: number;
    isHalfDay: boolean;
    usedRelaxation: boolean;
    lateArrivalMins: number;
  };
  activeBreak?: {
    id: string;
    type: string;
    startedAt: string;
    limitMins: number;
  } | null;
  nextEligibleBreak?: string;
  monthly?: {
    presentDays: number;
    halfDays: number;
    graceDays: number;
    totalProductiveMins: number;
  };
  recentLeaves?: Array<{
    id: string;
    startDate: string;
    endDate: string;
    status: string;
    leaveType: { name: string };
  }>;
  recentWfh?: Array<{
    id: string;
    wfhDate: string;
    status: string;
    reason: string;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    isRead: boolean;
    createdAt: string;
  }>;
}

const STATE_STYLE: Record<string, { label: string; cls: string }> = {
  WORKING: { label: 'Working', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  WFH: { label: 'Working From Home', cls: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  ON_BREAK: { label: 'On Break', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  ON_LUNCH: { label: 'On Lunch', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  CHECKED_OUT: { label: 'Checked Out', cls: 'bg-slate-200 text-slate-700 border-slate-300' },
  NOT_CHECKED_IN: { label: 'Not Checked In', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  NETWORK_UNKNOWN: { label: 'Location Exception', cls: 'bg-orange-100 text-orange-800 border-orange-200' },
  PENDING_DISCONNECT: { label: 'Location Exception', cls: 'bg-orange-100 text-orange-800 border-orange-200' },
};

const BREAK_LABEL: Record<string, string> = {
  SHORT_BREAK_1: 'Morning Break',
  SHORT_BREAK_2: 'Afternoon Break',
  LUNCH: 'Lunch Break',
  MISCELLANEOUS: 'Washroom / Misc Break',
  AUTO_DISCONNECT: 'GPS Interrupted Break',
};

export function EmployeeWorkspaceCard() {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [tick, setTick] = useState<number>(0);
  const serverOffsetRef = useRef<number>(0);

  const load = () => {
    apiFetch<WorkspaceData>('/attendance/my-workspace')
      .then((res) => {
        serverOffsetRef.current = computeServerOffsetMs(res.serverNow);
        setData(res);
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
    const syncTimer = setInterval(load, 30_000);
    return () => clearInterval(syncTimer);
  }, []);

  // Single 1s interval (immune to browser tab inactivity because elapsed time is derived from serverOffsetMs)
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  if (!data || !data.hasEmployeeProfile || !data.today) {
    return null;
  }

  void tick;
  const syncedNowMs = getSyncedNowMs(serverOffsetRef.current);
  const workSecs = computeElapsedSeconds(
    data.today.checkInAt,
    syncedNowMs,
    data.today.checkOutAt,
  );
  const breakRemainingSecs = data.activeBreak
    ? computeRemainingSeconds(data.activeBreak.startedAt, data.activeBreak.limitMins, syncedNowMs)
    : 0;
  const breakElapsedSecs = data.activeBreak
    ? computeElapsedSeconds(data.activeBreak.startedAt, syncedNowMs)
    : 0;
  const breakOverdue = Boolean(
    data.activeBreak && breakElapsedSecs >= data.activeBreak.limitMins * 60,
  );

  const stateMeta = STATE_STYLE[data.today.state] || {
    label: data.today.state,
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  const prodHours = data.monthly ? (data.monthly.totalProductiveMins / 60).toFixed(1) : '0.0';

  return (
    <div className="mb-6 space-y-4">
      <div className="gfe-card overflow-hidden border-t-4 border-t-gfe-gold">
        <div className="p-5 flex flex-wrap items-start justify-between gap-4">
          {/* Identity & Status */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-gfe-navy">
                Welcome, {data.employee?.fullName}
              </h2>
              <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stateMeta.cls}`}>
                <CheckCircle2 className="h-3 w-3" /> {stateMeta.label}
              </span>
              {data.today.isHalfDay && (
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                  HALF DAY
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {data.employee?.employeeCode} • {data.employee?.designation} • Shift {data.employee?.shiftStart} – {data.employee?.shiftEnd} IST
            </p>
          </div>

          {/* Live Working Timer */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-2xl bg-gradient-to-br from-[#08172c] to-[#132d52] text-white px-5 py-3 text-center min-w-[158px] shadow-[0_6px_20px_rgba(11,31,58,0.22)] ring-1 ring-gfe-gold/30">
              <div className="text-[10px] uppercase tracking-[0.14em] text-gfe-gold font-semibold">
                {data.today.checkOutAt ? 'Shift Worked' : 'Live Working Time'}
              </div>
              <div className="font-mono text-2xl font-bold tracking-wider tabular-nums mt-0.5">
                {formatDurationHms(workSecs)}
              </div>
            </div>

            {data.activeBreak && (
              <div
                className={`rounded-xl px-4 py-2.5 text-center min-w-[140px] border ${
                  breakOverdue
                    ? 'bg-rose-600 text-white border-rose-700'
                    : 'bg-amber-50 text-amber-900 border-amber-200'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider font-semibold">
                  {BREAK_LABEL[data.activeBreak.type] || data.activeBreak.type}
                </div>
                <div className="font-mono text-xl font-bold tabular-nums">
                  {breakOverdue
                    ? `+${formatDurationHms(breakElapsedSecs - data.activeBreak.limitMins * 60)}`
                    : formatDurationHms(breakRemainingSecs)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Today Meta Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border-t border-slate-200 text-xs">
          <div className="bg-white p-3.5">
            <div className="text-slate-500 flex items-center gap-1"><Clock className="h-3 w-3" /> Check In</div>
            <div className="font-bold text-slate-900 mt-0.5">{formatIstTime(data.today.checkInAt)}</div>
          </div>
          <div className="bg-white p-3.5">
            <div className="text-slate-500 flex items-center gap-1"><Clock className="h-3 w-3" /> Expected Check Out</div>
            <div className="font-bold text-slate-900 mt-0.5">{formatIstTime(data.today.expectedCheckOutAt)}</div>
          </div>
          <div className="bg-white p-3.5">
            <div className="text-slate-500 flex items-center gap-1"><Coffee className="h-3 w-3" /> Breaks Today</div>
            <div className="font-bold text-slate-900 mt-0.5">
              {data.today.breaksTakenCount} ({data.today.totalBreakMinsToday}m)
            </div>
          </div>
          <div className="bg-white p-3.5">
            <div className="text-slate-500">Monthly Summary</div>
            <div className="font-bold text-slate-900 mt-0.5">
              {data.monthly?.presentDays ?? 0}d • {prodHours}h
            </div>
          </div>
        </div>

        {/* Next Break & Quick Actions */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-600">
            <strong className="text-gfe-navy">Next Eligible Break:</strong> {data.nextEligibleBreak}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/attendance" className="gfe-btn-primary py-1.5 px-3 text-xs">
              <Clock className="h-3.5 w-3.5" /> Attendance
            </Link>
            <Link href="/wfh" className="gfe-btn-secondary py-1.5 px-3 text-xs">
              <Home className="h-3.5 w-3.5" /> WFH
            </Link>
            <Link href="/leave" className="gfe-btn-secondary py-1.5 px-3 text-xs">
              <CalendarClock className="h-3.5 w-3.5" /> Leave
            </Link>
            <Link href="/profile" className="gfe-btn-secondary py-1.5 px-3 text-xs">
              <User className="h-3.5 w-3.5" /> My Profile
            </Link>
          </div>
        </div>
      </div>

      {/* Compact Recent Requests + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="gfe-card p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold text-gfe-navy">Recent Leave &amp; WFH Status</h3>
            <Link href="/profile" className="text-[11px] font-semibold text-blue-600 hover:underline">
              View all →
            </Link>
          </div>
          {(data.recentLeaves?.length ?? 0) === 0 && (data.recentWfh?.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-400">No recent leave or WFH requests.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {(data.recentLeaves ?? []).map((l) => (
                <div key={l.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span>{l.leaveType.name} • {formatIstDate(l.startDate)}</span>
                  <span className="font-bold text-slate-700">{l.status}</span>
                </div>
              ))}
              {(data.recentWfh ?? []).map((w) => (
                <div key={w.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span>WFH • {formatIstDate(w.wfhDate)}</span>
                  <span className="font-bold text-slate-700">{w.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="gfe-card p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold text-gfe-navy flex items-center gap-1.5">
              <Bell className="h-3.5 w-3.5 text-gfe-gold" /> Recent Notifications
            </h3>
            <Link href="/announcements" className="text-[11px] font-semibold text-blue-600 hover:underline">
              Announcements →
            </Link>
          </div>
          {data.notifications.length === 0 ? (
            <p className="text-xs text-slate-400">You&apos;re all caught up.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {data.notifications.slice(0, 3).map((n) => (
                <div key={n.id} className={`rounded-lg px-3 py-2 ${n.isRead ? 'bg-slate-50' : 'bg-blue-50/60'}`}>
                  <div className="font-semibold text-slate-800 truncate">{n.title}</div>
                  <div className="text-slate-500 truncate">{n.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
