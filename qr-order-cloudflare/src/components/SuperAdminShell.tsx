import React from 'react';
import {
  Activity,
  LayoutGrid,
  LogOut,
  Moon,
  Settings,
  ShieldCheck,
  Store,
  Sun,
} from 'lucide-react';
import type { AppTab, User } from '../types';
import { useTheme } from '../utils/theme';
import { BrandLogo } from './BrandLogo';

export type SuperTab = 'dashboard' | 'stores' | 'quota' | 'settings';

interface SuperAdminShellProps {
  user: User;
  activeTab: AppTab;
  onSelectTab: (tab: SuperTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const SUPER_NAV: { id: SuperTab; label: string; short: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Tổng quan hệ thống', short: 'Tổng quan', icon: LayoutGrid },
  { id: 'stores', label: 'Danh sách quán', short: 'Các quán', icon: Store },
  { id: 'quota', label: 'Hạn mức Cloudflare', short: 'Hạn mức', icon: Activity },
  { id: 'settings', label: 'Cài đặt', short: 'Cài đặt', icon: Settings },
];

export const SuperAdminShell: React.FC<SuperAdminShellProps> = ({
  user,
  activeTab,
  onSelectTab,
  onLogout,
  children,
}) => {
  const { theme, toggleTheme } = useTheme();
  const resolvedTab: SuperTab =
    activeTab === 'stores' || activeTab === 'quota' || activeTab === 'settings'
      ? activeTab
      : 'dashboard';

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50">
      {/* Dedicated Multi-Tenant Super Admin Sidebar (Desktop) */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-slate-950 text-slate-100 border-r border-slate-800">
        <div className="shrink-0 flex items-center gap-3 px-5 py-5 border-b border-slate-800/80">
          <BrandLogo className="h-9 w-9 rounded-xl shadow-sm shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-black text-white tracking-tight">OrderQR</span>
              <span className="rounded-md bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-slate-950 uppercase">
                Admin
              </span>
            </div>
            <div className="truncate text-[11px] text-slate-400">Quản trị đa quán</div>
          </div>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-5 space-y-1.5">
          {SUPER_NAV.map((item) => {
            const Icon = item.icon;
            const active = resolvedTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-[color,background-color,box-shadow,transform] duration-180 cursor-pointer ${
                  active
                    ? 'bg-amber-400 text-slate-950 font-extrabold shadow-sm'
                    : 'text-slate-300 font-medium hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-slate-800/80 p-4">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-900 px-3 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 text-amber-400">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-white">{user.fullName}</div>
                <div className="truncate text-[10px] text-amber-400 font-semibold">Quản trị hệ thống</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Đăng xuất"
              aria-label="Đăng xuất"
              className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Console Column */}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <header className="shrink-0 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-3.5 sm:px-5 lg:px-7 pt-[calc(10px+env(safe-area-inset-top))] pb-2.5 lg:py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="lg:hidden h-8 w-8 rounded-xl shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm sm:text-base lg:text-lg font-black text-slate-900">
                  {SUPER_NAV.find((n) => n.id === resolvedTab)?.label}
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-400">
                  <ShieldCheck className="h-3 w-3" /> Trung tâm đa quán
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500">
                Quản lý tập trung toàn bộ các quán, gói dịch vụ và tài nguyên hệ thống
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
              className="flex h-10 w-10 sm:h-9 sm:w-auto items-center justify-center rounded-xl border border-slate-200 bg-white sm:px-3 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-700" />
              )}
              <span className="hidden sm:inline ml-1.5 text-xs font-semibold">
                {theme === 'dark' ? 'Sáng' : 'Tối'}
              </span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Đăng xuất"
              className="lg:hidden flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 lg:px-6 py-4 sm:py-5 lg:py-6 pb-[calc(92px+env(safe-area-inset-bottom))] lg:pb-8 thin-scroll">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>

        {/* Mobile Bottom Nav — exact 4 clean multi-store tabs */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-20 flex items-center justify-around border-t border-slate-200 bg-white/95 backdrop-blur-md px-2 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,23,42,0.05)] no-print">
          {SUPER_NAV.map((item) => {
            const Icon = item.icon;
            const active = resolvedTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition-[color,background-color] duration-180 cursor-pointer ${
                  active ? 'text-amber-600 bg-amber-50/90' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {active && (
                  <span className="absolute -top-1.5 h-0.5 w-7 rounded-full bg-amber-500" />
                )}
                <Icon className="h-4 w-4" />
                <span className="truncate">{item.short}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
