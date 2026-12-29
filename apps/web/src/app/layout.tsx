import type { Metadata, Viewport } from 'next';
import './globals.css';
import { PwaRegister } from '@/components/PwaRegister';

export const metadata: Metadata = {
  title: 'Guardian Financial Experts — Enterprise ERP & HRMS',
  description: 'Dynamic RBAC, Smart Wi-Fi Attendance, WFH, Break Management, Activity Monitoring & Payroll',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'GFE ERP',
  },
  icons: {
    icon: '/gfe-icon.svg',
    apple: '/gfe-icon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#0B1F3A',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
