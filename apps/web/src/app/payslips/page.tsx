'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { API_URL, apiFetch, getAccessToken } from '@/lib/api';

interface Payslip {
  id: string;
  payslipNumber: string;
  periodYear: number;
  periodMonth: number;
  netPayable: string;
  paymentStatus: string;
  employee: { employeeCode: string; fullName: string };
}

export default function PayslipsPage() {
  const [items, setItems] = useState<Payslip[]>([]);

  useEffect(() => {
    apiFetch<Payslip[]>('/payroll/payslips').then(setItems).catch(() => {});
  }, []);

  const downloadPdf = async (id: string, filename: string) => {
    const token = getAccessToken();
    const res = await fetch(`${API_URL}/payroll/payslips/${id}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ErpShell title="Payslips" subtitle="View & download Guardian Financial Experts monthly payslip PDFs">
      <div className="gfe-card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Payslip No</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3">Net Payable</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">PDF</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3 font-mono text-xs">{p.payslipNumber}</td>
                <td className="px-4 py-3 font-medium">{p.employee.fullName}</td>
                <td className="px-4 py-3">{p.periodYear}-{String(p.periodMonth).padStart(2, '0')}</td>
                <td className="px-4 py-3 font-bold text-emerald-700">₹{p.netPayable}</td>
                <td className="px-4 py-3">{p.paymentStatus}</td>
                <td className="px-4 py-3">
                  <button onClick={() => downloadPdf(p.id, p.payslipNumber)} className="inline-flex items-center gap-1 text-xs font-semibold text-gfe-navy hover:underline">
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">No payslips generated yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
