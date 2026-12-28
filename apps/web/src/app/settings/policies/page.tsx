'use client';

import { useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch } from '@/lib/api';

interface Policy {
  id: string;
  name: string;
  versions: Array<{
    id: string;
    versionNumber: number;
    isActive: boolean;
    scheduledPresenceMins: number;
    requiredProductiveMins: number;
    maxSimultaneousBreaks: number;
    firstBreakEligibilityMins: number;
    minGapBetweenBreaksMins: number;
    changeReason?: string;
  }>;
}

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);

  useEffect(() => {
    apiFetch<Policy[]>('/policies').then(setPolicies).catch(() => {});
  }, []);

  return (
    <ErpShell title="Attendance Policies" subtitle="Versioned enterprise policies preserving historical calculation integrity">
      <div className="space-y-4">
        {policies.map((p) => (
          <div key={p.id} className="gfe-card p-6">
            <h2 className="text-base font-bold text-gfe-navy mb-3">{p.name}</h2>
            <div className="space-y-2">
              {p.versions.map((v) => (
                <div key={v.id} className="rounded-lg border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <span className="font-mono text-xs font-bold text-gfe-navy">v{v.versionNumber}</span>{' '}
                    {v.isActive && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">ACTIVE</span>}
                    <div className="mt-1 text-xs text-slate-600">
                      Presence: {v.scheduledPresenceMins}m · Productive: {v.requiredProductiveMins}m · Max simultaneous breaks: {v.maxSimultaneousBreaks} · First break after: {v.firstBreakEligibilityMins}m
                    </div>
                  </div>
                  <div className="text-xs text-slate-500">{v.changeReason || 'Baseline'}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ErpShell>
  );
}
