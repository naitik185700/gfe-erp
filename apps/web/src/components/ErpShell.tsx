'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Activity,
  BarChart3,
  Building2,
  Clock,
  Coffee,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  Receipt,
  ScrollText,
  Settings,
  Shield,
  Sliders,
  Target,
  UserCheck,
  Users,
  Wifi,
  X,
  CalendarDays,
  Wallet,
} from 'lucide-react';
import { ADMIN_NAV_ITEMS, BRAND } from '@gfe/shared';
import { CurrentUser, WS_URL, apiFetch, clearTokens, getStoredUser, hasPermission } from '@/lib/api';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  employees: Users,
  departments: Building2,
  teams: UserCheck,
  roles: Shield,
  attendance: Clock,
  network: Wifi,
  breaks: Coffee,
  wfh: Home,
  leave: CalendarDays,
  activity: Activity,
  payroll: Wallet,
  payslips: Receipt,
  performance: Target,
  reports: BarChart3,
  'office-settings': Building2,
  policies: Sliders,
  audit: ScrollText,
  integrations: Plug,
  system: Settings,
};

export function ErpShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  useEffect(() => {
    const stored = getStoredUser();
    if (stored) {
      setUser(stored);
    } else {
      apiFetch<CurrentUser>('/auth/me')
        .then((u) => {
          setUser(u);
          localStorage.setItem('gfe_user', JSON.stringify(u));
        })
        .catch(() => {
          router.replace('/login');
        });
    }

    const socket = io(WS_URL, { withCredentials: true, autoConnect: true });
    socket.on('connect', () => setWsConnected(true));
    socket.on('disconnect', () => setWsConnected(false));
    return () => {
      socket.disconnect();
    };
  }, [router]);

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearTokens();
    router.replace('/login');
  };

  const visibleNav = ADMIN_NAV_ITEMS.filter(
    (item) => !user || hasPermission(user, item.permission),
  );

  return (
    <div className="min-h-screen flex bg-gfe-surface">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-gfe-navy text-white transform transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-3 border-b border-white/10 px-4">
          <img
            src={BRAND.logoPath}
            alt="Guardian Financial Experts"
            className="h-9 w-9 rounded-md bg-white object-contain p-0.5"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold tracking-wide text-white">
              Guardian Financial
            </div>
            <div className="truncate text-[10px] font-medium uppercase tracking-widest text-gfe-gold">
              Experts ERP
            </div>
          </div>
          <button
            className="ml-auto lg:hidden text-white/70 hover:text-white"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="h-[calc(100vh-8rem)] overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = ICON_MAP[item.key] || FileText;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.key}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? 'bg-gfe-gold/20 text-gfe-gold border border-gfe-gold/30'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white transition"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur px-4 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-600"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-gfe-navy">{title}</h1>
              {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                wsConnected
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border border-slate-200'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-slate-400'}`}
              />
              {wsConnected ? 'Live' : 'Syncing'}
            </span>
            {user && (
              <div className="text-right hidden md:block">
                <div className="text-xs font-semibold text-slate-800">{user.email}</div>
                <div className="text-[11px] text-slate-500">
                  {user.isSuperAdmin
                    ? 'Super Admin'
                    : user.roles.map((r) => r.code).join(', ') || 'User'}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
