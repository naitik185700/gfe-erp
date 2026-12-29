'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ErpShell } from '@/components/ErpShell';
import { apiFetch, getStoredUser, hasPermission } from '@/lib/api';

interface Department {
  id: string;
  code: string;
  name: string;
  isActive?: boolean;
}

interface Team {
  id: string;
  code: string;
  name: string;
  departmentId: string;
  isActive?: boolean;
}

interface Office {
  id: string;
  code: string;
  name: string;
  isActive?: boolean;
}

interface ShiftSchedule {
  id: string;
  name: string;
  officeStartTime?: string;
  officeEndTime?: string;
}

interface EmployeeDevice {
  id: string;
  deviceName: string;
  deviceFingerprint: string;
  macAddress?: string | null;
  platform?: string | null;
  isAuthorized: boolean;
  revokedAt?: string | null;
}

interface Employee {
  id: string;
  userId?: string | null;
  employeeCode: string;
  fullName: string;
  officialEmail: string;
  mobileNumber?: string | null;
  designation?: string | null;
  status: string;
  employmentType: string;
  joiningDate: string;
  departmentId?: string | null;
  teamId?: string | null;
  officeId?: string | null;
  shiftScheduleId?: string | null;
  monthlySalary?: number | null;
  department?: { id: string; code: string; name: string } | null;
  team?: { id: string; code: string; name: string } | null;
  office?: { id: string; code: string; name: string } | null;
  shiftSchedule?: { id: string; name: string; officeStartTime?: string; officeEndTime?: string } | null;
  managerRelations?: Array<{ manager: { id: string; fullName: string; employeeCode: string } }>;
  devices?: EmployeeDevice[];
  transferHistory?: Array<{
    id: string;
    fromDepartmentId?: string | null;
    toDepartmentId?: string | null;
    fromDesignation?: string | null;
    toDesignation?: string | null;
    reason?: string | null;
    effectiveDate: string;
  }>;
  leaveBalances?: Array<{
    id: string;
    allocated: string;
    used: string;
    pending: string;
    leaveType: { code: string; name: string };
  }>;
  attendanceSessions?: Array<{
    id: string;
    workDate: string;
    state: string;
    productiveMins: number;
    deficitMins: number;
    overtimeMins: number;
  }>;
  payrollEntries?: Array<{
    id: string;
    periodYear: number;
    periodMonth: number;
    grossEarnings: string;
    totalDeductions: string;
    netPayable: string;
    status: string;
  }>;
  auditLogs?: Array<{
    id: string;
    actorEmail?: string | null;
    action: string;
    reason?: string | null;
    createdAt: string;
  }>;
  canEdit?: boolean;
  canDelete?: boolean;
}

const INITIAL_FORM = {
  fullName: '',
  officialEmail: '',
  mobileNumber: '',
  designation: '',
  joiningDate: new Date().toISOString().slice(0, 10),
  departmentId: '',
  teamId: '',
  officeId: '',
  shiftScheduleId: '',
  reportingManagerId: '',
  employmentType: 'FULL_TIME',
  createLoginAccount: false,
  initialPassword: '',
  monthlySalary: '',
};

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700',
  PROBATION: 'bg-blue-50 text-blue-700',
  NOTICE_PERIOD: 'bg-amber-50 text-amber-700',
  ON_LEAVE: 'bg-indigo-50 text-indigo-700',
  SUSPENDED: 'bg-orange-50 text-orange-700',
  RESIGNED: 'bg-slate-100 text-slate-600',
  TERMINATED: 'bg-rose-50 text-rose-700',
};

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [offices, setOffices] = useState<Office[]>([]);
  const [shiftSchedules, setShiftSchedules] = useState<ShiftSchedule[]>([]);

  const [form, setForm] = useState(INITIAL_FORM);
  const [search, setSearch] = useState('');
  const [filterDeptId, setFilterDeptId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Profile / Edit / Transfer / Offboard modals
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [editEmp, setEditEmp] = useState<Employee | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    mobileNumber: '',
    designation: '',
    employmentType: 'FULL_TIME',
    status: 'ACTIVE',
    departmentId: '',
    teamId: '',
    officeId: '',
    shiftScheduleId: '',
    reportingManagerId: '',
    monthlySalary: '',
  });
  const [transferEmp, setTransferEmp] = useState<Employee | null>(null);
  const [transferForm, setTransferForm] = useState({
    toDepartmentId: '',
    toTeamId: '',
    toDesignation: '',
    effectiveDate: new Date().toISOString().slice(0, 10),
    reason: '',
  });
  const [offboardEmp, setOffboardEmp] = useState<Employee | null>(null);
  const [offboardForm, setOffboardForm] = useState({
    status: 'RESIGNED',
    exitDate: new Date().toISOString().slice(0, 10),
    reason: '',
  });
  const [deviceForm, setDeviceForm] = useState({
    deviceName: '',
    deviceFingerprint: '',
    macAddress: '',
    platform: 'Windows',
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [loginCreating, setLoginCreating] = useState(false);

  const currentUser = getStoredUser();
  const canManageDevices = hasPermission(currentUser, 'devices.manage');
  const canCreate = hasPermission(currentUser, 'employees.create');
  const canTransfer = hasPermission(currentUser, 'employees.transfer');

  const loadMetadata = useCallback(async () => {
    const [deptRes, teamRes, officeRes, shiftRes] = await Promise.allSettled([
      apiFetch<Department[]>('/departments'),
      apiFetch<Team[]>('/teams'),
      apiFetch<Office[]>('/offices'),
      apiFetch<ShiftSchedule[]>('/shift-schedules'),
    ]);
    if (deptRes.status === 'fulfilled') setDepartments(deptRes.value.filter((d) => d.isActive !== false));
    if (teamRes.status === 'fulfilled') setTeams(teamRes.value.filter((t) => t.isActive !== false));
    if (officeRes.status === 'fulfilled') setOffices(officeRes.value.filter((o) => o.isActive !== false));
    if (shiftRes.status === 'fulfilled') setShiftSchedules(shiftRes.value);
  }, []);

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterDeptId) params.set('departmentId', filterDeptId);
      if (filterStatus) params.set('status', filterStatus);
      if (search.trim()) params.set('search', search.trim());
      const query = params.toString() ? `?${params.toString()}` : '';
      const data = await apiFetch<Employee[]>(`/employees${query}`);
      setEmployees(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [filterDeptId, filterStatus, search]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  const openProfile = async (id: string) => {
    setProfileLoading(true);
    setError('');
    try {
      const data = await apiFetch<Employee>(`/employees/${id}`);
      setSelectedEmp(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProfileLoading(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (form.createLoginAccount && form.initialPassword.length < 8) {
      setError('Initial password must be at least 8 characters when creating a login account.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/employees', {
        method: 'POST',
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          officialEmail: form.officialEmail.trim(),
          mobileNumber: form.mobileNumber.trim() || undefined,
          designation: form.designation.trim() || undefined,
          joiningDate: form.joiningDate,
          departmentId: form.departmentId || undefined,
          teamId: form.teamId || undefined,
          officeId: form.officeId || undefined,
          shiftScheduleId: form.shiftScheduleId || undefined,
          reportingManagerId: form.reportingManagerId || undefined,
          employmentType: form.employmentType,
          createLoginAccount: form.createLoginAccount,
          initialPassword: form.createLoginAccount ? form.initialPassword : undefined,
          monthlySalary: form.monthlySalary !== '' ? Number(form.monthlySalary) : undefined,
        }),
      });
      setMsg('Employee onboarded successfully.');
      setForm(INITIAL_FORM);
      await loadEmployees();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (emp: Employee) => {
    setEditEmp(emp);
    setEditForm({
      fullName: emp.fullName,
      mobileNumber: emp.mobileNumber || '',
      designation: emp.designation || '',
      employmentType: emp.employmentType || 'FULL_TIME',
      status: emp.status,
      departmentId: emp.departmentId || '',
      teamId: emp.teamId || '',
      officeId: emp.officeId || '',
      shiftScheduleId: emp.shiftScheduleId || '',
      reportingManagerId: emp.managerRelations?.[0]?.manager.id || '',
      monthlySalary: emp.monthlySalary !== undefined && emp.monthlySalary !== null ? String(emp.monthlySalary) : '',
    });
  };

  const handleEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editEmp) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/employees/${editEmp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editForm.fullName.trim(),
          mobileNumber: editForm.mobileNumber.trim() || null,
          designation: editForm.designation.trim() || null,
          employmentType: editForm.employmentType,
          status: editForm.status,
          departmentId: editForm.departmentId || null,
          teamId: editForm.teamId || null,
          officeId: editForm.officeId || null,
          shiftScheduleId: editForm.shiftScheduleId || null,
          reportingManagerId: editForm.reportingManagerId || null,
          monthlySalary: editForm.monthlySalary !== '' ? Number(editForm.monthlySalary) : null,
        }),
      });
      setMsg(`Updated ${editEmp.fullName}.`);
      setEditEmp(null);
      await loadEmployees();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!transferEmp) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/employees/${transferEmp.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          toDepartmentId: transferForm.toDepartmentId || undefined,
          toTeamId: transferForm.toTeamId || undefined,
          toDesignation: transferForm.toDesignation.trim() || undefined,
          effectiveDate: transferForm.effectiveDate,
          reason: transferForm.reason.trim(),
        }),
      });
      setMsg(`Transferred ${transferEmp.fullName} successfully.`);
      setTransferEmp(null);
      await loadEmployees();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleOffboard = async (e: FormEvent) => {
    e.preventDefault();
    if (!offboardEmp) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/employees/${offboardEmp.id}/offboard`, {
        method: 'POST',
        body: JSON.stringify({
          status: offboardForm.status,
          exitDate: offboardForm.exitDate,
          reason: offboardForm.reason.trim() || undefined,
        }),
      });
      setMsg(`Offboarded ${offboardEmp.fullName} (${offboardForm.status}).`);
      setOffboardEmp(null);
      if (selectedEmp?.id === offboardEmp.id) setSelectedEmp(null);
      await loadEmployees();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRegisterDevice = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEmp) return;
    try {
      await apiFetch(`/employees/${selectedEmp.id}/devices`, {
        method: 'POST',
        body: JSON.stringify({
          deviceName: deviceForm.deviceName.trim(),
          deviceFingerprint: deviceForm.deviceFingerprint.trim(),
          macAddress: deviceForm.macAddress.trim() || undefined,
          platform: deviceForm.platform || undefined,
        }),
      });
      setDeviceForm({ deviceName: '', deviceFingerprint: '', macAddress: '', platform: 'Windows' });
      await openProfile(selectedEmp.id);
      setMsg('Device registered.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAuthorizeDevice = async (deviceId: string, isAuthorized: boolean) => {
    if (!selectedEmp) return;
    try {
      await apiFetch(`/employees/${selectedEmp.id}/devices/${deviceId}/authorize`, {
        method: 'PATCH',
        body: JSON.stringify({ isAuthorized }),
      });
      await openProfile(selectedEmp.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!selectedEmp) return;
    try {
      await apiFetch(`/employees/${selectedEmp.id}/devices/${deviceId}`, { method: 'DELETE' });
      await openProfile(selectedEmp.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEmp || loginPassword.length < 8) return;
    setError('');
    setMsg('');
    setLoginCreating(true);
    try {
      await apiFetch(`/employees/${selectedEmp.id}/create-login`, {
        method: 'POST',
        body: JSON.stringify({ initialPassword: loginPassword }),
      });
      setLoginPassword('');
      setMsg(`Login account created for ${selectedEmp.officialEmail}.`);
      await openProfile(selectedEmp.id);
      await loadEmployees();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoginCreating(false);
    }
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    const confirmed = window.confirm(
      `Delete ${emp.fullName} (${emp.employeeCode})? They will be removed from active directories and their portal login will be revoked.`,
    );
    if (!confirmed) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/employees/${emp.id}`, { method: 'DELETE' });
      setMsg(`Deleted ${emp.fullName} (${emp.employeeCode}).`);
      if (selectedEmp?.id === emp.id) setSelectedEmp(null);
      await loadEmployees();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filteredTeamsForForm = teams.filter((t) => !form.departmentId || t.departmentId === form.departmentId);
  const filteredTeamsForEdit = teams.filter((t) => !editForm.departmentId || t.departmentId === editForm.departmentId);
  const filteredTeamsForTransfer = teams.filter(
    (t) => !transferForm.toDepartmentId || t.departmentId === transferForm.toDepartmentId,
  );

  return (
    <ErpShell title="Employees" subtitle="Directory, onboarding, transfers, offboarding & device management">
      {msg && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {msg}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      {canCreate && (
        <div className="gfe-card p-6 mb-6">
          <h2 className="text-sm font-bold text-gfe-navy mb-4">Onboard Employee</h2>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Full Name *</label>
              <input
                className="gfe-input w-full"
                placeholder="Full Name"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Official Email *</label>
              <input
                className="gfe-input w-full"
                type="email"
                placeholder="name@company.com"
                value={form.officialEmail}
                onChange={(e) => setForm({ ...form, officialEmail: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Designation</label>
              <input
                className="gfe-input w-full"
                placeholder="e.g. Senior Analyst"
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Joining Date *</label>
              <input
                className="gfe-input w-full"
                type="date"
                value={form.joiningDate}
                onChange={(e) => setForm({ ...form, joiningDate: e.target.value })}
                required
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Department</label>
              <select
                className="gfe-input w-full"
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })}
              >
                <option value="">-- Select Department --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} - {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Team</label>
              <select
                className="gfe-input w-full"
                value={form.teamId}
                disabled={!form.departmentId}
                onChange={(e) => setForm({ ...form, teamId: e.target.value })}
              >
                <option value="">{form.departmentId ? '-- Select Team --' : '-- Select Dept First --'}</option>
                {filteredTeamsForForm.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} - {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Office</label>
              <select
                className="gfe-input w-full"
                value={form.officeId}
                onChange={(e) => setForm({ ...form, officeId: e.target.value })}
              >
                <option value="">-- Select Office --</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} - {o.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Shift Schedule</label>
              <select
                className="gfe-input w-full"
                value={form.shiftScheduleId}
                onChange={(e) => setForm({ ...form, shiftScheduleId: e.target.value })}
              >
                <option value="">-- Select Shift --</option>
                {shiftSchedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.officeStartTime ? `(${s.officeStartTime}-${s.officeEndTime})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Reporting Manager</label>
              <select
                className="gfe-input w-full"
                value={form.reportingManagerId}
                onChange={(e) => setForm({ ...form, reportingManagerId: e.target.value })}
              >
                <option value="">-- Select Manager --</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employeeCode} - {emp.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Employment Type</label>
              <select
                className="gfe-input w-full"
                value={form.employmentType}
                onChange={(e) => setForm({ ...form, employmentType: e.target.value })}
              >
                <option value="FULL_TIME">Full Time</option>
                <option value="PART_TIME">Part Time</option>
                <option value="CONTRACT">Contractor</option>
                <option value="INTERN">Intern</option>
                <option value="CONSULTANT">Consultant</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Monthly Salary (optional)</label>
              <input
                className="gfe-input w-full"
                type="number"
                min="0"
                step="100"
                placeholder="e.g. 50000"
                value={form.monthlySalary}
                onChange={(e) => setForm({ ...form, monthlySalary: e.target.value })}
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 mb-1 block">Mobile Number</label>
              <input
                className="gfe-input w-full"
                placeholder="+91 ..."
                value={form.mobileNumber}
                onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
              />
            </div>

            <div className="md:col-span-2 flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.createLoginAccount}
                  onChange={(e) => setForm({ ...form, createLoginAccount: e.target.checked })}
                />
                Create Login Account
              </label>
              {form.createLoginAccount && (
                <input
                  className="gfe-input flex-1 min-w-[200px]"
                  type="password"
                  placeholder="Initial Password (min 8 chars)"
                  value={form.initialPassword}
                  onChange={(e) => setForm({ ...form, initialPassword: e.target.value })}
                  required
                />
              )}
            </div>

            <div className="md:col-span-2 flex justify-end items-end">
              <button type="submit" disabled={submitting} className="gfe-btn-primary">
                {submitting ? 'Saving...' : form.createLoginAccount ? 'Onboard with Login' : 'Add Employee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Filters */}
      <div className="gfe-card p-4 mb-4 flex flex-wrap gap-3 items-center">
        <input
          className="gfe-input flex-1 min-w-[220px]"
          placeholder="Search name, email, code, designation..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="gfe-input w-48"
          value={filterDeptId}
          onChange={(e) => setFilterDeptId(e.target.value)}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <select
          className="gfe-input w-44"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
        >
          <option value="">All Statuses</option>
          {Object.keys(STATUS_BADGE).map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
      </div>

      {/* Directory Table */}
      <div className="gfe-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Department / Team</th>
              <th className="px-4 py-3">Office / Shift</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading employees...</td>
              </tr>
            )}
            {!loading && employees.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">No employees found.</td>
              </tr>
            )}
            {!loading &&
              employees.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-gfe-navy">{emp.employeeCode}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{emp.fullName}</div>
                    <div className="text-xs text-slate-500">{emp.officialEmail}</div>
                    {emp.designation && <div className="text-xs text-slate-400">{emp.designation}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div>{emp.department?.name || 'Unassigned'}</div>
                    <div className="text-slate-400">{emp.team?.name || 'No team'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div>{emp.office?.name || '—'}</div>
                    <div className="text-slate-400">{emp.shiftSchedule?.name || '—'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{emp.employmentType}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[emp.status] || 'bg-slate-100 text-slate-700'}`}>
                      {emp.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <button onClick={() => void openProfile(emp.id)} className="text-xs font-semibold text-gfe-navy hover:underline">
                      Profile
                    </button>
                    {emp.canEdit && (
                      <button onClick={() => openEditModal(emp)} className="text-xs font-semibold text-blue-600 hover:underline">
                        Edit
                      </button>
                    )}
                    {canTransfer && (
                      <button
                        onClick={() => {
                          setTransferEmp(emp);
                          setTransferForm({
                            toDepartmentId: emp.departmentId || '',
                            toTeamId: emp.teamId || '',
                            toDesignation: emp.designation || '',
                            effectiveDate: new Date().toISOString().slice(0, 10),
                            reason: '',
                          });
                        }}
                        className="text-xs font-semibold text-amber-700 hover:underline"
                      >
                        Transfer
                      </button>
                    )}
                    {emp.canDelete && emp.status !== 'RESIGNED' && emp.status !== 'TERMINATED' && (
                      <button
                        onClick={() => {
                          setOffboardEmp(emp);
                          setOffboardForm({
                            status: 'RESIGNED',
                            exitDate: new Date().toISOString().slice(0, 10),
                            reason: '',
                          });
                        }}
                        className="text-xs font-semibold text-rose-600 hover:underline"
                      >
                        Offboard
                      </button>
                    )}
                    {emp.canDelete && emp.userId !== currentUser?.id && (
                      <button
                        onClick={() => void handleDeleteEmployee(emp)}
                        className="text-xs font-semibold text-red-700 hover:underline"
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Profile Drawer */}
      {(selectedEmp || profileLoading) && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="h-full w-full max-w-2xl overflow-y-auto bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b pb-4 mb-4">
              <div>
                <h3 className="text-lg font-bold text-gfe-navy">{selectedEmp?.fullName || 'Loading...'}</h3>
                <p className="text-xs text-slate-500">
                  {selectedEmp?.employeeCode} • {selectedEmp?.officialEmail}
                </p>
              </div>
              <button onClick={() => setSelectedEmp(null)} className="rounded px-3 py-1 text-sm text-slate-500 hover:bg-slate-100">
                Close
              </button>
            </div>

            {profileLoading && <p className="text-sm text-slate-500">Loading profile...</p>}
            {selectedEmp && !profileLoading && (
              <div className="space-y-6 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-xs">
                  <div><span className="text-slate-500">Department:</span> <strong>{selectedEmp.department?.name || 'Unassigned'}</strong></div>
                  <div><span className="text-slate-500">Team:</span> <strong>{selectedEmp.team?.name || 'Unassigned'}</strong></div>
                  <div><span className="text-slate-500">Office:</span> <strong>{selectedEmp.office?.name || '—'}</strong></div>
                  <div><span className="text-slate-500">Shift:</span> <strong>{selectedEmp.shiftSchedule?.name || '—'}</strong></div>
                  <div><span className="text-slate-500">Designation:</span> <strong>{selectedEmp.designation || '—'}</strong></div>
                  <div><span className="text-slate-500">Manager:</span> <strong>{selectedEmp.managerRelations?.[0]?.manager.fullName || '—'}</strong></div>
                  <div><span className="text-slate-500">Status:</span> <strong>{selectedEmp.status}</strong></div>
                  <div><span className="text-slate-500">Joined:</span> <strong>{selectedEmp.joiningDate?.slice(0, 10)}</strong></div>
                  {selectedEmp.monthlySalary !== undefined && selectedEmp.monthlySalary !== null && (
                    <div><span className="text-slate-500">Monthly Salary:</span> <strong>₹{selectedEmp.monthlySalary.toLocaleString()}</strong></div>
                  )}
                </div>

                {/* Login Account */}
                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-bold text-gfe-navy">Portal Login Account</h4>
                    {selectedEmp.userId ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                        LOGIN ENABLED
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                        NO LOGIN
                      </span>
                    )}
                  </div>
                  {selectedEmp.userId ? (
                    <p className="text-xs text-slate-600">
                      This employee can sign in at <span className="font-mono">/login</span> using <strong>{selectedEmp.officialEmail}</strong>.
                    </p>
                  ) : (
                    <form onSubmit={handleCreateLogin} className="flex flex-wrap items-center gap-2 mt-2">
                      <input
                        type="password"
                        minLength={8}
                        required
                        className="gfe-input text-xs flex-1 min-w-[180px]"
                        placeholder="Set initial password (min 8 chars)"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                      />
                      <button type="submit" disabled={loginCreating} className="gfe-btn-primary text-xs">
                        {loginCreating ? 'Creating...' : 'Create Login Account'}
                      </button>
                    </form>
                  )}
                </div>

                {/* Devices */}
                <div>
                  <h4 className="font-bold text-gfe-navy mb-2">Registered Devices</h4>
                  <div className="space-y-2 mb-3">
                    {(selectedEmp.devices || []).length === 0 && <p className="text-xs text-slate-400">No devices registered.</p>}
                    {(selectedEmp.devices || []).map((dev) => (
                      <div key={dev.id} className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 text-xs">
                        <div>
                          <div className="font-semibold text-slate-800">{dev.deviceName} ({dev.platform || 'Unknown'})</div>
                          <div className="font-mono text-slate-500">{dev.macAddress || dev.deviceFingerprint}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 font-semibold ${dev.revokedAt ? 'bg-rose-50 text-rose-700' : dev.isAuthorized ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                            {dev.revokedAt ? 'REVOKED' : dev.isAuthorized ? 'AUTHORIZED' : 'PENDING'}
                          </span>
                          {canManageDevices && !dev.revokedAt && (
                            <>
                              <button
                                onClick={() => void handleAuthorizeDevice(dev.id, !dev.isAuthorized)}
                                className="text-blue-600 font-semibold hover:underline"
                              >
                                {dev.isAuthorized ? 'Unauthorize' : 'Authorize'}
                              </button>
                              <button
                                onClick={() => void handleRevokeDevice(dev.id)}
                                className="text-rose-600 font-semibold hover:underline"
                              >
                                Revoke
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleRegisterDevice} className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <input className="gfe-input text-xs" placeholder="Device Name" value={deviceForm.deviceName} onChange={(e) => setDeviceForm({ ...deviceForm, deviceName: e.target.value })} required />
                    <input className="gfe-input text-xs" placeholder="Fingerprint" value={deviceForm.deviceFingerprint} onChange={(e) => setDeviceForm({ ...deviceForm, deviceFingerprint: e.target.value })} required />
                    <input className="gfe-input text-xs" placeholder="MAC (optional)" value={deviceForm.macAddress} onChange={(e) => setDeviceForm({ ...deviceForm, macAddress: e.target.value })} />
                    <button type="submit" className="gfe-btn-primary text-xs">Register Device</button>
                  </form>
                </div>

                {/* Recent Attendance */}
                <div>
                  <h4 className="font-bold text-gfe-navy mb-2">Recent Attendance</h4>
                  <div className="space-y-1 text-xs">
                    {(selectedEmp.attendanceSessions || []).length === 0 && <p className="text-slate-400">No sessions recorded.</p>}
                    {(selectedEmp.attendanceSessions || []).map((s) => (
                      <div key={s.id} className="flex justify-between rounded bg-slate-50 px-3 py-1.5">
                        <span>{s.workDate.slice(0, 10)}</span>
                        <span className="font-medium">{s.state}</span>
                        <span>Prod: {s.productiveMins}m | Def: {s.deficitMins}m | OT: {s.overtimeMins}m</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Leave Balances */}
                <div>
                  <h4 className="font-bold text-gfe-navy mb-2">Leave Balances</h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {(selectedEmp.leaveBalances || []).length === 0 && <p className="text-slate-400">No leave balances initialized.</p>}
                    {(selectedEmp.leaveBalances || []).map((lb) => (
                      <div key={lb.id} className="rounded border border-slate-200 px-3 py-2">
                        <div className="font-semibold">{lb.leaveType.name}</div>
                        <div className="text-slate-500">Allocated: {lb.allocated} | Used: {lb.used} | Pending: {lb.pending}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Transfer History */}
                <div>
                  <h4 className="font-bold text-gfe-navy mb-2">Transfer History</h4>
                  {(selectedEmp.transferHistory || []).length === 0 && <p className="text-xs text-slate-400">No transfers recorded.</p>}
                  <div className="space-y-1.5 text-xs">
                    {(selectedEmp.transferHistory || []).map((tr) => (
                      <div key={tr.id} className="rounded border border-slate-200 px-3 py-2">
                        <div className="font-semibold">{tr.effectiveDate.slice(0, 10)} — {tr.toDesignation || 'Designation unchanged'}</div>
                        <div className="text-slate-500">{tr.reason || 'No reason provided'}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audit History */}
                {(selectedEmp.auditLogs || []).length > 0 && (
                  <div>
                    <h4 className="font-bold text-gfe-navy mb-2">Audit History</h4>
                    <div className="space-y-1 text-xs">
                      {selectedEmp.auditLogs!.map((log) => (
                        <div key={log.id} className="flex justify-between rounded bg-slate-50 px-3 py-1.5">
                          <span className="font-mono font-semibold text-gfe-navy">{log.action}</span>
                          <span className="text-slate-500">{log.actorEmail || 'system'} • {log.createdAt.slice(0, 10)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleEdit} className="w-full max-w-xl rounded-xl bg-white p-6 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-gfe-navy">Edit Employee — {editEmp.employeeCode}</h3>
            <div className="grid grid-cols-2 gap-3">
              <input className="gfe-input" placeholder="Full Name" value={editForm.fullName} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} required />
              <input className="gfe-input" placeholder="Designation" value={editForm.designation} onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })} />
              <select className="gfe-input" value={editForm.departmentId} onChange={(e) => setEditForm({ ...editForm, departmentId: e.target.value, teamId: '' })}>
                <option value="">Unassigned Dept</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <select className="gfe-input" value={editForm.teamId} disabled={!editForm.departmentId} onChange={(e) => setEditForm({ ...editForm, teamId: e.target.value })}>
                <option value="">Unassigned Team</option>
                {filteredTeamsForEdit.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <select className="gfe-input" value={editForm.officeId} onChange={(e) => setEditForm({ ...editForm, officeId: e.target.value })}>
                <option value="">Unassigned Office</option>
                {offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              <select className="gfe-input" value={editForm.shiftScheduleId} onChange={(e) => setEditForm({ ...editForm, shiftScheduleId: e.target.value })}>
                <option value="">Unassigned Shift</option>
                {shiftSchedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <select className="gfe-input" value={editForm.reportingManagerId} onChange={(e) => setEditForm({ ...editForm, reportingManagerId: e.target.value })}>
                <option value="">No Manager</option>
                {employees.filter((x) => x.id !== editEmp.id).map((m) => (
                  <option key={m.id} value={m.id}>{m.employeeCode} - {m.fullName}</option>
                ))}
              </select>
              <select className="gfe-input" value={editForm.employmentType} onChange={(e) => setEditForm({ ...editForm, employmentType: e.target.value })}>
                <option value="FULL_TIME">Full Time</option>
                <option value="PART_TIME">Part Time</option>
                <option value="CONTRACT">Contractor</option>
                <option value="INTERN">Intern</option>
                <option value="CONSULTANT">Consultant</option>
              </select>
              <select className="gfe-input" value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="PROBATION">PROBATION</option>
                <option value="NOTICE_PERIOD">NOTICE_PERIOD</option>
                <option value="ON_LEAVE">ON_LEAVE</option>
              </select>
              <input className="gfe-input" type="number" min="0" placeholder="Monthly Salary" value={editForm.monthlySalary} onChange={(e) => setEditForm({ ...editForm, monthlySalary: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditEmp(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" className="gfe-btn-primary text-xs">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {/* Transfer Modal */}
      {transferEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleTransfer} className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-gfe-navy">Transfer Employee — {transferEmp.fullName}</h3>
            <select
              className="gfe-input w-full"
              value={transferForm.toDepartmentId}
              onChange={(e) => setTransferForm({ ...transferForm, toDepartmentId: e.target.value, toTeamId: '' })}
              required
            >
              <option value="">-- Destination Department --</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select
              className="gfe-input w-full"
              value={transferForm.toTeamId}
              disabled={!transferForm.toDepartmentId}
              onChange={(e) => setTransferForm({ ...transferForm, toTeamId: e.target.value })}
            >
              <option value="">-- Destination Team (optional) --</option>
              {filteredTeamsForTransfer.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input className="gfe-input w-full" placeholder="New Designation (optional)" value={transferForm.toDesignation} onChange={(e) => setTransferForm({ ...transferForm, toDesignation: e.target.value })} />
            <input className="gfe-input w-full" type="date" value={transferForm.effectiveDate} onChange={(e) => setTransferForm({ ...transferForm, effectiveDate: e.target.value })} required />
            <textarea className="gfe-input w-full" placeholder="Mandatory transfer reason..." value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} required />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTransferEmp(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" className="gfe-btn-primary text-xs">Confirm Transfer</button>
            </div>
          </form>
        </div>
      )}

      {/* Offboard Modal */}
      {offboardEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleOffboard} className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-rose-700">Offboard Employee — {offboardEmp.fullName}</h3>
            <p className="text-xs text-slate-500">
              Historical attendance and payroll records will be preserved. Login access, active sessions, and registered devices will be revoked.
            </p>
            <select className="gfe-input w-full" value={offboardForm.status} onChange={(e) => setOffboardForm({ ...offboardForm, status: e.target.value })}>
              <option value="RESIGNED">RESIGNED</option>
              <option value="TERMINATED">TERMINATED</option>
              <option value="SUSPENDED">SUSPENDED</option>
            </select>
            <input className="gfe-input w-full" type="date" value={offboardForm.exitDate} onChange={(e) => setOffboardForm({ ...offboardForm, exitDate: e.target.value })} required />
            <textarea className="gfe-input w-full" placeholder="Offboarding reason..." value={offboardForm.reason} onChange={(e) => setOffboardForm({ ...offboardForm, reason: e.target.value })} required />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOffboardEmp(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700">Confirm Offboard</button>
            </div>
          </form>
        </div>
      )}
    </ErpShell>
  );
}
