'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  Clock,
  Coffee,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Plug,
  Receipt,
  ScrollText,
  Settings,
  Shield,
  Sliders,
  Target,
  User,
  UserCheck,
  Users,
  Wifi,
  X,
  CalendarDays,
  Wallet,
} from 'lucide-react';
import { ADMIN_NAV_ITEMS, BRAND } from '@gfe/shared';
import { CurrentUser, WS_URL, apiFetch, clearTokens, getStoredUser, hasPermission } from '@/lib/api';
import { BreakOverrunWatcher } from '@/components/BreakOverrunWatcher';
import { LocationBreakWatcher } from '@/components/LocationBreakWatcher';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { ThemeToggle } from '@/components/ThemeToggle';
import { sendMobileNotification } from '@/lib/notify';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  profile: User,
  announcements: Megaphone,
  messages: MessageSquare,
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
  const [notifOpen, setNotifOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prevUnread, setPrevUnread] = useState<number | null>(null);
  const [toast, setToast] = useState<{ title: string; message: string; link?: string } | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>('default');
  const [notifications, setNotifications] = useState<
    Array<{ id: string; title: string; message: string; isRead: boolean; createdAt: string; link?: string | null }>
  >([]);

  const loadNotifications = () => {
    apiFetch<{ items: typeof notifications; unreadCount: number }>('/notifications')
      .then((res) => {
        setNotifications(res.items);
        setUnreadCount(res.unreadCount);
        setPrevUnread((prev) => {
          if (prev !== null && res.unreadCount > prev && res.items[0]) {
            void sendMobileNotification(res.items[0].title, res.items[0].message, res.items[0].link || '/announcements');
          }
          return res.unreadCount;
        });
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPerm(Notification.permission);
    }
    loadNotifications();
    const timer = setInterval(loadNotifications, 20000);
    return () => clearInterval(timer);
  }, []);

  const enablePhoneAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      void sendMobileNotification('GFE ERP Alerts Active', 'You will now receive mobile alerts & sound for announcements and WFH updates.', '/announcements');
    }
  };

  const markAllRead = async () => {
    try {
      await apiFetch('/notifications/read-all', { method: 'POST' });
      loadNotifications();
    } catch {
      // ignore
    }
  };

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
    socket.on('announcement:created', (msg: { payload?: { title?: string; message?: string; priority?: string } }) => {
      const a = msg?.payload;
      if (a?.title) {
        const title = a.priority === 'URGENT' ? `[URGENT] ${a.title}` : a.title;
        const body = a.message || '';
        setToast({ title, message: body, link: '/announcements' });
        void sendMobileNotification(title, body, '/announcements');
        loadNotifications();
        setTimeout(() => setToast(null), 10_000);
      }
    });
    socket.on('attendance:late-grace-alert', (msg: { payload?: { title?: string; message?: string } }) => {
      const current = getStoredUser();
      const isHrAdmin = Boolean(
        current && (current.isSuperAdmin || current.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code))),
      );
      if (!isHrAdmin) return;
      const p = msg?.payload;
      if (p?.title) {
        setToast({ title: p.title, message: p.message || '', link: '/dashboard' });
        void sendMobileNotification(p.title, p.message || '', '/dashboard');
        loadNotifications();
        setTimeout(() => setToast(null), 12_000);
      }
    });
    socket.on(
      'chat:message',
      (msg: {
        payload?: {
          senderId?: string;
          senderName?: string;
          content?: string;
          title?: string;
          recipientUserIds?: string[];
        };
      }) => {
        const current = getStoredUser();
        const p = msg?.payload;
        if (!current || !p || p.senderId === current.id) return;
        if (Array.isArray(p.recipientUserIds) && !p.recipientUserIds.includes(current.id)) return;
        const notifTitle = p.title || `New message from ${p.senderName || 'Colleague'}`;
        const notifBody = p.content || '';
        setToast({ title: notifTitle, message: notifBody, link: '/messages' });
        void sendMobileNotification(notifTitle, notifBody, '/messages');
        loadNotifications();
        setTimeout(() => setToast(null), 8_000);
      },
    );
    socket.on('chat:updated', () => {
      loadNotifications();
    });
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
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-gradient-to-b from-[#08172c] via-gfe-navy to-[#091a31] text-white shadow-xl lg:shadow-none transform transition-transform duration-200 lg:static lg:translate-x-0 flex flex-col ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-3 border-b border-white/10 px-4 shrink-0">
          <img
            src={BRAND.logoPath}
            alt="Guardian Financial Experts"
            className="h-9 w-9 rounded-lg bg-white object-contain p-0.5 shadow-sm ring-1 ring-white/20"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold tracking-wide text-white">
              Guardian Financial
            </div>
            <div className="truncate text-[10px] font-semibold uppercase tracking-[0.18em] text-gfe-gold">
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

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = ICON_MAP[item.key] || FileText;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.key}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-150 ${
                  active
                    ? 'bg-gradient-to-r from-gfe-gold/25 to-gfe-gold/5 text-gfe-gold shadow-inner ring-1 ring-gfe-gold/25'
                    : 'text-slate-300/90 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {active && (
                  <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-gfe-gold" />
                )}
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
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

          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                title="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-bold text-gfe-navy">Notifications</span>
                    {unreadCount > 0 && (
                      <button onClick={() => void markAllRead()} className="text-[11px] font-semibold text-blue-600 hover:underline">
                        Mark all read
                      </button>
                    )}
                  </div>
                  {notifPerm === 'default' && (
                    <button
                      onClick={() => void enablePhoneAlerts()}
                      className="w-full bg-blue-50 px-4 py-2 text-left text-[11px] font-semibold text-blue-700 hover:bg-blue-100 border-b border-blue-100"
                    >
                      Enable phone alerts &amp; notification sound →
                    </button>
                  )}
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 && (
                      <div className="px-4 py-6 text-center text-xs text-slate-400">No notifications yet.</div>
                    )}
                    {notifications.map((n) => (
                      <div key={n.id} className={`px-4 py-3 text-xs ${n.isRead ? 'bg-white' : 'bg-blue-50/50'}`}>
                        <div className="font-semibold text-slate-800">{n.title}</div>
                        <div className="text-slate-600 mt-0.5">{n.message}</div>
                        <div className="text-[10px] text-slate-400 mt-1">{new Date(n.createdAt).toLocaleString()}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                wsConnected
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                  : 'bg-slate-100 text-slate-500 border border-slate-200'
              }`}
            >
              <span className="relative flex h-2 w-2">
                {wsConnected && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    wsConnected ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
              </span>
              {wsConnected ? 'Live' : 'Syncing'}
            </span>
            {user && (
              <Link
                href="/profile"
                className="hidden md:flex items-center gap-2.5 rounded-xl px-2 py-1 hover:bg-slate-100/80 dark:hover:bg-[#132540] transition"
              >
                <div className="h-8 w-8 rounded-full bg-gfe-navy text-gfe-gold text-xs font-bold flex items-center justify-center ring-2 ring-gfe-gold/30 shrink-0">
                  {user.email.slice(0, 1).toUpperCase()}
                </div>
                <div className="text-right min-w-0">
                  <div className="text-xs font-semibold text-slate-800 truncate max-w-[180px]">{user.email}</div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500 truncate max-w-[180px]">
                    {user.isSuperAdmin
                      ? 'Super Admin'
                      : Array.from(new Set(user.roles.map((r) => r.code))).join(', ') || 'User'}
                  </div>
                </div>
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a4368] px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 transition"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <LocationBreakWatcher user={user} />
        <BreakOverrunWatcher user={user} />
        <main className="flex-1 p-4 pb-24 lg:p-8 lg:pb-8">{children}</main>
        <MobileBottomNav unreadCount={unreadCount} />
        {toast && (
          <Link
            href={toast.link || '/announcements'}
            onClick={() => setToast(null)}
            className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 z-50 rounded-xl bg-gfe-navy p-4 text-white shadow-2xl border border-gfe-gold/50"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-gfe-gold uppercase tracking-wide">
              <Megaphone className="h-4 w-4" />{' '}
              {toast.link === '/messages' ? 'New Message' : 'New Announcement'}
            </div>
            <div className="mt-1 text-sm font-bold">{toast.title}</div>
            <div className="mt-0.5 text-xs text-slate-200 line-clamp-2">{toast.message}</div>
          </Link>
        )}
      </div>
    </div>
  );
}
