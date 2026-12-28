'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Coffee,
  Home,
  Users,
  Wallet,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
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
  monthlySalaryLiability: string;
}

export default function DashboardPage() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<OverviewData>('/dashboard/overview')
      .then(setData)
      .catch((err) => setError((err as Error).message));
  }, []);

  const cards = [
    { label: 'Total Employees', value: data?.totalEmployees ?? '—', icon: Users, color: 'text-gfe-navy' },
    { label: 'Active Employees', value: data?.activeEmployees ?? '—', icon: CheckCircle2, color: 'text-emerald-600' },
    { label: 'Present Today', value: data?.present ?? '—', icon: CheckCircle2, color: 'text-teal-600' },
    { label: 'Absent Today', value: data?.absent ?? '—', icon: XCircle, color: 'text-rose-600' },
    { label: 'On Break / Lunch', value: data ? data.onBreak + data.onLunch : '—', icon: Coffee, color: 'text-amber-600' },
    { label: 'Working From Home', value: data?.wfhActive ?? '—', icon: Home, color: 'text-indigo-600' },
    { label: 'Network Issues', value: data?.networkIssues ?? '—', icon: WifiOff, color: 'text-orange-600' },
    { label: 'Attendance Deficit (m)', value: data?.totalDeficitMins ?? '—', icon: AlertTriangle, color: 'text-rose-600' },
    { label: 'Departments', value: data?.departments ?? '—', icon: Building2, color: 'text-gfe-navy' },
    { label: 'Pending WFH', value: data?.pendingWfhApprovals ?? '—', icon: CalendarClock, color: 'text-amber-600' },
    { label: 'Pending Leaves', value: data?.pendingLeaveApprovals ?? '—', icon: CalendarClock, color: 'text-blue-600' },
    { label: 'Monthly Payroll Liability', value: data ? `₹${data.monthlySalaryLiability}` : '—', icon: Wallet, color: 'text-emerald-700' },
  ];

  return (
    <ErpShell
      title="Executive Overview"
      subtitle="Guardian Financial Experts — Real-Time Workforce & Payroll Telemetry"
    >
      {error && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Live API notice: {error}. Ensure the NestJS API and PostgreSQL database are running.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="gfe-card p-5 flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {card.label}
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900">{card.value}</p>
              </div>
              <div className="rounded-lg bg-slate-100 p-2.5">
                <Icon className={`h-5 w-5 ${card.color}`} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="gfe-card p-6">
          <h2 className="text-sm font-bold text-gfe-navy">Governance & Policy Snapshot</h2>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
            <li className="flex justify-between border-b border-slate-100 pb-2">
              <span>Office Attendance Network</span>
              <span className="font-semibold text-slate-900">Airtel Fibre (Agent-Managed)</span>
            </li>
            <li className="flex justify-between border-b border-slate-100 pb-2">
              <span>Daily Deficit Carry-Forward</span>
              <span className="font-semibold text-emerald-700">Disabled (Strict Daily Isolation)</span>
            </li>
            <li className="flex justify-between border-b border-slate-100 pb-2">
              <span>Simultaneous Break Concurrency</span>
              <span className="font-semibold text-slate-900">Transactional DB Lock Enforced</span>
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
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3">
              <span className="text-sm text-slate-700">WFH Applications</span>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                {data?.pendingWfhApprovals ?? 0} pending
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3">
              <span className="text-sm text-slate-700">Leave Requests</span>
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                {data?.pendingLeaveApprovals ?? 0} pending
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3">
              <span className="text-sm text-slate-700">Payroll Runs Awaiting Approval</span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                {data?.pendingPayrollApprovals ?? 0} pending
              </span>
            </div>
          </div>
        </div>
      </div>
    </ErpShell>
  );
}
