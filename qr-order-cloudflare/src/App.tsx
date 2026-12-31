import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { Lock } from 'lucide-react';
import { playOrderChime, unlockOrderBell } from './utils/sound';
import { AppDialogProvider, useDialog } from './components/AppDialogProvider';
import { AppShell } from './components/AppShell';
import { AuthView } from './components/AuthView';
import { BrandSplash } from './components/BrandSplash';
import { GuestOrderView } from './components/GuestOrderView';
import { SuperAdminShell } from './components/SuperAdminShell';
import { SuperDashboardView } from './components/SuperDashboardView';
import { SuperStorePicker } from './components/SuperStorePicker';
import { TabSkeleton } from './components/TabSkeleton';
import { AccountsTab } from './components/tabs/AccountsTab';
import { AuditTab } from './components/tabs/AuditTab';
import { BackupTab } from './components/tabs/BackupTab';
import { DashboardTab } from './components/tabs/DashboardTab';
import { DocumentsTab } from './components/tabs/DocumentsTab';
import { MenuTab } from './components/tabs/MenuTab';
import { OrdersTab } from './components/tabs/OrdersTab';
import { PayrollTab } from './components/tabs/PayrollTab';
import { TablesTab } from './components/tabs/TablesTab';
import { PushNotificationsTab } from './components/tabs/PushNotificationsTab';
import { SettingsTab } from './components/tabs/SettingsTab';
import { PushSetupGate } from './components/PushSetupGate';
import { applyAppPrefs, getAppPrefs } from './utils/appPrefs';
import { getActiveBluetoothDevice, getSavedPrinterInfo, printReceipt } from './utils/printReceipt';
import { printViaRawBt, printViaWebBluetooth } from './utils/escpos';
import { QuotaTab } from './components/tabs/QuotaTab';
import { StoresTab } from './components/tabs/StoresTab';
import { WorkflowsTab } from './components/tabs/WorkflowsTab';
import {
  apiRequest,
  getActiveStoreId,
  getActiveStoreName,
  getGuestStoreSlugFromUrl,
  getSavedToken,
  setActiveStore,
  setSavedToken,
} from './services/api';
import type {
  Announcement,
  AppTab,
  AuditLog,
  DocumentItem,
  MenuCategory,
  MenuItem,
  Order,
  PushSubscriptionItem,
  StoreItem,
  StoreSettings,
  TableItem,
  User,
  Workflow,
} from './types';
import { getActiveWorkflowSteps, hasAnyWritePermission } from './utils/format';
import { CACHE_KEYS, readCache, removeCache, writeCache } from './utils/cache';
import {
  detectDeviceLabel,
  isPushOptedOut,
  isPushSupported,
  subscribeCurrentDevice,
} from './utils/push';

interface StaffWorkspaceCache {
  user?: User | null;
  activeTab?: AppTab;
  settings?: StoreSettings | null;
  appUrl?: string;
  tables?: TableItem[];
  categories?: MenuCategory[];
  menu?: MenuItem[];
  workflows?: Workflow[];
  orders?: Order[];
  announcements?: Announcement[];
  documents?: DocumentItem[];
  auditLogs?: AuditLog[];
  users?: User[];
  vapidPublicKey?: string;
  pushSubscriptions?: PushSubscriptionItem[];
  lastSyncedAt?: string;
}

declare global {
  interface Window {
    __GAS_TABLE_PARAM__?: string;
    __GAS_APP_URL__?: string;
  }
}

function getTableParam(): string {
  try {
    if (window.__GAS_TABLE_PARAM__) return window.__GAS_TABLE_PARAM__;
    return new URLSearchParams(window.location.search).get('table') || '';
  } catch {
    return '';
  }
}

function getTabFromUrl(urlStr?: string): AppTab | null {
  try {
    const search = urlStr ? new URL(urlStr, window.location.origin).search : window.location.search;
    const raw = new URLSearchParams(search).get('tab') || '';
    const allowed: AppTab[] = [
      'dashboard',
      'orders',
      'menu',
      'tables',
      'workflows',
      'documents',
      'audit',
      'accounts',
      'payroll',
      'notifications',
      'settings',
      'stores',
      'quota',
      'backup',
    ];
    return allowed.includes(raw as AppTab) ? (raw as AppTab) : null;
  } catch {
    return null;
  }
}

const MainApp: React.FC = () => {
  const { confirm, toast } = useDialog();
  const [tableParam] = useState(getTableParam);

  const initialStaffCache = useRef<StaffWorkspaceCache | null>(
    !getTableParam() && getSavedToken()
      ? readCache<StaffWorkspaceCache>(CACHE_KEYS.STAFF_WORKSPACE)
      : null
  ).current;

  const [view, setView] = useState<'booting' | 'guest' | 'login' | 'staff'>(() => {
    if (getTableParam() || getGuestStoreSlugFromUrl()) return 'guest';
    // Nếu đã có bộ nhớ tạm nhân viên + token -> vào THẲNG màn hình làm việc (0ms), đồng bộ ngầm bên dưới!
    if (initialStaffCache?.user && getSavedToken()) return 'staff';
    if (getSavedToken()) return 'booting';
    return 'guest';
  });
  const [superStoreId, setSuperStoreId] = useState<string>(() => getActiveStoreId());
  const [superStoreName, setSuperStoreName] = useState<string>(() => getActiveStoreName());
  const [user, setUser] = useState<User | null>(() => initialStaffCache?.user || null);
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    const urlTab = getTabFromUrl();
    if (urlTab) return urlTab;
    if (initialStaffCache?.activeTab) return initialStaffCache.activeTab;
    const u = initialStaffCache?.user;
    if (u && !u.permissions.manageGeneral && !u.permissions.adminAccounts) return 'tables';
    return 'dashboard';
  });
  const [syncing, setSyncing] = useState(false);
  const [tabLoading, setTabLoading] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(() => initialStaffCache?.lastSyncedAt || '');
  const [bellEnabled, setBellEnabled] = useState(true);
  const lastVersionRef = useRef<string>('');
  const bellEnabledRef = useRef(true);
  bellEnabledRef.current = bellEnabled;
  const canReceiveOrderAlertsRef = useRef(true);

  // Tự áp dụng Font chữ & Kích thước chữ đã lưu khi mở app
  useEffect(() => {
    applyAppPrefs(getAppPrefs());
  }, []);

  // Tự động mở khóa âm thanh trình duyệt ngay ở lần chạm/bấm đầu tiên
  useEffect(() => {
    const unlockOnce = () => {
      unlockOrderBell();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true });
    window.addEventListener('keydown', unlockOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  const [settings, setSettings] = useState<StoreSettings | null>(() => initialStaffCache?.settings || null);
  const [appUrl, setAppUrl] = useState<string>(() =>
    initialStaffCache?.appUrl || (typeof window !== 'undefined' ? window.__GAS_APP_URL__ || '' : '')
  );
  const [tables, setTables] = useState<TableItem[]>(() => initialStaffCache?.tables || []);
  const [categories, setCategories] = useState<MenuCategory[]>(() => initialStaffCache?.categories || []);
  const [menu, setMenu] = useState<MenuItem[]>(() => initialStaffCache?.menu || []);
  const [workflows, setWorkflows] = useState<Workflow[]>(() => initialStaffCache?.workflows || []);
  const [orders, setOrders] = useState<Order[]>(() => initialStaffCache?.orders || []);
  const [announcements, setAnnouncements] = useState<Announcement[]>(() => initialStaffCache?.announcements || []);
  const [documents, setDocuments] = useState<DocumentItem[]>(() => initialStaffCache?.documents || []);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => initialStaffCache?.auditLogs || []);
  const [users, setUsers] = useState<User[]>(() => initialStaffCache?.users || []);
  const [vapidPublicKey, setVapidPublicKey] = useState<string>(() => initialStaffCache?.vapidPublicKey || '');
  const [pushSubscriptions, setPushSubscriptions] = useState<PushSubscriptionItem[]>(
    () => initialStaffCache?.pushSubscriptions || []
  );

  // Tự động in phiếu bếp / tem dán ly khi có đơn mới chuyển xuống bước Bếp / Pha chế (nếu đã bật trong Cài đặt)
  const seenKitchenIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (view !== 'staff' || !user) {
      seenKitchenIdsRef.current = null;
      return;
    }
    const kitchenOrders = orders.filter(
      (o) => o.status === 'processing' && o.currentStepId === 'kitchen'
    );
    if (seenKitchenIdsRef.current === null) {
      seenKitchenIdsRef.current = new Set(kitchenOrders.map((o) => o.id));
      return;
    }
    const newOnes = kitchenOrders.filter((o) => !seenKitchenIdsRef.current!.has(o.id));
    for (const o of kitchenOrders) seenKitchenIdsRef.current.add(o.id);
    if (!newOnes.length) return;

    const prefs = getAppPrefs();
    if (!prefs.autoPrintKitchen) return;

    const target = newOnes[0];
    const autoPayload = {
      docType: prefs.kitchenPrintMode,
      paperSize: prefs.kitchenPaperSize,
      copies: prefs.kitchenCopies,
      storeName: superStoreName || settings?.storeName || 'OrderQR',
      titleCode: target.orderCode,
      tableName: target.tableName,
      guestName: target.guestName,
      createdAt: target.createdAt,
      note: target.note,
      items: target.items,
      subtotal: target.subtotal,
      discount: target.discount,
      total: target.total,
      printedBy: `${user.fullName} (Tự động)`,
    };
    const pInfo = getSavedPrinterInfo();
    toast(`Đang tự động in ${prefs.kitchenPrintMode === 'cup_label' ? 'tem dán ly' : 'phiếu bếp'}: ${target.orderCode}`, 'info');
    if (pInfo?.type === 'rawbt') {
      printViaRawBt(autoPayload);
      return;
    }
    if (pInfo?.type === 'bluetooth') {
      const btDev = getActiveBluetoothDevice();
      if (btDev?.gatt) {
        void printViaWebBluetooth(autoPayload, btDev).then((r) => {
          if (!r.ok) printReceipt(autoPayload);
        });
        return;
      }
    }
    printReceipt(autoPayload);
  }, [orders, view, user, superStoreName, settings?.storeName, toast]);

  // Tự động lưu bộ nhớ tạm toàn bộ dữ liệu làm việc để lần sau mở lại hiển thị tức thì (0ms)
  useEffect(() => {
    if (view !== 'staff' || !user) return;
    const timer = window.setTimeout(() => {
      writeCache<StaffWorkspaceCache>(CACHE_KEYS.STAFF_WORKSPACE, {
        user,
        activeTab,
        settings,
        appUrl,
        tables,
        categories,
        menu,
        workflows,
        orders,
        announcements,
        documents,
        auditLogs: auditLogs.slice(0, 150),
        users,
        vapidPublicKey,
        pushSubscriptions,
        lastSyncedAt,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    view,
    user,
    activeTab,
    settings,
    appUrl,
    tables,
    categories,
    menu,
    workflows,
    orders,
    announcements,
    documents,
    auditLogs,
    users,
    vapidPublicKey,
    pushSubscriptions,
    lastSyncedAt,
  ]);

  const activeStepsNow = getActiveWorkflowSteps(workflows);
  const canReceiveOrderAlerts = Boolean(
    user &&
      (user.permissions.manageGeneral ||
        activeStepsNow.some((st) => (user.permissions.steps || []).includes(st.id)))
  );
  canReceiveOrderAlertsRef.current = canReceiveOrderAlerts;

  const loadInitial = useCallback(async () => {
    setSyncing(true);
    setTabLoading(true);
    const res = await apiRequest('loadInitialData');
    setSyncing(false);
    setTabLoading(false);
    if (!res.ok) {
      if (res.code === 'UNAUTHORIZED') {
        setSavedToken('');
        setUser(null);
        setView('login');
      } else {
        toast(res.error || 'Lỗi tải dữ liệu', 'error');
      }
      return;
    }
    setUser(res.user);
    if (res.appUrl) setAppUrl(res.appUrl);
    setSettings(res.settings || null);
    setTables(res.tables || []);
    setCategories(res.categories || []);
    setMenu(res.menu || []);
    setWorkflows(res.workflows || []);
    setOrders(res.orders || []);
    setAnnouncements(res.announcements || []);
    setLastSyncedAt(res.syncedAt || new Date().toISOString());
  }, [toast]);

  const loadTab = useCallback(
    async (tab: AppTab, showSkeleton = false) => {
      setSyncing(true);
      if (showSkeleton) setTabLoading(true);
      const res = await apiRequest('loadTabData', { tab });
      setSyncing(false);
      setTabLoading(false);
      if (!res.ok) {
        toast(res.error || 'Không tải được dữ liệu tab', 'error');
        return;
      }
      if (res.appUrl) setAppUrl(res.appUrl);
      if (res.orders) setOrders(res.orders);
      if (res.tables) setTables(res.tables);
      if (res.categories) setCategories(res.categories);
      if (res.menu) setMenu(res.menu);
      if (res.workflows) setWorkflows(res.workflows);
      if (res.documents) setDocuments(res.documents);
      if (res.announcements) setAnnouncements(res.announcements);
      if (res.auditLogs) setAuditLogs(res.auditLogs);
      if (res.users) setUsers(res.users);
      if (res.vapidPublicKey) setVapidPublicKey(res.vapidPublicKey);
      if (res.pushSubscriptions) setPushSubscriptions(res.pushSubscriptions);
      if (res.settings) setSettings(res.settings);
      setLastSyncedAt(res.syncedAt || new Date().toISOString());
    },
    [toast]
  );

  const getDefaultTabForUser = useCallback((u: User): AppTab => {
    // Nhân viên / Bếp vào thẳng màn hình Bàn & Đơn (siêu gọn, siêu nhanh)
    if (!u.permissions.manageGeneral && !u.permissions.adminAccounts) return 'tables';
    return 'dashboard';
  }, []);

  const enterWorkspaceForUser = useCallback(
    async (u: User) => {
      const targetTab = getDefaultTabForUser(u);
      setActiveTab(targetTab);
      if (targetTab === 'tables') {
        await loadTab('tables', true);
      } else {
        await loadInitial();
      }
    },
    [getDefaultTabForUser, loadInitial, loadTab]
  );

  // Kiểm tra phiên đăng nhập có sẵn khi khởi động
  useEffect(() => {
    if (tableParam) return;
    const existingToken = getSavedToken();
    if (!existingToken) return;
    apiRequest<{ user: User }>('authMe').then((res) => {
      if (res.ok && res.user) {
        setUser(res.user);
        setView('staff');
        const hasCache = Boolean(initialStaffCache?.user);
        const urlTab = getTabFromUrl();
        if (urlTab) {
          setActiveTab(urlTab);
          void loadTab(urlTab, !hasCache);
        } else if (hasCache) {
          const targetTab = initialStaffCache?.activeTab || getDefaultTabForUser(res.user);
          void loadTab(targetTab, false);
        } else {
          void enterWorkspaceForUser(res.user);
        }
      } else if (res.code === 'UNAUTHORIZED' || res.code === 'FORBIDDEN') {
        // Chỉ đăng xuất khi server xác nhận phiên bị hủy / tài khoản bị khóa hoặc xóa
        setSavedToken('');
        removeCache(CACHE_KEYS.STAFF_WORKSPACE);
        setUser(null);
        setView('login');
      } else if (initialStaffCache?.user) {
        // Lỗi mạng tạm thời -> vẫn giữ phiên đăng nhập cho nhân viên làm việc
        setView('staff');
      } else {
        setView('login');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Chuyển thẳng tới đúng tab/nội dung khi bấm thông báo & đồng bộ đơn TỨC THÌ khi nhận Push (0s trễ!)
  const lastAlertAtRef = useRef<number>(0);
  useEffect(() => {
    if (view !== 'staff' || !user || !('serviceWorker' in navigator)) return;
    const onSwMessage = async (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_NOTIFICATION' && event.data?.url) {
        const nextTab = getTabFromUrl(String(event.data.url));
        if (nextTab) {
          setActiveTab(nextTab);
          void loadTab(nextTab, false);
        }
        return;
      }
      if (event.data?.type === 'ORDER_PUSH_SYNC') {
        if (!canReceiveOrderAlertsRef.current) return;
        const fresh = await apiRequest('loadTabData', { tab: 'orders' });
        if (fresh.ok) {
          if (fresh.orders) setOrders(fresh.orders);
          if (fresh.tables) setTables(fresh.tables);
          setLastSyncedAt(fresh.syncedAt || new Date().toISOString());
        }
        const nowMs = Date.now();
        if (nowMs - lastAlertAtRef.current > 2000) {
          lastAlertAtRef.current = nowMs;
          const label = [event.data.title, event.data.body].filter(Boolean).join(' — ');
          if (label) toast(label, 'success');
          if (bellEnabledRef.current) playOrderChime(true);
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [view, user, loadTab, toast]);

  // Mặc định luôn tự động bật thông báo đẩy (Web Push) cho nhân viên / chủ quán
  const autoPushTriedRef = useRef<string>('');
  const [pushGateDismissed, setPushGateDismissed] = useState(false);

  useEffect(() => {
    setPushGateDismissed(false);
  }, [user?.id]);

  useEffect(() => {
    if (view !== 'staff' || !user) return;
    if (!isPushSupported()) return;
    if (Notification.permission !== 'granted') return;
    if (autoPushTriedRef.current === user.id) return;
    autoPushTriedRef.current = user.id;

    void subscribeCurrentDevice({
      vapidPublicKey: vapidPublicKey || undefined,
      deviceLabel: detectDeviceLabel(user.fullName),
      notifyNewOrder: true,
      notifyStep: true,
      notifyIssue: true,
      notifyReport: true,
    });
  }, [view, user, vapidPublicKey]);

  // Smart Polling 5 giây dùng CacheService (0 lượt đọc Sheet nếu chưa có thay đổi)
  useEffect(() => {
    if (view !== 'staff' || !user) return;
    let cancelled = false;

    const poll = async () => {
      if (cancelled || document.hidden) return;
      const res = await apiRequest<{ version: string; eventType: string; message: string }>('checkOrdersVersion');
      if (cancelled || !res.ok || !res.version) return;

      if (!lastVersionRef.current) {
        lastVersionRef.current = res.version;
        return;
      }

      if (res.version !== lastVersionRef.current) {
        lastVersionRef.current = res.version;
        if (res.eventType === 'workflow') {
          const wfRes = await apiRequest('loadTabData', { tab: 'workflows' });
          if (!cancelled && wfRes.ok && wfRes.workflows) setWorkflows(wfRes.workflows);
          return;
        }
        // Chỉ nhận thông báo & chuông báo đơn khi tài khoản CÓ quyền ở ít nhất 1 bước đang bật của quy trình
        if (!canReceiveOrderAlertsRef.current) return;

        // Tự động làm mới đơn hàng nền
        const fresh = await apiRequest('loadTabData', { tab: 'orders' });
        if (!cancelled && fresh.ok) {
          if (fresh.orders) setOrders(fresh.orders);
          if (fresh.tables) setTables(fresh.tables);
          setLastSyncedAt(fresh.syncedAt || new Date().toISOString());
        }
        const nowMs = Date.now();
        if (nowMs - lastAlertAtRef.current > 2000) {
          lastAlertAtRef.current = nowMs;
          if (res.message) {
            toast(`🔔 ${res.message}`, res.eventType === 'issue' ? 'warning' : 'success');
          }
          if (bellEnabledRef.current) {
            playOrderChime(res.eventType === 'issue' || res.eventType === 'new_order');
          }
        }
      }
    };

    // Polling dự phòng 45 giây (giảm ~9 lần lượt gọi Worker nhờ Web Push đồng bộ tức thì!)
    void poll();
    const timer = window.setInterval(() => void poll(), 45000);
    const onVisible = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [view, user, toast]);

  const handleToggleBell = () => {
    const next = !bellEnabled;
    if (next) {
      unlockOrderBell();
      playOrderChime(false);
      toast('Đã bật chuông báo đơn mới (kiểm tra tự động mỗi 5 giây)!', 'success');
    } else {
      toast('Đã tắt âm báo đơn mới.', 'info');
    }
    setBellEnabled(next);
  };

  // Cập nhật tức thì state local (Optimistic / Instant UI) để người dùng thấy kết quả ngay không phải chờ reload
  const patchOrderLocal = useCallback((updatedOrder: Order) => {
    setOrders((prev) => {
      const idx = prev.findIndex((o) => o.id === updatedOrder.id);
      if (idx === -1) return [...prev, updatedOrder];
      const next = [...prev];
      next[idx] = updatedOrder;
      return next;
    });
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const patchTableLocal = useCallback((tableId: string, patch: Partial<TableItem>) => {
    setTables((prev) =>
      prev.map((t) => (t.id === tableId ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t))
    );
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const upsertTableLocal = useCallback((table: TableItem, tempId?: string) => {
    setTables((prev) => {
      const cleaned = tempId ? prev.filter((t) => t.id !== tempId) : prev;
      const idx = cleaned.findIndex((t) => t.id === table.id);
      if (idx >= 0) {
        const next = [...cleaned];
        next[idx] = { ...next[idx], ...table };
        return next;
      }
      return [...cleaned, table];
    });
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const removeTableLocal = useCallback((tableId: string) => {
    setTables((prev) => prev.filter((t) => t.id !== tableId));
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const upsertMenuLocal = useCallback((item: MenuItem, tempId?: string) => {
    setMenu((prev) => {
      const cleaned = tempId ? prev.filter((m) => m.id !== tempId) : prev;
      const idx = cleaned.findIndex((m) => m.id === item.id);
      if (idx >= 0) {
        const next = [...cleaned];
        next[idx] = { ...next[idx], ...item };
        return next;
      }
      return [...cleaned, item];
    });
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const removeMenuLocal = useCallback((itemId: string) => {
    setMenu((prev) => prev.filter((m) => m.id !== itemId));
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const replaceMenuLocal = useCallback((items: MenuItem[]) => {
    setMenu(items);
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const replaceCategoriesLocal = useCallback((cats: MenuCategory[]) => {
    setCategories(cats);
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const patchOrdersManyLocal = useCallback((updater: (prev: Order[]) => Order[]) => {
    setOrders((prev) => updater(prev));
    setLastSyncedAt(new Date().toISOString());
  }, []);

    const hasCachedForTab = (tab: AppTab) => {
      switch (tab) {
        case 'tables': return tables.length > 0;
        case 'orders': return orders.length > 0;
        case 'menu': return menu.length > 0 || categories.length > 0;
        case 'workflows': return workflows.length > 0;
        case 'documents': return documents.length > 0;
        case 'audit': return auditLogs.length > 0;
        case 'accounts': return users.length > 0;
        case 'notifications': return Boolean(vapidPublicKey) || pushSubscriptions.length > 0;
        case 'dashboard': return orders.length > 0 || announcements.length > 0;
        default: return true;
      }
    };

    const handleSelectTab = (tab: AppTab) => {
      setActiveTab(tab);
      if (tab === 'settings') return;
      // Nếu đã có dữ liệu trong bộ nhớ tạm -> hiển thị ngay, âm thầm làm mới nền (KHÔNG hiện skeleton gây giật!)
      void loadTab(tab, !hasCachedForTab(tab));
    };

  const handleLoginSuccess = (loggedInUser: User) => {
    setUser(loggedInUser);
    setView('staff');
    void enterWorkspaceForUser(loggedInUser);
  };

  const forceLogout = useCallback(
    async (reason?: string) => {
      if (reason) toast(reason, 'warning');
      await apiRequest('authLogout').catch(() => null);
      setSavedToken('');
      setActiveStore('', '');
      setSuperStoreId('');
      setSuperStoreName('');
      removeCache(CACHE_KEYS.STAFF_WORKSPACE);
      setUser(null);
      setView('login');
    },
    [toast]
  );

  const handleLogout = async () => {
    const ok = await confirm(
      'Xác nhận đăng xuất',
      'Bạn có chắc muốn đăng xuất khỏi tài khoản hiện tại không?',
      { danger: true, confirmText: 'Đăng xuất', cancelText: 'Ở lại' }
    );
    if (!ok) return;
    await forceLogout();
  };

  const handleEnterStore = (store: StoreItem, keepCurrentTab = false) => {
    setActiveStore(store.id, store.name);
    setSuperStoreId(store.id);
    setSuperStoreName(store.name);
    removeCache(CACHE_KEYS.STAFF_WORKSPACE);
    setOrders([]);
    setTables([]);
    setMenu([]);
    setCategories([]);
    setUsers([]);
    if (!keepCurrentTab) {
      setActiveTab('dashboard');
      void loadInitial();
    } else {
      void loadTab(activeTab, true);
    }
    toast(`Đang quản lý quán "${store.name}"`, 'success');
  };

  const handleClearSelectedStore = () => {
    setActiveStore('', '');
    setSuperStoreId('');
    setSuperStoreName('');
    removeCache(CACHE_KEYS.STAFF_WORKSPACE);
    setOrders([]);
    setTables([]);
    setMenu([]);
    setCategories([]);
    setUsers([]);
  };

  if (view === 'booting') {
    return <div className="min-h-screen bg-slate-950" />;
  }

  if (view === 'guest') {
    return (
      <GuestOrderView
        initialTableCode={tableParam}
        onOpenStaffLogin={() => setView(user ? 'staff' : 'login')}
      />
    );
  }

  if (view === 'login' || !user) {
    return <AuthView onSuccess={handleLoginSuccess} onBackToGuest={() => setView('guest')} />;
  }

  const noPermissions = !hasAnyWritePermission(user.permissions);
  const isGlobalSystemTab =
    activeTab === 'dashboard' ||
    activeTab === 'stores' ||
    activeTab === 'quota' ||
    activeTab === 'settings' ||
    activeTab === 'notifications';
  const showSuperOverview = Boolean(user.isSuperAdmin && activeTab === 'dashboard' && !superStoreId);
  const needsStoreSelection = Boolean(user.isSuperAdmin && !isGlobalSystemTab && !superStoreId);

  const showStoreBanner = Boolean(
    user.isSuperAdmin &&
      superStoreId &&
      activeTab !== 'stores' &&
      activeTab !== 'quota' &&
      activeTab !== 'settings' &&
      activeTab !== 'notifications'
  );

  const needsPushSetup =
    !pushGateDismissed &&
    !(isPushSupported() && typeof Notification !== 'undefined' && Notification.permission === 'granted');

  const showSuperConsole = Boolean(
    user.isSuperAdmin &&
      (showSuperOverview || activeTab === 'stores' || activeTab === 'quota' || (!superStoreId && activeTab === 'settings'))
  );

  if (showSuperConsole) {
    return (
      <>
        {needsPushSetup && (
          <PushSetupGate
            user={user}
            vapidPublicKey={vapidPublicKey}
            onConfigured={() => setPushGateDismissed(true)}
            onLogout={handleLogout}
          />
        )}
        <SuperAdminShell
          user={user}
          activeTab={activeTab}
          onSelectTab={(tab) => {
            if (tab === 'dashboard' || tab === 'settings') {
              handleClearSelectedStore();
            }
            handleSelectTab(tab);
          }}
          onLogout={handleLogout}
        >
          {showSuperOverview ? (
            <SuperDashboardView
              onSelectStore={(st) => handleEnterStore(st, false)}
              onGoStores={() => handleSelectTab('stores')}
              onGoQuota={() => handleSelectTab('quota')}
            />
          ) : activeTab === 'stores' ? (
            <StoresTab
              activeStoreId={superStoreId || user.storeId || 'store_default'}
              onEnterStore={handleEnterStore}
            />
          ) : activeTab === 'quota' ? (
            <QuotaTab />
          ) : (
            <SettingsTab
              storeName="OrderQR Admin"
              userName={user.fullName}
            />
          )}
        </SuperAdminShell>
      </>
    );
  }

  return (
    <>
    {needsPushSetup && (
      <PushSetupGate
        user={user}
        vapidPublicKey={vapidPublicKey}
        onConfigured={() => setPushGateDismissed(true)}
        onLogout={handleLogout}
      />
    )}
    <AppShell
      user={user}
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      onLogout={handleLogout}
      onForceLogout={forceLogout}
      onOpenGuestMenu={() => setView('guest')}
      syncing={syncing}
      lastSyncedAt={lastSyncedAt}
      onRefresh={() => loadTab(activeTab)}
      bellEnabled={bellEnabled}
      onToggleBell={handleToggleBell}
      storeName={superStoreName || settings?.storeName || 'OrderQR'}
      onUserUpdated={(updated) => setUser(updated)}
    >
      {showStoreBanner && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <span>
            🏪 Đang quản lý quán: <b>{superStoreName || settings?.storeName || superStoreId}</b>
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleClearSelectedStore}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              Đổi quán
            </button>
            <button
              onClick={() => handleSelectTab('stores')}
              className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-600 cursor-pointer"
            >
              Quản lý Quán
            </button>
          </div>
        </div>
      )}

      {noPermissions && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <Lock className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-xs">
            <b>Chế độ chỉ xem:</b> Tài khoản của bạn chưa được cấp quyền thao tác ghi/sửa/xóa. Vui lòng liên hệ Admin để kích hoạt quyền.
          </div>
        </div>
      )}

      {!noPermissions && !canReceiveOrderAlerts && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-rose-900">
          <Lock className="h-5 w-5 shrink-0 text-rose-600" />
          <div className="text-xs leading-relaxed">
            <b>Đã tạm ngừng nhận thông báo &amp; duyệt món:</b> Quy trình hiện tại chỉ bật bước{' '}
            <b>{activeStepsNow.map((s) => s.name).join(' → ')}</b>, nhưng tài khoản của bạn chưa có quyền này.
            Vui lòng nhờ <b>Chủ quán</b> chuyển quyền sang <b>{activeStepsNow[0]?.name || 'Bếp / Pha chế'}</b> để tiếp tục nhận đơn.
          </div>
        </div>
      )}

      {showSuperOverview ? (
        <SuperDashboardView
          onSelectStore={(st) => handleEnterStore(st, false)}
          onGoStores={() => handleSelectTab('stores')}
          onGoQuota={() => handleSelectTab('quota')}
        />
      ) : needsStoreSelection ? (
        <SuperStorePicker onSelectStore={(st) => handleEnterStore(st, true)} />
      ) : tabLoading ? (
        <div key={`skel-${activeTab}`} className="tab-fade-in">
          <TabSkeleton tab={activeTab} />
        </div>
      ) : (
        <div key={activeTab} className="tab-fade-in">
          {activeTab === 'dashboard' && (
            <DashboardTab
              user={user}
              orders={orders}
              workflows={workflows}
              announcements={announcements}
              onRefresh={() => loadTab('dashboard')}
              onGoOrders={() => handleSelectTab('orders')}
            />
          )}
          {activeTab === 'orders' && (
            <OrdersTab
              user={user}
              orders={orders}
              menu={menu}
              workflows={workflows}
              settings={settings}
              onRefresh={() => loadTab('orders')}
              onOrderUpdated={patchOrderLocal}
              onOrdersBulkUpdate={patchOrdersManyLocal}
            />
          )}
          {activeTab === 'menu' && (
            <MenuTab
              user={user}
              categories={categories}
              menu={menu}
              onRefresh={() => loadTab('menu')}
              onMenuUpsert={upsertMenuLocal}
              onMenuRemoved={removeMenuLocal}
              onMenuReplaced={replaceMenuLocal}
              onCategoriesReplaced={replaceCategoriesLocal}
            />
          )}
          {activeTab === 'tables' && (
            <TablesTab
              user={user}
              tables={tables}
              orders={orders}
              menu={menu}
              workflows={workflows}
              settings={settings}
              appUrl={appUrl}
              onRefresh={() => loadTab('tables')}
              onOrderUpdated={patchOrderLocal}
              onOrdersBulkUpdate={patchOrdersManyLocal}
              onTablePatched={patchTableLocal}
              onTableUpsert={upsertTableLocal}
              onTableRemoved={removeTableLocal}
            />
          )}
          {activeTab === 'workflows' && (
            <WorkflowsTab user={user} workflows={workflows} onRefresh={() => loadTab('workflows')} />
          )}
          {activeTab === 'documents' && (
            <DocumentsTab user={user} documents={documents} onRefresh={() => loadTab('documents')} />
          )}
          {activeTab === 'audit' && <AuditTab logs={auditLogs} />}
          {activeTab === 'accounts' && user.permissions.adminAccounts && (
            <AccountsTab
              currentUser={user}
              users={users}
              workflows={workflows}
              onRefresh={() => loadTab('accounts')}
            />
          )}
          {activeTab === 'payroll' && (user.permissions.adminAccounts || user.permissions.manageGeneral || user.isSuperAdmin) && (
            <PayrollTab user={user} />
          )}
          {activeTab === 'settings' && (
            <SettingsTab
              storeName={superStoreName || settings?.storeName || 'OrderQR'}
              userName={user.fullName}
            />
          )}
          {activeTab === 'notifications' && (
            <PushNotificationsTab
              user={user}
              vapidPublicKey={vapidPublicKey}
              subscriptions={pushSubscriptions}
              onRefresh={() => loadTab('notifications')}
            />
          )}
          {activeTab === 'stores' && user.isSuperAdmin && (
            <StoresTab
              activeStoreId={superStoreId || user.storeId || 'store_default'}
              onEnterStore={handleEnterStore}
            />
          )}
          {activeTab === 'quota' && user.permissions.manageGeneral && <QuotaTab />}
          {activeTab === 'backup' && user.permissions.manageGeneral && (
            <BackupTab orders={orders} settings={settings} onRefresh={() => loadTab('backup')} />
          )}
        </div>
      )}
    </AppShell>
    </>
  );
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Lỗi hiển thị giao diện.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md w-full rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-lg space-y-3">
            <h2 className="text-lg font-extrabold text-rose-700">Đã xảy ra lỗi hiển thị</h2>
            <p className="text-xs text-slate-600 break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppErrorBoundary>
        <AppDialogProvider>
          <BrandSplash />
          <MainApp />
        </AppDialogProvider>
      </AppErrorBoundary>
    </MotionConfig>
  );
}

export default App;
