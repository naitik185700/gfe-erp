'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Coffee,
  Home,
  RefreshCw,
  Users,
  Wallet,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { EmployeeWorkspaceCard } from '@/components/EmployeeWorkspaceCard';
import { apiFetch } from '@/lib/api';

interface OverviewData {
  totalEmployees: number;
  activeEmployees: number;
  departments: number;
  present: number;
  absent: number;
  onBreak: number;
  onLunch: number;
  activeBreaks: number;
  wfhActive: number;
  networkIssues: number;
  totalDeficitMins: number;
  pendingWfhApprovals: number;
  pendingLeaveApprovals: number;
  pendingPayrollApprovals: number;
  lateGraceAlertsCount?: number;
  monthlySalaryLiability: string;
}

interface DetailPayload {
  type: string;
  title: string;
  rows: Array<{
    id: string;
    code: string;
    name: string;
    department: string;
    badge: string;
    extra: string;
    count?: number;
    totalLateMins?: number;
    exceeded?: boolean;
    dates?: Array<{ date: string; mins: number }>;
  }>;
}

const BREAK_TYPE_LABEL: Record<string, string> = {
  SHORT_BREAK_1: 'Morning Break (15m)',
  SHORT_BREAK_2: 'Afternoon Break (15m)',
  LUNCH: 'Lunch Break (45m)',
  MISCELLANEOUS: 'Washroom / Misc (7m)',
  AUTO_DISCONNECT: 'GPS Off Auto Break',
  EMERGENCY: 'Emergency Break',
};

const BADGE_STYLE: Record<string, string> = {
  SHORT_BREAK_1: 'bg-amber-100 text-amber-800',
  SHORT_BREAK_2: 'bg-orange-100 text-orange-800',
  LUNCH: 'bg-blue-100 text-blue-800',
  MISCELLANEOUS: 'bg-purple-100 text-purple-800',
  AUTO_DISCONNECT: 'bg-rose-100 text-rose-800',
  'HALF DAY': 'bg-rose-100 text-rose-800',
  'NOT CHECKED IN': 'bg-slate-200 text-slate-700',
  WORKING: 'bg-emerald-100 text-emerald-800',
  WFH: 'bg-indigo-100 text-indigo-800',
  ACTIVE: 'bg-emerald-100 text-emerald-800',
};

export default function DashboardPage() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [liveBreaks, setLiveBreaks] = useState<DetailPayload['rows']>([]);
  const [lateGraceRows, setLateGraceRows] = useState<DetailPayload['rows']>([]);
  const [canViewLateGrace, setCanViewLateGrace] = useState(false);

  const loadDashboard = () => {
    apiFetch<OverviewData>('/dashboard/overview')
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((err) => setError((err as Error).message));
    apiFetch<DetailPayload>('/dashboard/details?type=onBreak')
      .then((res) => setLiveBreaks(res.rows))
      .catch(() => {});
    apiFetch<DetailPayload>('/dashboard/details?type=lateGrace')
      .then((res) => {
        setLateGraceRows(res.rows);
        setCanViewLateGrace(true);
      })
      .catch(() => {
        setCanViewLateGrace(false);
      });
  };

  useEffect(() => {
    loadDashboard();
    const timer = setInterval(loadDashboard, 15_000);
    return () => clearInterval(timer);
  }, []);

  const openDetail = async (type: string) => {
    setDetailLoading(true);
    setDetail({ type, title: 'Loading...', rows: [] });
    try {
      const res = await apiFetch<DetailPayload>(`/dashboard/details?type=${type}`);
      setDetail(res);
    } catch (e) {
      setError((e as Error).message);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const cards: Array<{
    label: string;
    value: string | number;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
    detailType?: string;
    href?: string;
  }> = [
    { label: 'Total Employees', value: data?.totalEmployees ?? '—', icon: Users, color: 'text-gfe-navy', detailType: 'total' },
    { label: 'Active Employees', value: data?.activeEmployees ?? '—', icon: CheckCircle2, color: 'text-emerald-600', detailType: 'active' },
    { label: 'Present Today', value: data?.present ?? '—', icon: CheckCircle2, color: 'text-teal-600', detailType: 'present' },
    { label: 'Absent Today', value: data?.absent ?? '—', icon: XCircle, color: 'text-rose-600', detailType: 'absent' },
    { label: 'On Break / Lunch', value: data ? data.onBreak + data.onLunch : '—', icon: Coffee, color: 'text-amber-600', detailType: 'onBreak' },
    { label: 'Working From Home', value: data?.wfhActive ?? '—', icon: Home, color: 'text-indigo-600', detailType: 'wfh' },
    { label: 'GPS / Network Issues', value: data?.networkIssues ?? '—', icon: WifiOff, color: 'text-orange-600', detailType: 'networkIssues' },
    { label: 'Attendance Deficit (m)', value: data?.totalDeficitMins ?? '—', icon: AlertTriangle, color: 'text-rose-600', detailType: 'deficit' },
    ...(canViewLateGrace
      ? [{ label: 'Late Grace Alerts (>2x)', value: data?.lateGraceAlertsCount ?? 0, icon: AlertTriangle, color: 'text-rose-600', detailType: 'lateGrace' }]
      : []),
    { label: 'Departments', value: data?.departments ?? '—', icon: Building2, color: 'text-gfe-navy', href: '/departments' },
    { label: 'Pending WFH', value: data?.pendingWfhApprovals ?? '—', icon: CalendarClock, color: 'text-amber-600', href: '/wfh' },
    { label: 'Pending Leaves', value: data?.pendingLeaveApprovals ?? '—', icon: CalendarClock, color: 'text-blue-600', href: '/leave' },
    { label: 'Payroll Runs', value: data?.pendingPayrollApprovals ?? '—', icon: Wallet, color: 'text-emerald-700', href: '/payroll' },
  ];

  return (
    <ErpShell
      title="Executive Overview"
      subtitle="Guardian Financial Experts — Click any card to view live employee breakdown"
    >
      {error && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Live API notice: {error}.
        </div>
      )}

      <EmployeeWorkspaceCard />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-medium text-slate-500">
          Auto-refreshes every 15s • Timezone: <strong className="text-slate-700">Asia/Kolkata (IST)</strong>
        </div>
        <button
          type="button"
          onClick={loadDashboard}
          className="gfe-btn-secondary text-xs py-1.5 px-3"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Now
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          const inner = (
            <div className="gfe-card p-5 flex items-start justify-between cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:border-gfe-gold/60 hover:shadow-[0_8px_24px_rgba(11,31,58,0.08)] h-full group">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {card.label}
                </p>
                <p className="mt-2.5 text-3xl font-bold tracking-tight tabular-nums text-slate-900">
                  {card.value}
                </p>
                <p className="mt-2 text-[11px] font-semibold text-gfe-navy/70 dark:text-gfe-gold/90 group-hover:text-blue-600 inline-flex items-center gap-0.5 transition">
                  View details <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                </p>
              </div>
              <div className="rounded-xl bg-slate-100/90 dark:bg-[#132540] p-3 ring-1 ring-slate-200/60 dark:ring-[#1e3250]">
                <Icon className={`h-5 w-5 ${card.color}`} />
              </div>
            </div>
          );

          if (card.href) {
            return (
              <Link key={card.label} href={card.href} className="block">
                {inner}
              </Link>
            );
          }

          return (
            <button
              key={card.label}
              type="button"
              onClick={() => card.detailType && void openDetail(card.detailType)}
              className="text-left w-full"
            >
              {inner}
            </button>
          );
        })}
      </div>

      {/* Late Grace Time Report (HR & Super Admin Only) */}
      {canViewLateGrace && (
        <div className="mt-6 gfe-card p-6 border-l-4 border-l-rose-500">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <h2 className="text-sm font-bold text-gfe-navy">
                Late Grace Time Tracking — This Month ({lateGraceRows.filter((r) => r.exceeded).length} alert{lateGraceRows.filter((r) => r.exceeded).length === 1 ? '' : 's'} &gt;2x)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void openDetail('lateGrace')}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Open Full Report →
            </button>
          </div>
          {lateGraceRows.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">No employees have used late grace time this month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Employee</th>
                    <th className="px-3 py-2">Department</th>
                    <th className="px-3 py-2">Times Used</th>
                    <th className="px-3 py-2">Total Late (m)</th>
                    <th className="px-3 py-2">Dates & Minutes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lateGraceRows.map((r) => (
                    <tr key={r.id} className={r.exceeded ? 'bg-rose-50/70' : ''}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {r.name} <span className="font-mono font-normal text-slate-400">({r.code})</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{r.department}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            r.exceeded ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {r.exceeded ? `ALERT (${r.count}x)` : `${r.count}x`}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-800">{r.totalLateMins ?? 0}m</td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {r.dates && r.dates.length > 0
                          ? r.dates.map((d) => `${d.date} (${d.mins}m)`).join(', ')
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Live Employees On Break / Lunch Section */}
      <div className="mt-6 gfe-card p-6">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Coffee className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-bold text-gfe-navy">
              Live Breaks & Lunch ({liveBreaks.length})
            </h2>
          </div>
          <Link href="/breaks" className="text-xs font-semibold text-blue-600 hover:underline">
            Open Break Management →
          </Link>
        </div>
        {liveBreaks.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">No employees are currently on break or lunch.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {liveBreaks.map((b) => (
              <div key={b.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-semibold text-slate-900">{b.name}</span>{' '}
                  <span className="font-mono text-xs text-slate-400">({b.code})</span>
                  <div className="text-xs text-slate-500">
                    {b.department} • {b.extra}
                  </div>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${BADGE_STYLE[b.badge] || 'bg-slate-100 text-slate-700'}`}>
                  {BREAK_TYPE_LABEL[b.badge] || b.badge}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="gfe-card p-6">
          <h2 className="text-sm font-bold text-gfe-navy">Governance & Policy Snapshot</h2>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
            <li className="flex justify-between border-b border-slate-100 pb-2">
              <span>Office Verification Mode</span>
              <Link href="/network" className="font-semibold text-emerald-700 hover:underline">
                GPS Geofencing (View / Edit)
              </Link>
            </li>
            <li className="flex justify-between border-b border-slate-100 pb-2">
              <span>Standard Shift (Mon–Sat)</span>
              <span className="font-semibold text-slate-900">10:30 AM – 6:00 PM IST</span>
            </li>
            <li className="flex justify-between border-b border-slate-100 pb-2">
              <span>Daily Deficit Carry-Forward</span>
              <span className="font-semibold text-emerald-700">Disabled (Strict Daily Isolation)</span>
            </li>
            <li className="flex justify-between">
              <span>Payroll Arithmetic</span>
              <span className="font-semibold text-slate-900">Decimal-Safe (PostgreSQL NUMERIC)</span>
            </li>
          </ul>
        </div>

        <div className="gfe-card p-6">
          <h2 className="text-sm font-bold text-gfe-navy">Pending Approvals Queue</h2>
          <div className="mt-4 space-y-3">
            <Link href="/wfh" className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 hover:bg-slate-100 transition">
              <span className="text-sm font-medium text-slate-700">WFH Applications</span>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                {data?.pendingWfhApprovals ?? 0} pending →
              </span>
            </Link>
            <Link href="/leave" className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 hover:bg-slate-100 transition">
              <span className="text-sm font-medium text-slate-700">Leave Requests</span>
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                {data?.pendingLeaveApprovals ?? 0} pending →
              </span>
            </Link>
            <Link href="/payroll" className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 hover:bg-slate-100 transition">
              <span className="text-sm font-medium text-slate-700">Payroll Runs Awaiting Approval</span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                {data?.pendingPayrollApprovals ?? 0} pending →
              </span>
            </Link>
          </div>
        </div>
      </div>

      {/* Interactive Drill-Down Modal */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div>
                <h3 className="text-base font-bold text-gfe-navy">{detail.title}</h3>
                <p className="text-xs text-slate-500">{detailLoading ? 'Fetching live data...' : `${detail.rows.length} employee(s)`}</p>
              </div>
              <button onClick={() => setDetail(null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
              {!detailLoading && detail.rows.length === 0 && (
                <div className="py-10 text-center text-sm text-slate-400">No employees match this category right now.</div>
              )}
              {detail.rows.map((r) => (
                <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {r.name} <span className="font-mono text-xs font-normal text-slate-400">({r.code})</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {r.department} • {r.extra}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      r.badge.startsWith('ALERT')
                        ? 'bg-rose-100 text-rose-700'
                        : BADGE_STYLE[r.badge] || 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {BREAK_TYPE_LABEL[r.badge] || r.badge}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
