'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CalendarClock, Clock, Coffee, Home, User } from 'lucide-react';

const ITEMS = [
  { key: 'home', label: 'Home', href: '/dashboard', icon: Home },
  { key: 'attendance', label: 'Attendance', href: '/attendance', icon: Clock },
  { key: 'breaks', label: 'Breaks', href: '/breaks', icon: Coffee },
  { key: 'requests', label: 'Requests', href: '/wfh', icon: CalendarClock },
  { key: 'profile', label: 'Profile', href: '/profile', icon: User },
];

export function MobileBottomNav({ unreadCount = 0 }: { unreadCount?: number }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile Navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-[#1e3250] bg-white/95 dark:bg-[#0b1628]/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-16">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href ||
            (item.key === 'requests' && pathname === '/leave') ||
            (item.key !== 'home' && pathname.startsWith(item.href + '/'));
          return (
            <Link
              key={item.key}
              href={item.href}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition ${
                active
                  ? 'text-gfe-navy dark:text-gfe-gold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-gfe-navy dark:hover:text-white'
              }`}
            >
              {active && (
                <span className="absolute top-0 h-0.5 w-8 rounded-b-full bg-gfe-navy dark:bg-gfe-gold" />
              )}
              <span className="relative">
                <Icon className="h-5 w-5" />
                {item.key === 'home' && unreadCount > 0 && (
                  <span className="absolute -right-1.5 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-rose-600 px-0.5 text-[9px] font-bold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
