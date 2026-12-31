'use client';

import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

type ThemeMode = 'light' | 'dark' | 'system';

function applyTheme(mode: ThemeMode) {
  if (typeof window === 'undefined') return;
  const isDark =
    mode === 'dark' ||
    (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
}

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>('system');

  useEffect(() => {
    const saved = (localStorage.getItem('gfe_theme') as ThemeMode | null) || 'system';
    setMode(saved);
    applyTheme(saved);

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const current = (localStorage.getItem('gfe_theme') as ThemeMode | null) || 'system';
      if (current === 'system') applyTheme('system');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const cycle = () => {
    const next: ThemeMode = mode === 'light' ? 'dark' : mode === 'dark' ? 'system' : 'light';
    setMode(next);
    localStorage.setItem('gfe_theme', next);
    applyTheme(next);
  };

  const Icon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor;
  const label = mode === 'dark' ? 'Dark' : mode === 'light' ? 'Light' : 'System';

  return (
    <button
      type="button"
      onClick={cycle}
      title={`Theme: ${label} (click to switch)`}
      aria-label={`Switch theme (current: ${label})`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a4368] px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#132540] transition"
    >
      <Icon className="h-4 w-4" />
      <span className="hidden xl:inline">{label}</span>
    </button>
  );
}
