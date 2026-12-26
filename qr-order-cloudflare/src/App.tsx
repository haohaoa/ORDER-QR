import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { Lock } from 'lucide-react';
import { playOrderChime, unlockOrderBell } from './utils/sound';
import { AppDialogProvider, useDialog } from './components/AppDialogProvider';
import { AppShell } from './components/AppShell';
import { AuthView } from './components/AuthView';
import { GuestOrderView } from './components/GuestOrderView';
import { TabSkeleton } from './components/TabSkeleton';
import { AccountsTab } from './components/tabs/AccountsTab';
import { AuditTab } from './components/tabs/AuditTab';
import { BackupTab } from './components/tabs/BackupTab';
import { DashboardTab } from './components/tabs/DashboardTab';
import { DocumentsTab } from './components/tabs/DocumentsTab';
import { MenuTab } from './components/tabs/MenuTab';
import { OrdersTab } from './components/tabs/OrdersTab';
import { TablesTab } from './components/tabs/TablesTab';
import { TelegramTab } from './components/tabs/TelegramTab';
import { WorkflowsTab } from './components/tabs/WorkflowsTab';
import { apiRequest, getSavedToken, setSavedToken } from './services/api';
import type {
  Announcement,
  AppTab,
  AuditLog,
  DocumentItem,
  MenuCategory,
  MenuItem,
  Order,
  StoreSettings,
  TableItem,
  TelegramSubscriber,
  User,
  Workflow,
} from './types';
import { getActiveWorkflowSteps, hasAnyWritePermission } from './utils/format';
import { CACHE_KEYS, readCache, removeCache, writeCache } from './utils/cache';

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
  subscribers?: TelegramSubscriber[];
  lastSyncedAt?: string;
}

declare global {
  interface Window {
    __GAS_TABLE_PARAM__?: string;
    __GAS_TG_LOGIN__?: string;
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

function getTgLoginParam(): string {
  try {
    if (window.__GAS_TG_LOGIN__) return window.__GAS_TG_LOGIN__;
    return new URLSearchParams(window.location.search).get('tgLogin') || '';
  } catch {
    return '';
  }
}

const TG_LOGIN_SOURCE_KEY = 'orderqr_tg_login_source';

function getSavedTgLoginSource(): string {
  try {
    return window.localStorage.getItem(TG_LOGIN_SOURCE_KEY) || '';
  } catch {
    return '';
  }
}

function setSavedTgLoginSource(val: string): void {
  try {
    if (val) window.localStorage.setItem(TG_LOGIN_SOURCE_KEY, val);
    else window.localStorage.removeItem(TG_LOGIN_SOURCE_KEY);
  } catch {
    // ignore
  }
}

const MainApp: React.FC = () => {
  const { toast } = useDialog();
  const [tableParam] = useState(getTableParam);
  const initialTgTok = getTgLoginParam();
  const canReuseLocalSessionForTg =
    Boolean(getSavedToken()) &&
    (!initialTgTok || getSavedTgLoginSource() === initialTgTok);

  const initialStaffCache = useRef<StaffWorkspaceCache | null>(
    !getTableParam() && canReuseLocalSessionForTg
      ? readCache<StaffWorkspaceCache>(CACHE_KEYS.STAFF_WORKSPACE)
      : null
  ).current;

  const [view, setView] = useState<'booting' | 'guest' | 'login' | 'staff'>(() => {
    if (getTableParam()) return 'guest';
    // Nếu đã có bộ nhớ tạm nhân viên + token -> vào THẲNG màn hình làm việc (0ms), đồng bộ ngầm bên dưới!
    if (initialStaffCache?.user && getSavedToken()) return 'staff';
    if (getTgLoginParam() || getSavedToken()) return 'booting';
    return 'guest';
  });
  const [user, setUser] = useState<User | null>(() => initialStaffCache?.user || null);
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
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
  const [subscribers, setSubscribers] = useState<TelegramSubscriber[]>(() => initialStaffCache?.subscribers || []);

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
        subscribers,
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
    subscribers,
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
      if (res.subscribers) setSubscribers(res.subscribers);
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

  // Kiểm tra link đăng nhập Telegram (?tgLogin=...) hoặc phiên đăng nhập có sẵn khi khởi động
  useEffect(() => {
    if (tableParam) return;
    const tgLoginTok = getTgLoginParam();

    const doTgTokenLogin = (tok: string) => {
      apiRequest<{
        token: string;
        user: User;
        initialData?: {
          tab?: AppTab;
          appUrl?: string;
          tables?: TableItem[];
          orders?: Order[];
          menu?: MenuItem[];
          workflows?: Workflow[];
          announcements?: Announcement[];
          settings?: StoreSettings;
          syncedAt?: string;
        } | null;
      }>('authLoginByTelegramToken', { tgLogin: tok }).then((res) => {
        if (res.ok && res.token && res.user) {
          setSavedToken(res.token);
          setSavedTgLoginSource(tok);
          setUser(res.user);
          const targetTab = res.initialData?.tab || getDefaultTabForUser(res.user);
          setActiveTab(targetTab);
          if (res.initialData) {
            if (res.initialData.appUrl) setAppUrl(res.initialData.appUrl);
            if (res.initialData.tables) setTables(res.initialData.tables);
            if (res.initialData.orders) setOrders(res.initialData.orders);
            if (res.initialData.menu) setMenu(res.initialData.menu);
            if (res.initialData.workflows) setWorkflows(res.initialData.workflows);
            if (res.initialData.announcements) setAnnouncements(res.initialData.announcements);
            if (res.initialData.settings) setSettings(res.initialData.settings);
            setLastSyncedAt(res.initialData.syncedAt || new Date().toISOString());
            setView('staff');
          } else {
            setView('staff');
            void enterWorkspaceForUser(res.user);
          }
          toast(`Chào mừng ${res.user.fullName}! Đã đăng nhập qua Telegram.`, 'success');
        } else {
          setSavedToken('');
          setSavedTgLoginSource('');
          removeCache(CACHE_KEYS.STAFF_WORKSPACE);
          toast(res.error || 'Link đăng nhập Telegram không hợp lệ.', 'error');
          setView('login');
        }
      });
    };

    const existingToken = getSavedToken();
    const sameTgSession = Boolean(tgLoginTok && existingToken && getSavedTgLoginSource() === tgLoginTok);

    // Nếu mở lại đúng tài khoản Telegram đã lưu token trên local -> KHÔNG đăng nhập lại!
    // Vào thẳng từ bộ nhớ tạm (0ms) và âm thầm xác thực + làm mới dữ liệu ngầm bên dưới.
    if (tgLoginTok && !sameTgSession) {
      doTgTokenLogin(tgLoginTok);
      return;
    }

    if (!existingToken) return;
    apiRequest<{ user: User }>('authMe').then((res) => {
      if (res.ok && res.user) {
        setUser(res.user);
        setView('staff');
        const hasCache = Boolean(initialStaffCache?.user);
        if (hasCache) {
          const targetTab = initialStaffCache?.activeTab || getDefaultTabForUser(res.user);
          void loadTab(targetTab, false);
        } else {
          void enterWorkspaceForUser(res.user);
        }
      } else if (tgLoginTok) {
        // Phiên cũ hết hạn -> tự đăng nhập lại âm thầm bằng chính link Telegram
        doTgTokenLogin(tgLoginTok);
      } else {
        setSavedToken('');
        setSavedTgLoginSource('');
        removeCache(CACHE_KEYS.STAFF_WORKSPACE);
        setView('login');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        if (res.message) {
          toast(`🔔 ${res.message}`, res.eventType === 'issue' ? 'warning' : 'success');
        }
        if (bellEnabledRef.current) {
          playOrderChime(res.eventType === 'issue' || res.eventType === 'new_order');
        }
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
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
        case 'telegram': return subscribers.length > 0 || !!settings;
        case 'dashboard': return orders.length > 0 || announcements.length > 0;
        default: return true;
      }
    };

    const handleSelectTab = (tab: AppTab) => {
      setActiveTab(tab);
      // Nếu đã có dữ liệu trong bộ nhớ tạm -> hiển thị ngay, âm thầm làm mới nền (KHÔNG hiện skeleton gây giật!)
      void loadTab(tab, !hasCachedForTab(tab));
    };

  const handleLoginSuccess = (loggedInUser: User) => {
    setUser(loggedInUser);
    setView('staff');
    void enterWorkspaceForUser(loggedInUser);
  };

  const handleLogout = async () => {
    await apiRequest('authLogout');
    setSavedToken('');
    setSavedTgLoginSource('');
    removeCache(CACHE_KEYS.STAFF_WORKSPACE);
    setUser(null);
    setView('login');
  };

  if (view === 'booting') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-amber-400 font-black text-lg shadow-lg mb-4 animate-pulse">
          QR
        </div>
        <div className="text-sm font-extrabold text-slate-900">Đang vào bàn làm việc...</div>
        <div className="text-xs text-slate-500 mt-1">Đang xác thực tài khoản nhân viên</div>
        <div className="mt-4 h-1.5 w-40 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full w-1/2 rounded-full bg-amber-500 animate-pulse" />
        </div>
      </div>
    );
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

  return (
    <AppShell
      user={user}
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      onLogout={handleLogout}
      onOpenGuestMenu={() => setView('guest')}
      syncing={syncing}
      lastSyncedAt={lastSyncedAt}
      onRefresh={() => loadTab(activeTab)}
      bellEnabled={bellEnabled}
      onToggleBell={handleToggleBell}
      storeName={settings?.storeName || 'OrderQR Bistro'}
    >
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

      <AnimatePresence mode="wait">
        {tabLoading ? (
          <motion.div
            key={`skel-${activeTab}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
          >
            <TabSkeleton tab={activeTab} />
          </motion.div>
        ) : (
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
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
              onRefresh={() => loadTab('orders')}
              onOrderUpdated={patchOrderLocal}
              onOrdersBulkUpdate={patchOrdersManyLocal}
            />
          )}
          {activeTab === 'menu' && <MenuTab user={user} categories={categories} menu={menu} onRefresh={() => loadTab('menu')} />}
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
              subscribers={subscribers}
              settings={settings}
              onRefresh={() => loadTab('accounts')}
            />
          )}
          {activeTab === 'telegram' && user.permissions.manageGeneral && (
            <TelegramTab
              subscribers={subscribers}
              users={users}
              workflows={workflows}
              settings={settings}
              onRefresh={() => loadTab('telegram')}
            />
          )}
          {activeTab === 'backup' && user.permissions.manageGeneral && (
            <BackupTab orders={orders} settings={settings} onRefresh={() => loadTab('backup')} />
          )}
        </motion.div>
        )}
      </AnimatePresence>
    </AppShell>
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
          <MainApp />
        </AppDialogProvider>
      </AppErrorBoundary>
    </MotionConfig>
  );
}

export default App;
