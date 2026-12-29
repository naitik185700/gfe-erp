'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

interface PolicyVersion {
  id: string;
  versionNumber: number;
  isActive: boolean;
  requireOfficeWifi: boolean;
  requireCheckInImage: boolean;
  scheduledPresenceMins: number;
  requiredProductiveMins: number;
  maxSimultaneousBreaks: number;
  firstBreakEligibilityMins: number;
  minGapBetweenBreaksMins: number;
  idleThresholdMins: number;
  activityMonitoringEnabled: boolean;
  changeReason?: string;
}

interface Policy {
  id: string;
  name: string;
  versions: PolicyVersion[];
}

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [selectedPolicyId, setSelectedPolicyId] = useState('');
  const [form, setForm] = useState({
    scheduledPresenceMins: '480',
    requiredProductiveMins: '435',
    maxSimultaneousBreaks: '2',
    firstBreakEligibilityMins: '90',
    minGapBetweenBreaksMins: '60',
    idleThresholdMins: '15',
    requireOfficeWifi: true,
    requireCheckInImage: true,
    activityMonitoringEnabled: false,
    changeReason: '',
  });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const canManage = hasPermission(getStoredUser(), 'policies.manage');

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Policy[]>('/policies');
      setPolicies(data);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateVersion = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPolicyId) return;
    setMsg('');
    setError('');
    try {
      await apiFetch(`/policies/${selectedPolicyId}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          scheduledPresenceMins: Number(form.scheduledPresenceMins),
          requiredProductiveMins: Number(form.requiredProductiveMins),
          maxSimultaneousBreaks: Number(form.maxSimultaneousBreaks),
          firstBreakEligibilityMins: Number(form.firstBreakEligibilityMins),
          minGapBetweenBreaksMins: Number(form.minGapBetweenBreaksMins),
          idleThresholdMins: Number(form.idleThresholdMins),
          requireOfficeWifi: form.requireOfficeWifi,
          requireCheckInImage: form.requireCheckInImage,
          activityMonitoringEnabled: form.activityMonitoringEnabled,
          changeReason: form.changeReason.trim(),
        }),
      });
      setMsg('New immutable policy version created and activated.');
      setSelectedPolicyId('');
      setForm({ ...form, changeReason: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ErpShell title="Attendance Policies" subtitle="Versioned enterprise policies preserving historical calculation integrity">
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</div>}
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

      <div className="space-y-4">
        {policies.map((p) => (
          <div key={p.id} className="gfe-card p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-gfe-navy">{p.name}</h2>
              {canManage && (
                <button
                  onClick={() => {
                    const active = p.versions.find((v) => v.isActive) || p.versions[0];
                    setSelectedPolicyId(p.id);
                    if (active) {
                      setForm({
                        scheduledPresenceMins: String(active.scheduledPresenceMins),
                        requiredProductiveMins: String(active.requiredProductiveMins),
                        maxSimultaneousBreaks: String(active.maxSimultaneousBreaks),
                        firstBreakEligibilityMins: String(active.firstBreakEligibilityMins),
                        minGapBetweenBreaksMins: String(active.minGapBetweenBreaksMins),
                        idleThresholdMins: String(active.idleThresholdMins),
                        requireOfficeWifi: active.requireOfficeWifi,
                        requireCheckInImage: active.requireCheckInImage,
                        activityMonitoringEnabled: active.activityMonitoringEnabled,
                        changeReason: '',
                      });
                    }
                  }}
                  className="gfe-btn-primary text-xs"
                >
                  Create New Version
                </button>
              )}
            </div>
            <div className="space-y-2">
              {p.versions.map((v) => (
                <div key={v.id} className="rounded-lg border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <span className="font-mono text-xs font-bold text-gfe-navy">v{v.versionNumber}</span>{' '}
                    {v.isActive && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">ACTIVE</span>}
                    <div className="mt-1 text-xs text-slate-600">
                      Presence: {v.scheduledPresenceMins}m · Productive: {v.requiredProductiveMins}m · Max simultaneous breaks: {v.maxSimultaneousBreaks} · First break after: {v.firstBreakEligibilityMins}m · Gap: {v.minGapBetweenBreaksMins}m · Idle: {v.idleThresholdMins}m
                    </div>
                  </div>
                  <div className="text-xs text-slate-500">{v.changeReason || 'Baseline'}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {selectedPolicyId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleCreateVersion} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-gfe-navy">Publish New Policy Version</h3>
            <p className="text-xs text-slate-500">Historical attendance sessions and payroll runs remain locked to their original version.</p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label>Presence (mins)<input className="gfe-input w-full mt-1" type="number" value={form.scheduledPresenceMins} onChange={(e) => setForm({ ...form, scheduledPresenceMins: e.target.value })} /></label>
              <label>Productive (mins)<input className="gfe-input w-full mt-1" type="number" value={form.requiredProductiveMins} onChange={(e) => setForm({ ...form, requiredProductiveMins: e.target.value })} /></label>
              <label>Max Simultaneous Breaks<input className="gfe-input w-full mt-1" type="number" value={form.maxSimultaneousBreaks} onChange={(e) => setForm({ ...form, maxSimultaneousBreaks: e.target.value })} /></label>
              <label>First Break After (mins)<input className="gfe-input w-full mt-1" type="number" value={form.firstBreakEligibilityMins} onChange={(e) => setForm({ ...form, firstBreakEligibilityMins: e.target.value })} /></label>
              <label>Min Gap Between Breaks (mins)<input className="gfe-input w-full mt-1" type="number" value={form.minGapBetweenBreaksMins} onChange={(e) => setForm({ ...form, minGapBetweenBreaksMins: e.target.value })} /></label>
              <label>Idle Threshold (mins)<input className="gfe-input w-full mt-1" type="number" value={form.idleThresholdMins} onChange={(e) => setForm({ ...form, idleThresholdMins: e.target.value })} /></label>
            </div>
            <div className="flex flex-wrap gap-4 text-xs pt-1">
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.requireOfficeWifi} onChange={(e) => setForm({ ...form, requireOfficeWifi: e.target.checked })} /> Require Office Wi-Fi</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.requireCheckInImage} onChange={(e) => setForm({ ...form, requireCheckInImage: e.target.checked })} /> Require Check-In Image</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.activityMonitoringEnabled} onChange={(e) => setForm({ ...form, activityMonitoringEnabled: e.target.checked })} /> Activity Monitoring</label>
            </div>
            <textarea className="gfe-input w-full text-xs" placeholder="Mandatory change reason..." value={form.changeReason} onChange={(e) => setForm({ ...form, changeReason: e.target.value })} required />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedPolicyId('')} className="rounded-lg border px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" className="gfe-btn-primary text-xs">Publish Version</button>
            </div>
          </form>
        </div>
      )}
    </ErpShell>
  );
}
