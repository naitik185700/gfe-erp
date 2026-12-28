import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Guardian Financial Experts — Enterprise ERP & HRMS',
  description: 'Dynamic RBAC, Smart Wi-Fi Attendance, WFH, Break Management, Activity Monitoring & Payroll',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
