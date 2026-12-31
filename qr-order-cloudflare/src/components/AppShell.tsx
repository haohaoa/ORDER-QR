import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Bell,
  BellOff,
  ClipboardList,
  DatabaseBackup,
  FileText,
  GitBranch,
  History,
  LayoutDashboard,
  LocateFixed,
  LogOut,
  MapPin,
  Moon,
  MoreHorizontal,
  Printer,
  QrCode,
  RefreshCw,
  Settings,
  Shield,
  Store,
  Sun,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { AppTab, User } from '../types';
import { apiRequest } from '../services/api';
import { formatTimeShort, formatVnd, getUserRoleLabel } from '../utils/format';
import { getSavedPrinterInfo, type SavedPrinterInfo } from '../utils/printReceipt';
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
  { id: 'payroll', label: 'Chấm công & Lương', icon: Banknote, requireAdminOrManager: true },
  { id: 'notifications', label: 'Thông báo điện thoại', icon: Bell },
  { id: 'settings', label: 'Cài đặt & Máy in', icon: Settings },
  { id: 'stores', label: 'Quản lý Quán', icon: Store, requireSuperAdmin: true },
  { id: 'quota', label: 'Hạn mức', icon: Activity, requireGeneral: true },
  { id: 'backup', label: 'Sao lưu Excel', icon: DatabaseBackup, requireGeneral: true },
];

interface AppShellProps {
  user: User;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onLogout: () => void;
  onForceLogout?: (reason?: string) => void;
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

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  activeTab,
  onSelectTab,
  onLogout,
  onForceLogout,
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
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'checking' | 'ok' | 'denied' | 'unsupported'>('idle');
  const [gpsError, setGpsError] = useState('');
  const [outOfRangeInfo, setOutOfRangeInfo] = useState<{
    distance: number;
    radius: number;
    minutesOut: number;
  } | null>(null);
  const [manualOutTime, setManualOutTime] = useState<string>(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [manualOutReason, setManualOutReason] = useState<string>('');
  const [manualOutBusy, setManualOutBusy] = useState<boolean>(false);
  const [connectedPrinter, setConnectedPrinter] = useState<SavedPrinterInfo | null>(() => getSavedPrinterInfo());
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const syncPrinter = () => setConnectedPrinter(getSavedPrinterInfo());
    window.addEventListener('orderqr-printer-changed', syncPrinter);
    window.addEventListener('storage', syncPrinter);
    return () => {
      window.removeEventListener('orderqr-printer-changed', syncPrinter);
      window.removeEventListener('storage', syncPrinter);
    };
  }, []);
  const { confirm, toast } = useDialog();
  const mainRef = useRef<HTMLElement | null>(null);
  const kickedRef = useRef(false);

  const autoOutNoticeKey = `orderqr_auto_out_notice_${user.id}`;
  const [autoOutNotice, setAutoOutNotice] = useState<string>(() => {
    try {
      return localStorage.getItem(`orderqr_auto_out_notice_${user.id}`) || '';
    } catch {
      return '';
    }
  });
  const endingShiftRef = useRef(false);

  const isStaffOnly = !user.isSuperAdmin && !user.permissions.manageGeneral && !user.permissions.adminAccounts;
  const storeGps = user.storeGps;
  const gpsEnabled = Boolean(storeGps?.enabled);

  useEffect(() => {
    try {
      setAutoOutNotice(localStorage.getItem(autoOutNoticeKey) || '');
    } catch {
      setAutoOutNotice('');
    }
    endingShiftRef.current = false;
  }, [autoOutNoticeKey]);

  const endShiftWithNotice = async (reason: string, callCheckoutApi: boolean) => {
    if (endingShiftRef.current) return;
    endingShiftRef.current = true;
    try {
      localStorage.setItem(autoOutNoticeKey, reason);
      localStorage.removeItem(`orderqr_out_since_${user.id}`);
      localStorage.removeItem(`orderqr_last_in_${user.id}`);
    } catch {
      // ignore storage errors
    }
    setAutoOutNotice(reason);
    setOutOfRangeInfo(null);

    if (callCheckoutApi) {
      const res = await apiRequest<{ user?: User }>('checkOutShift', {
        note: 'Tự động kết thúc ca (tắt định vị GPS)',
      });
      if (res.ok && res.user && onUserUpdated) {
        onUserUpdated(res.user);
      } else if (onUserUpdated) {
        onUserUpdated({ ...user, isOnShift: false, outOfRangeSince: '' });
      }
    } else if (onUserUpdated) {
      onUserUpdated({ ...user, isOnShift: false, outOfRangeSince: '' });
    }
    toast(reason, 'warning');
  };

  const getCurrentCoords = (): Promise<{ ok: true; lat: number; lng: number; accuracy: number } | { ok: false; denied: boolean; message: string }> =>
    new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        resolve({ ok: false, denied: false, message: 'Thiết bị hoặc trình duyệt không hỗ trợ định vị GPS.' });
        return;
      }

      const formatErr = (err: GeolocationPositionError) => {
        const denied = err.code === err.PERMISSION_DENIED;
        if (denied) {
          return {
            ok: false as const,
            denied: true,
            message: 'Trình duyệt đang chặn quyền Vị trí. Bấm biểu tượng ổ khóa cạnh địa chỉ web → Quyền → Vị trí → Cho phép.',
          };
        }
        if (err.code === err.POSITION_UNAVAILABLE) {
          return {
            ok: false as const,
            denied: false,
            message: 'Thiết bị chưa nhận được tín hiệu GPS (thử bật Wi-Fi hoặc di chuyển ra gần cửa sổ).',
          };
        }
        return {
          ok: false as const,
          denied: false,
          message: 'Lấy vị trí quá lâu (hết thời gian chờ). Vui lòng bấm Check-in lại!',
        };
      };

      // Thử chế độ chính xác cao trước; nếu lỗi tín hiệu/timeout thì tự động fallback sang Wi-Fi/mạng di động (ổn định hơn trong nhà & trên máy tính)
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            ok: true,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 0),
          });
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            resolve(formatErr(err));
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (pos2) => {
              resolve({
                ok: true,
                lat: pos2.coords.latitude,
                lng: pos2.coords.longitude,
                accuracy: Math.round(pos2.coords.accuracy || 0),
              });
            },
            (err2) => {
              resolve(formatErr(err2));
            },
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
          );
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
      );
    });

  const checkShiftLocation = async () => {
    if (!isStaffOnly || !user.isOnShift || !gpsEnabled || !storeGps) return;
    const loc = await getCurrentCoords();
    if (!loc.ok) {
      if (loc.denied) {
        // Trên iPhone Safari / PWA, khi vừa thoát app vào lại có thể tạm báo PERMISSION_DENIED.
        // Tuyệt đối KHÔNG tự gọi checkOutShift kết thúc ca ngay — chỉ tạm khóa màn hình yêu cầu kiểm tra lại GPS.
        setGpsStatus('denied');
        setGpsError(loc.message);
      }
      return;
    }
    setGpsStatus('ok');
    setGpsError('');

    // Bỏ qua sai số GPS thô (Wi-Fi/cột sóng trong nhà > 150m) để tránh báo nhầm nhân viên rời quán khi vẫn đứng đúng chỗ!
    if (loc.accuracy > 150) {
      return;
    }

    // Tự đối chiếu tọa độ ngay trên FE (0 request lên server khi nhân viên vẫn ở trong quán!)
    const dist = Math.round(haversineMeters(loc.lat, loc.lng, storeGps.lat, storeGps.lng));
    const effectiveDist = Math.max(0, dist - Math.min(loc.accuracy, 100));
    const radius = storeGps.radius || 150;
    const outKey = `orderqr_out_since_${user.id}`;
    const lastInKey = `orderqr_last_in_${user.id}`;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (effectiveDist <= radius) {
      try {
        localStorage.setItem(lastInKey, nowIso);
        localStorage.removeItem(outKey);
      } catch {
        // ignore storage errors
      }
      setOutOfRangeInfo(null);
      return;
    }

    // Đang ở ngoài phạm vi quán -> HIỆN NGAY khung nhập giờ tan ca + lý do (KHÔNG tự ý chốt sai giờ!).
    // Nếu nhân viên chỉ chạy ra ngoài có việc gấp rồi quay lại quán, vòng lặp 30s (hoặc mở lại app)
    // sẽ tự động phát hiện đúng vị trí và ẩn khung cảnh báo này đi.
    let outSince = '';
    let lastIn = '';
    try {
      outSince = localStorage.getItem(outKey) || '';
      lastIn = localStorage.getItem(lastInKey) || '';
      if (!outSince) {
        localStorage.setItem(outKey, nowIso);
        outSince = nowIso;
      }
    } catch {
      // ignore
    }

    const refIso = outSince || lastIn || user.lastCheckInAt || nowIso;
    const refMs = new Date(refIso).getTime();
    const elapsedMin = Number.isFinite(refMs) ? (nowMs - refMs) / 60000 : 0;

    setOutOfRangeInfo((prev) => {
      if (!prev) {
        const d = lastIn ? new Date(lastIn) : new Date(nowMs);
        if (Number.isFinite(d.getTime())) {
          setManualOutTime(
            `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
          );
        }
      }
      return {
        distance: dist,
        radius,
        minutesOut: Math.max(0, Math.floor(elapsedMin)),
      };
    });
  };

  const handleManualOutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const reason = manualOutReason.trim();
    if (!reason) {
      toast('Vui lòng nhập hoặc chọn lý do quên tan ca.', 'warning');
      return;
    }
    const [hh, mm] = manualOutTime.split(':').map((n) => Number(n));
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) {
      toast('Vui lòng chọn giờ tan ca hợp lệ.', 'warning');
      return;
    }
    const now = new Date();
    const target = new Date(now);
    target.setHours(hh, mm, 0, 0);
    // Nếu chọn giờ lớn hơn giờ hiện tại (ví dụ ca đêm qua ngày mới), lùi về hôm qua
    if (target.getTime() > now.getTime()) {
      target.setDate(target.getDate() - 1);
    }
    setManualOutBusy(true);
    const res = await apiRequest<{ user?: User; durationMinutes?: number; earnedAmount?: number }>('checkOutShift', {
      isManualOut: true,
      manualCheckOutAt: target.toISOString(),
      manualReason: reason,
    });
    setManualOutBusy(false);
    if (!res.ok) {
      toast(res.error || 'Không thể lưu giờ tan ca nhập tay', 'error');
      return;
    }
    try {
      localStorage.removeItem(`orderqr_last_in_${user.id}`);
      localStorage.removeItem(`orderqr_out_since_${user.id}`);
      localStorage.removeItem(autoOutNoticeKey);
    } catch {
      // ignore
    }
    setOutOfRangeInfo(null);
    setManualOutReason('');
    setAutoOutNotice('');
    if (res.user && onUserUpdated) onUserUpdated(res.user);
    const hrs = ((res.durationMinutes || 0) / 60).toFixed(1);
    toast(`Đã gửi giờ tan ca nhập tay (${manualOutTime} • ${hrs}h). Chủ quán sẽ xem ghi chú lý do!`, 'success');
  };

  useEffect(() => {
    kickedRef.current = false;
  }, [user.id]);

  // Chỉ theo dõi vị trí & quyền GPS khi nhân viên ĐÃ CHECK-IN (không tự chặn trước khi bấm Check-in)
  useEffect(() => {
    if (!isStaffOnly || !user.isOnShift || !gpsEnabled) {
      setOutOfRangeInfo(null);
      return;
    }

    let permStatus: PermissionStatus | null = null;
    const onPermChange = () => {
      if (!permStatus) return;
      if (permStatus.state === 'denied') {
        // Chỉ tạm khóa màn hình yêu cầu kiểm tra lại GPS, KHÔNG tự động kết thúc ca khi trình duyệt iOS chớp quyền
        setGpsStatus('denied');
        setGpsError('Trình duyệt đang chặn quyền Vị trí. Vui lòng bật lại GPS rồi bấm "Đã bật GPS — Kiểm tra lại".');
      } else if (permStatus.state === 'granted') {
        setGpsStatus('ok');
        setGpsError('');
        void checkShiftLocation();
      }
    };
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((ps) => {
          permStatus = ps;
          ps.addEventListener('change', onPermChange);
        })
        .catch(() => null);
    }

    // Chờ nhẹ 600ms khi vừa mở lại app trên iOS để hệ thống kịp khôi phục tín hiệu GPS
    const initTimer = window.setTimeout(() => {
      void checkShiftLocation();
    }, 600);

    // Tự kiểm tra vị trí mỗi 30 giây — khi nhân viên quay lại đúng vị trí quán thì cảnh báo tự mất ngay!
    const id = window.setInterval(() => {
      void checkShiftLocation();
    }, 30_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        window.setTimeout(() => void checkShiftLocation(), 600);
      }
    };
    const onFocus = () => {
      window.setTimeout(() => void checkShiftLocation(), 600);
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
      if (permStatus) permStatus.removeEventListener('change', onPermChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStaffOnly, user.isOnShift, gpsEnabled, user.id]);

  const handleCheckIn = async () => {
    setShiftBusy(true);
    setGpsError('');
    let coords: { lat?: number; lng?: number } = {};
    if (gpsEnabled && isStaffOnly) {
      setGpsStatus('checking');
      const loc = await getCurrentCoords();
      if (!loc.ok) {
        setGpsStatus(loc.denied ? 'denied' : 'unsupported');
        setGpsError(loc.message);
        setShiftBusy(false);
        toast(loc.message, 'error');
        return;
      }
      setGpsStatus('ok');
      coords = { lat: loc.lat, lng: loc.lng };
    }
    const res = await apiRequest<{ user?: User }>('checkInShift', coords);
    setShiftBusy(false);
    if (!res.ok) {
      const msg = res.error || 'Không thể check-in ca làm';
      setGpsError(msg);
      toast(msg, 'error');
      return;
    }
    setGpsError('');
    setAutoOutNotice('');
    endingShiftRef.current = false;
    try {
      localStorage.setItem(`orderqr_last_in_${user.id}`, new Date().toISOString());
      localStorage.removeItem(`orderqr_out_since_${user.id}`);
      localStorage.removeItem(autoOutNoticeKey);
    } catch {
      // ignore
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
    try {
      localStorage.removeItem(`orderqr_last_in_${user.id}`);
      localStorage.removeItem(`orderqr_out_since_${user.id}`);
      localStorage.removeItem(autoOutNoticeKey);
    } catch {
      // ignore
    }
    setAutoOutNotice('');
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
      if (storeFeatures && item.id !== 'dashboard' && item.id !== 'settings') {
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
    settings: 'Cài đặt',
    stores: 'Các quán',
    quota: 'Hạn mức',
    backup: 'Sao lưu',
  };

  const hasOverflow = visibleItems.length > 5;
  const mobileItems = hasOverflow ? visibleItems.slice(0, 4) : visibleItems;
  const overflowItems = hasOverflow ? visibleItems.slice(4) : [];
  const isOverflowActive = overflowItems.some((i) => i.id === activeTab);

  // Màn hình khóa toàn phần cho NHÂN VIÊN chưa Check-in vào ca:
  // Không hiển thị đơn, bàn, menu để tránh thao tác duyệt món lung tung & không nhận thông báo khi ngoài ca.
  if (isStaffOnly && !user.isOnShift) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 px-4 py-6 pt-[calc(24px+env(safe-area-inset-top))] pb-[calc(24px+env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between max-w-md w-full mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="h-9 w-9 rounded-xl shadow-xs shrink-0" />
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold text-slate-900">{storeName || 'OrderQR'}</div>
              <div className="truncate text-[11px] font-semibold text-amber-700">{getUserRoleLabel(user)}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-extrabold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center py-6">
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl space-y-5 text-center"
          >
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 shadow-inner">
              {gpsEnabled ? <MapPin className="h-8 w-8" /> : <ClipboardList className="h-8 w-8" />}
            </div>

            <div className="space-y-1.5">
              <div
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                  autoOutNotice
                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    autoOutNotice ? 'bg-rose-500' : 'bg-slate-400'
                  }`}
                />
                {autoOutNotice ? 'Đã kết thúc ca' : 'Bạn đang ngoài ca làm việc'}
              </div>
              <h1 className="text-xl font-black text-slate-900">Xin chào, {user.fullName}</h1>
              <p className="text-xs leading-relaxed text-slate-500">
                Vui lòng <b>Check-in vào ca</b> để mở màn hình đơn hàng và bắt đầu nhận thông báo đơn mới.
                Khi chưa vào ca, hệ thống sẽ ẩn toàn bộ đơn &amp; tắt thông báo cho bạn.
              </p>
            </div>

            {autoOutNotice && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-left text-xs text-amber-950">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div className="leading-relaxed">
                  <b>Thông báo kết thúc ca:</b> {autoOutNotice}
                </div>
              </div>
            )}

            {gpsEnabled ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-left text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-extrabold text-emerald-900">
                  <LocateFixed className="h-4 w-4 text-emerald-600 shrink-0" />
                  Chấm công GPS đang bật (bán kính {storeGps?.radius || 150}m)
                </div>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  Bấm <b>Check-in vào ca ngay</b> để hệ thống kiểm tra vị trí của bạn tại quán.
                </p>
                {gpsError && (
                  <div className="mt-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">
                    {gpsError}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
                Quán chưa bật định vị GPS — giờ làm của bạn vẫn được ghi nhận đầy đủ khi bấm Check-in &amp; Tan ca.
              </div>
            )}

            <button
              type="button"
              disabled={shiftBusy}
              onClick={() => void handleCheckIn()}
              className="w-full h-12 rounded-2xl bg-emerald-600 text-sm font-black text-white shadow-md shadow-emerald-600/20 hover:bg-emerald-700 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {shiftBusy ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>{gpsEnabled ? 'Đang kiểm tra vị trí GPS...' : 'Đang vào ca...'}</span>
                </>
              ) : (
                <>
                  <LocateFixed className="h-4 w-4" />
                  <span>{autoOutNotice ? 'Check-in lại vào ca' : 'Check-in vào ca ngay'}</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-slate-400">
              Lưu ý: Khi hết ca nhớ bấm <b>Tan ca</b> để hệ thống tính đúng giờ làm việc.
            </p>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50">
      {/* Khung cảnh báo khi nhân viên đang ở NGOÀI PHẠM VI QUÁN:
          Bắt nhập giờ tan ca thực tế + lý do để chủ quán nắm rõ (tự biến mất khi quay lại đúng vị trí quán!) */}
      {isStaffOnly && user.isOnShift && gpsEnabled && outOfRangeInfo && gpsStatus !== 'denied' && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-4">
          <form
            onSubmit={(e) => void handleManualOutSubmit(e)}
            className="w-full max-w-sm rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-amber-200 space-y-4"
          >
            <div className="text-center space-y-1.5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
                <MapPin className="h-6 w-6" />
              </div>
              <h2 className="text-base sm:text-lg font-black text-slate-900">
                Bạn đang ở ngoài vị trí quán
              </h2>
              <p className="text-[11px] leading-relaxed text-slate-600">
                Hiện cách quán khoảng <b>{outOfRangeInfo.distance}m</b> (bán kính cho phép{' '}
                <b>{outOfRangeInfo.radius}m</b>). Nếu bạn <b>chỉ ra ngoài có việc gấp</b>, khi quay lại quán
                khung này sẽ <b>tự động tắt</b>. Nếu đã về mà quên tan ca, vui lòng nhập giờ &amp; lý do:
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Giờ tan ca thực tế
                </label>
                <input
                  type="time"
                  required
                  value={manualOutTime}
                  onChange={(e) => setManualOutTime(e.target.value)}
                  className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3 text-base font-extrabold text-slate-900 tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Lý do quên tan ca
                </label>
                <textarea
                  rows={2}
                  required
                  value={manualOutReason}
                  onChange={(e) => setManualOutReason(e.target.value)}
                  placeholder="Nhập lý do để chủ quán kiểm tra..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="submit"
                disabled={manualOutBusy}
                className="w-full h-11 rounded-xl bg-rose-600 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer shadow-xs"
              >
                {manualOutBusy ? 'Đang lưu...' : 'Xác nhận tan ca (gửi lý do)'}
              </button>
              <button
                type="button"
                onClick={() => void checkShiftLocation()}
                className="w-full h-10 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Tôi đã về quán — Kiểm tra lại vị trí
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Khóa màn hình nếu nhân viên đã vào ca nhưng tắt Vị trí (GPS) khi quán đang bật chấm công GPS */}
      {isStaffOnly && user.isOnShift && gpsEnabled && (gpsStatus === 'denied' || gpsStatus === 'unsupported') && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
              <AlertTriangle className="h-7 w-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-black text-slate-900">Cần bật Vị trí (GPS)</h2>
              <p className="text-xs leading-relaxed text-slate-600">
                {gpsError || 'Quán yêu cầu bật vị trí trong suốt ca làm việc. Hãy bật quyền Vị trí để tiếp tục thao tác.'}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => void checkShiftLocation()}
                className="h-11 rounded-xl bg-amber-400 text-xs font-extrabold text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                Đã bật GPS — Kiểm tra lại
              </button>
              <button
                type="button"
                disabled={shiftBusy}
                onClick={() => void handleCheckOut()}
                className="h-11 rounded-xl border border-rose-300 bg-rose-50 text-xs font-extrabold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                Tan ca ngay
              </button>
            </div>
          </div>
        </div>
      )}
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
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-[color,background-color,box-shadow,transform] duration-180 cursor-pointer ${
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
                <span className="hidden md:inline text-slate-400 tabular-nums">
                  {' '}• Đồng bộ {lastSyncedAt ? formatTimeShort(lastSyncedAt) : '—'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {connectedPrinter && (
              <button
                type="button"
                onClick={() => onSelectTab('settings')}
                title={`Máy in đã kết nối: ${connectedPrinter.name} (Bấm để kiểm tra)`}
                className="inline-flex h-11 sm:h-9 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 sm:px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100 transition cursor-pointer max-w-[160px] sm:max-w-[210px]"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
                <Printer className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0 text-emerald-700" />
                <span className="hidden sm:inline truncate">{connectedPrinter.name}</span>
              </button>
            )}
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

        {/* Scrollable view body — căn giữa đều trên màn hình máy tính, chừa đáy an toàn trên mobile */}
        <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-4 lg:p-6 pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-8 thin-scroll">
          <div className="mx-auto w-full max-w-7xl">
          {isStaffOnly && user.isOnShift && (
            <div className="mb-3 space-y-2">
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
                  <div className="min-w-0">
                    <span className="font-extrabold text-emerald-900">Đang trong ca</span>
                    <span className="hidden sm:inline text-emerald-700 ml-1.5">
                      • {gpsEnabled ? 'Đang bật GPS chấm công' : 'Đang nhận thông báo đơn'}
                    </span>
                    <span className="sm:hidden block text-[10px] text-emerald-700">
                      Nhớ bấm Tan ca khi hết giờ làm
                    </span>
                  </div>
                </div>
                <button
                  disabled={shiftBusy}
                  onClick={() => void handleCheckOut()}
                  className="shrink-0 h-9 rounded-xl border border-rose-300 bg-white px-3.5 text-xs font-extrabold text-rose-700 hover:bg-rose-50 disabled:opacity-60 cursor-pointer shadow-2xs"
                >
                  {shiftBusy ? 'Đang lưu...' : 'Tan ca'}
                </button>
              </div>
              {outOfRangeInfo && (
                <div className="flex items-start gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <b>Cảnh báo ngoài phạm vi quán ({outOfRangeInfo.distance}m / {outOfRangeInfo.radius}m):</b>{' '}
                    Đã rời quán khoảng <b>{outOfRangeInfo.minutesOut} phút</b>. Nếu không quay lại trong{' '}
                    <b>{Math.max(1, 15 - outOfRangeInfo.minutesOut)} phút</b>, hệ thống sẽ cảnh báo chủ quán và tự động tan ca cho bạn.
                  </div>
                </div>
              )}
            </div>
          )}
          {children}
          </div>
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
                className={`relative flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition-[color,background-color,transform] duration-180 cursor-pointer ${
                  active ? 'text-amber-600 bg-amber-50/90' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {active && (
                  <span className="absolute -top-1.5 h-0.5 w-7 rounded-full bg-amber-500" />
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
