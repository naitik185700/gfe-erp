'use client';

import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface ActivitySummary {
  privacyNotice: string;
  apps: Array<{ appName: string; durationSecs: number; isApproved: boolean }>;
}

export default function ActivityPage() {
  const [data, setData] = useState<ActivitySummary | null>(null);

  useEffect(() => {
    apiFetch<ActivitySummary>('/activity/summary').then(setData).catch(() => {});
  }, []);

  return (
    <ErpShell title="Activity Monitoring" subtitle="Transparent, privacy-first work & idle state summaries">
      <div className="mb-6 rounded-xl border border-teal-200 bg-teal-50 p-4 flex items-start gap-3">
        <ShieldAlert className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
        <p className="text-xs text-teal-900">
          {data?.privacyNotice ||
            'Monitoring tracks only aggregate work/idle state and approved app category durations. No keystrokes, typed text, clipboard, prompts, or continuous screenshots are ever captured.'}
        </p>
      </div>

      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Application</th>
              <th className="px-4 py-3">Approved</th>
              <th className="px-4 py-3">Duration (mins)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.apps ?? []).map((app) => (
              <tr key={app.appName}>
                <td className="px-4 py-3 font-medium">{app.appName}</td>
                <td className="px-4 py-3">{app.isApproved ? 'Yes' : 'Unapproved'}</td>
                <td className="px-4 py-3">{Math.round(app.durationSecs / 60)}</td>
              </tr>
            ))}
            {(!data || data.apps.length === 0) && (
              <tr>
                <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                  No activity summaries recorded today.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
