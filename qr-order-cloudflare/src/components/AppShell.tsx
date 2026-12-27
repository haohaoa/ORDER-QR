import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Bell,
  BellOff,
  ClipboardList,
  DatabaseBackup,
  FileText,
  GitBranch,
  History,
  LayoutDashboard,
  LogOut,
  Moon,
  MoreHorizontal,
  QrCode,
  RefreshCw,
  Shield,
  Store,
  Sun,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { AppTab, User } from '../types';
import { apiRequest } from '../services/api';
import { formatTimeShort, formatVnd, getUserRoleLabel } from '../utils/format';
import { useTheme } from '../utils/theme';
import { useDialog } from './AppDialogProvider';
import { BrandLogo } from './BrandLogo';

interface NavItem {
  id: AppTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requireAdminOrManager?: boolean;
  requireGeneral?: boolean;
  requireAccountAdmin?: boolean;
  requireSuperAdmin?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'tables', label: 'Bàn & Mã QR', icon: QrCode },
  { id: 'orders', label: 'Đơn hàng & Bếp', icon: ClipboardList },
  { id: 'menu', label: 'Thực đơn', icon: UtensilsCrossed },
  { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard, requireAdminOrManager: true },
  { id: 'workflows', label: 'Quy trình động', icon: GitBranch, requireAdminOrManager: true },
  { id: 'documents', label: 'Tài liệu & Hồ sơ', icon: FileText, requireAdminOrManager: true },
  { id: 'audit', label: 'Nhật ký hệ thống', icon: History, requireAdminOrManager: true },
  { id: 'accounts', label: 'Tài khoản & Quyền', icon: Shield, requireAccountAdmin: true },
  { id: 'payroll', label: 'Chấm công & Lương', icon: Activity, requireAccountAdmin: true },
  { id: 'notifications', label: 'Thông báo điện thoại', icon: Bell },
  { id: 'stores', label: 'Quản lý Quán', icon: Store, requireSuperAdmin: true },
  { id: 'quota', label: 'Hạn mức', icon: Activity, requireGeneral: true },
  { id: 'backup', label: 'Sao lưu Excel', icon: DatabaseBackup, requireGeneral: true },
];

interface AppShellProps {
  user: User;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onLogout: () => void;
  onOpenGuestMenu: () => void;
  syncing: boolean;
  lastSyncedAt: string;
  onRefresh: () => void;
  bellEnabled: boolean;
  onToggleBell: () => void;
  storeName: string;
  onUserUpdated?: (user: User) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  activeTab,
  onSelectTab,
  onLogout,
  onOpenGuestMenu,
  syncing,
  lastSyncedAt,
  onRefresh,
  bellEnabled,
  onToggleBell,
  storeName,
  onUserUpdated,
  children,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const [shiftBusy, setShiftBusy] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const { confirm, toast } = useDialog();
  const mainRef = useRef<HTMLElement | null>(null);

  const isStaffOnly = !user.isSuperAdmin && !user.permissions.manageGeneral && !user.permissions.adminAccounts;

  const handleCheckIn = async () => {
    setShiftBusy(true);
    const res = await apiRequest<{ user?: User }>('checkInShift', {});
    setShiftBusy(false);
    if (!res.ok) {
      toast(res.error || 'Không thể check-in ca làm', 'error');
      return;
    }
    if (res.user && onUserUpdated) onUserUpdated(res.user);
    toast('Đã Check-in vào ca! Bắt đầu nhận thông báo đơn hàng.', 'success');
  };

  const handleCheckOut = async () => {
    const ok = await confirm(
      'Xác nhận tan ca (Check-out)?',
      'Khi tan ca, hệ thống sẽ chốt giờ làm, tự tính tiền theo lương giờ và tạm tắt thông báo đẩy cho bạn.',
      { confirmText: 'Tan ca ngay', cancelText: 'Ở lại ca' }
    );
    if (!ok) return;
    setShiftBusy(true);
    const res = await apiRequest<{ user?: User; durationMinutes?: number; earnedAmount?: number }>('checkOutShift', {});
    setShiftBusy(false);
    if (!res.ok) {
      toast(res.error || 'Không thể check-out', 'error');
      return;
    }
    if (res.user && onUserUpdated) onUserUpdated(res.user);
    const hrs = ((res.durationMinutes || 0) / 60).toFixed(1);
    toast(`Đã tan ca! Làm ${hrs} giờ • Tạm tính ${formatVnd(res.earnedAmount || 0)}`, 'success');
  };

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [activeTab]);

  const isManagerOrAdmin = Boolean(user.permissions.manageGeneral || user.permissions.adminAccounts || user.isSuperAdmin);
  const storeFeatures = Array.isArray(user.storeFeatures) ? user.storeFeatures : null;
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.requireSuperAdmin && !user.isSuperAdmin) return false;
    if (item.requireAdminOrManager && !isManagerOrAdmin) return false;
    if (item.requireGeneral && !user.permissions.manageGeneral && !user.isSuperAdmin) return false;
    if (item.requireAccountAdmin && !user.permissions.adminAccounts && !user.isSuperAdmin) return false;
    // Với tài khoản quán (không phải Super Admin): chỉ hiện đúng 7 quyền mà Super Admin cấp (không cho sửa quy trình/hạn mức/tài liệu)
    if (!user.isSuperAdmin) {
      if (item.id === 'workflows' || item.id === 'documents' || item.id === 'quota' || item.id === 'stores') return false;
      if (storeFeatures && item.id !== 'dashboard') {
        const allowed =
          item.id === 'payroll'
            ? storeFeatures.includes('payroll') || storeFeatures.includes('accounts')
            : storeFeatures.includes(item.id);
        if (!allowed) return false;
      }
    }
    return true;
  });

  const SHORT_LABELS: Record<AppTab, string> = {
    tables: 'Bàn',
    orders: 'Đơn',
    menu: 'Menu',
    dashboard: 'Tổng quan',
    workflows: 'Quy trình',
    documents: 'Tài liệu',
    audit: 'Nhật ký',
    accounts: 'Tài khoản',
    payroll: 'Lương',
    notifications: 'Thông báo',
    stores: 'Các quán',
    quota: 'Hạn mức',
    backup: 'Sao lưu',
  };

  const hasOverflow = visibleItems.length > 5;
  const mobileItems = hasOverflow ? visibleItems.slice(0, 4) : visibleItems;
  const overflowItems = hasOverflow ? visibleItems.slice(4) : [];
  const isOverflowActive = overflowItems.some((i) => i.id === activeTab);

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50">
      {/* Desktop Sidebar: Header/Footer shrink-0, middle menu scrolls */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-900 text-slate-100">
        {/* Top fixed header */}
        <div className="shrink-0 flex items-center gap-3 px-5 py-4 border-b border-slate-800">
          <BrandLogo className="h-9 w-9 rounded-xl shadow-sm" />
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold text-white">{storeName || 'OrderQR'}</div>
            <div className="truncate text-[11px] text-slate-400">Quản lý Order &amp; Bếp</div>
          </div>
        </div>

        {/* Scrollable menu */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-1 thin-scroll">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-200 cursor-pointer ${
                  active
                    ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom fixed footer */}
        <div className="shrink-0 border-t border-slate-800 p-4 space-y-2.5">
          <button
            onClick={onOpenGuestMenu}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-slate-800 transition cursor-pointer"
          >
            <QrCode className="h-3.5 w-3.5" /> Mở giao diện Khách QR
          </button>
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-white">{user.fullName}</div>
              <div className="truncate text-[10px] font-semibold text-amber-400">
                {storeName || 'OrderQR'} - {getUserRoleLabel(user)}
              </div>
            </div>
            <button
              onClick={onLogout}
              title="Đăng xuất"
              className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-rose-400 transition cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        {/* Top bar (Desktop + Mobile) — chừa vùng tai thỏ/Dynamic Island iPhone */}
        <header className="relative shrink-0 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5 sm:px-4 lg:px-6 pt-[calc(8px+env(safe-area-inset-top))] pb-2 lg:py-3">
          {syncing && (
            <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden bg-amber-100/80">
              <div className="sync-progress-bar h-full w-2/5 rounded-full bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500" />
            </div>
          )}
          <div className="flex items-center gap-2 min-w-0">
            <BrandLogo className="lg:hidden h-7 w-7 rounded-lg" />
            <div className="min-w-0">
              <h1 className="truncate text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                {visibleItems.find((i) => i.id === activeTab)?.label || 'Quản trị'}
              </h1>
              <p className="truncate text-[10px] sm:text-[11px] text-slate-500 leading-tight mt-0.5">
                <b className="text-slate-800">{storeName || 'OrderQR'}</b>
                {' - '}
                <b className="text-amber-700">{getUserRoleLabel(user)}</b>
                {' - '}
                <span className="font-semibold text-slate-700">{user.fullName}</span>
                <span className="hidden md:inline text-slate-400">
                  {' '}• Đồng bộ {lastSyncedAt ? formatTimeShort(lastSyncedAt) : '—'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
              title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              className="flex h-11 w-11 sm:h-9 sm:w-auto items-center justify-center rounded-xl border border-slate-200 bg-white sm:px-3 text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-5 w-5 sm:h-3.5 sm:w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-5 w-5 sm:h-3.5 sm:w-3.5 text-slate-700" />
              )}
              <span className="hidden sm:inline ml-1.5 text-xs font-semibold">
                {theme === 'dark' ? 'Sáng' : 'Tối'}
              </span>
            </button>
            <button
              onClick={onToggleBell}
              aria-label={bellEnabled ? 'Tắt thông báo' : 'Bật thông báo'}
              title={bellEnabled ? 'Đang bật chuông báo đơn mới' : 'Bấm để bật chuông báo đơn mới'}
              className={`flex h-11 w-11 sm:h-9 sm:w-auto items-center justify-center sm:gap-1.5 rounded-xl border sm:px-3 text-xs font-bold transition cursor-pointer ${
                bellEnabled
                  ? 'border-amber-400 bg-amber-50 text-amber-900 shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {bellEnabled ? (
                <Bell className="h-5 w-5 sm:h-3.5 sm:w-3.5 text-amber-600 animate-pulse" />
              ) : (
                <BellOff className="h-5 w-5 sm:h-3.5 sm:w-3.5" />
              )}
              <span className="hidden sm:inline">{bellEnabled ? 'Chuông: BẬT' : 'Chuông: TẮT'}</span>
            </button>
            <button
              onClick={onRefresh}
              disabled={syncing}
              aria-label="Đồng bộ dữ liệu"
              title="Đồng bộ dữ liệu"
              className="hidden lg:inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin text-amber-600' : ''}`} />
              <span>{syncing ? 'Đang đồng bộ...' : 'Đồng bộ'}</span>
            </button>
            {!hasOverflow && (
              <button
                onClick={onLogout}
                aria-label="Đăng xuất"
                title="Đăng xuất"
                className="lg:hidden flex h-11 w-11 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition cursor-pointer"
              >
                <LogOut className="h-5 w-5" />
              </button>
            )}
          </div>
        </header>

        {/* Scrollable view body — chừa đủ khoảng trống đáy để thanh công cụ mobile không bao giờ đè lên nội dung cuối */}
        <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-4 lg:p-6 pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-8 thin-scroll">
          {isStaffOnly && (
            user.isOnShift ? (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
                  <div className="min-w-0">
                    <span className="font-extrabold text-emerald-900">Đang trong ca</span>
                    <span className="hidden sm:inline text-emerald-700 ml-1.5">• Đang nhận thông báo đơn</span>
                  </div>
                </div>
                <button
                  disabled={shiftBusy}
                  onClick={() => void handleCheckOut()}
                  className="shrink-0 h-9 rounded-xl border border-rose-300 bg-white px-3 text-xs font-extrabold text-rose-700 hover:bg-rose-50 disabled:opacity-60 cursor-pointer"
                >
                  {shiftBusy ? 'Đang lưu...' : 'Tan ca'}
                </button>
              </div>
            ) : (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs">
                <div className="min-w-0">
                  <div className="font-extrabold text-amber-950">Bạn đang ngoài ca — Chưa nhận thông báo</div>
                  <div className="text-[11px] text-amber-800 mt-0.5">
                    Bấm Check-in để bắt đầu tính giờ làm &amp; nhận đơn mới.
                  </div>
                </div>
                <button
                  disabled={shiftBusy}
                  onClick={() => void handleCheckIn()}
                  className="shrink-0 h-9 rounded-xl bg-emerald-600 px-3.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer shadow-xs"
                >
                  {shiftBusy ? 'Đang vào ca...' : 'Check-in vào ca'}
                </button>
              </div>
            )
          )}
          {children}
        </main>

        {/* Mobile Bottom Navigation — z-20 để mọi modal/sheet z-50 luôn phủ lên trên cả thanh công cụ */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-20 flex items-center justify-around border-t border-slate-200/80 bg-white/95 backdrop-blur-md px-1.5 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,23,42,0.05)] no-print">
          {mobileItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition-colors duration-200 cursor-pointer ${
                  active ? 'text-amber-600 bg-amber-50/90' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {active && (
                  <span className="absolute -top-1.5 h-0.5 w-6 rounded-full bg-amber-500" />
                )}
                <Icon className="h-4 w-4" />
                <span className="truncate">{SHORT_LABELS[item.id] || item.label}</span>
              </button>
            );
          })}
          {hasOverflow && (
            <button
              onClick={() => setMoreOpen(true)}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[10px] font-bold transition cursor-pointer ${
                isOverflowActive ? 'text-amber-600 bg-amber-50' : 'text-slate-500'
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
              <span>Thêm</span>
            </button>
          )}
        </nav>

        {/* Mobile More Drawer — trượt mượt chuẩn native sheet */}
        <AnimatePresence>
          {moreOpen && (
            <motion.div
              data-fm-modal="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="lg:hidden fixed inset-0 z-[60] flex items-end bg-slate-950/56 backdrop-blur-md"
              onClick={() => setMoreOpen(false)}
            >
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 34 }}
                className="w-full rounded-t-3xl bg-white p-4 pb-[max(16px,env(safe-area-inset-bottom))] shadow-2xl space-y-3"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-slate-200" />
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900">Mục khác</h3>
                  <button
                    aria-label="Đóng menu"
                    onClick={() => setMoreOpen(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {overflowItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          onSelectTab(item.id);
                          setMoreOpen(false);
                        }}
                        className={`h-[84px] flex flex-col items-center justify-center gap-2 rounded-2xl border text-xs font-bold transition cursor-pointer ${
                          active
                            ? 'border-amber-400 bg-amber-50 text-amber-800'
                            : 'border-slate-200 bg-slate-50 text-slate-900'
                        }`}
                      >
                        <Icon className="h-6 w-6" />
                        <span className="truncate max-w-full px-1">{SHORT_LABELS[item.id] || item.label}</span>
                      </button>
                    );
                  })}
                  <button
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenGuestMenu();
                    }}
                    className="h-[84px] flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 text-slate-900 text-xs font-bold transition cursor-pointer"
                  >
                    <QrCode className="h-6 w-6" />
                    <span>Menu QR</span>
                  </button>
                </div>
                <button
                  onClick={() => {
                    setMoreOpen(false);
                    onLogout();
                  }}
                  className="w-full h-12 rounded-xl border border-rose-300 bg-white text-sm font-extrabold text-rose-700 hover:bg-rose-50 transition cursor-pointer"
                >
                  Đăng xuất
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
