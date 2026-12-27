import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  LogIn,
  Megaphone,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Sparkles,
  Sun,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest, getGuestStoreSlugFromUrl } from '../services/api';
import type { Announcement, MenuItem, Order, StoreSettings, TableItem, Workflow } from '../types';
import { formatTimeShort, formatVnd, normalizeDriveImageUrl } from '../utils/format';
import { useTheme } from '../utils/theme';
import { CACHE_KEYS, readCache, writeCache } from '../utils/cache';
import { useDialog } from './AppDialogProvider';
import { ImageCarousel } from './ImageCarousel';
import { BrandLogo } from './BrandLogo';
import { BrandLoader, BrandLoadingOverlay } from './BrandSplash';

interface CartEntry {
  key: string;
  item: MenuItem;
  quantity: number;
  unitPrice: number;
  selectedOptions: string[];
  note: string;
}

interface GuestOrderViewProps {
  initialTableCode: string;
  onOpenStaffLogin: () => void;
}

export const GuestOrderView: React.FC<GuestOrderViewProps> = ({ initialTableCode, onOpenStaffLogin }) => {
  const { confirm, toast } = useDialog();
  const { theme, toggleTheme } = useTheme();

  // Tách biệt bộ nhớ tạm theo TỪNG QUÁN (slug) để quét Quán B không bao giờ hiện tên/menu của Quán A!
  const storeSlug = getGuestStoreSlugFromUrl() || 'default';
  const cacheKey = `${CACHE_KEYS.PUBLIC_MENU}_${storeSlug}`;

  // Chống spam nút Gọi NV / Tính tiền: 60 giây chỉ gọi được 1 lần
  const [supportCooldown, setSupportCooldown] = useState(0);
  const [billCooldown, setBillCooldown] = useState(0);
  useEffect(() => {
    if (supportCooldown <= 0 && billCooldown <= 0) return;
    const t = window.setInterval(() => {
      setSupportCooldown((v) => Math.max(0, v - 1));
      setBillCooldown((v) => Math.max(0, v - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [supportCooldown, billCooldown]);

  const initialStoreCache = readCache<{
    menu?: MenuItem[];
    tables?: TableItem[];
    announcements?: Announcement[];
    settings?: StoreSettings | null;
  }>(cacheKey);

  const [loading, setLoading] = useState(() => !initialStoreCache?.menu?.length);
  const [refreshingOrders, setRefreshingOrders] = useState(false);
  const [menu, setMenu] = useState<MenuItem[]>(() => initialStoreCache?.menu || []);
  const [tables, setTables] = useState<TableItem[]>(() => initialStoreCache?.tables || []);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>(
    () => initialStoreCache?.announcements || []
  );
  const [settings, setSettings] = useState<StoreSettings | null>(
    () => initialStoreCache?.settings || null
  );
  const [tableOrders, setTableOrders] = useState<Order[]>([]);
  const [selectedTableCode, setSelectedTableCode] = useState(initialTableCode);

  const [category, setCategory] = useState('Tất cả');
  const [search, setSearch] = useState('');

  // Cart & Drawers (lưu tạm vào localStorage theo từng quán để thoát ra vào lại vẫn còn)
  const cartStorageKey = `orderqr_cart_${storeSlug}`;
  const [cart, setCart] = useState<CartEntry[]>(() => {
    try {
      const raw = localStorage.getItem(`orderqr_cart_${storeSlug}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      if (cart.length > 0) {
        localStorage.setItem(cartStorageKey, JSON.stringify(cart));
      } else {
        localStorage.removeItem(cartStorageKey);
      }
    } catch {
      // ignore storage quota / private mode
    }
  }, [cart, cartStorageKey]);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);

  // Floating Cart Bubble & Fly-to-cart animation
  const cartBubbleRef = useRef<HTMLButtonElement | null>(null);
  const [cartPulse, setCartPulse] = useState(0);
  const [flyItems, setFlyItems] = useState<
    {
      id: number;
      imgUrl: string;
      name: string;
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      midX: number;
      midY: number;
    }[]
  >([]);
  const flySeqRef = useRef(0);

  const triggerFlyToCart = (item: MenuItem, sourceEl?: HTMLElement | null) => {
    const bubble = cartBubbleRef.current;
    if (!bubble) {
      setCartPulse((p) => p + 1);
      return;
    }
    const targetRect = bubble.getBoundingClientRect();
    const endX = targetRect.left + targetRect.width / 2;
    const endY = targetRect.top + targetRect.height / 2;

    const cardImg = sourceEl?.closest('[data-dish-card="true"]')?.querySelector('img');
    const srcRect = (cardImg || sourceEl)?.getBoundingClientRect();
    const startX = srcRect ? srcRect.left + srcRect.width / 2 : window.innerWidth / 2;
    const startY = srcRect ? srcRect.top + srcRect.height / 2 : window.innerHeight / 2;

    const rawImg = item.images?.[0] || item.imageUrl || '';
    const imgUrl = rawImg ? normalizeDriveImageUrl(rawImg) : '';
    const id = ++flySeqRef.current;
    const midX = (startX + endX) / 2;
    const midY = Math.min(startY, endY) - 90;

    setFlyItems((prev) => [...prev, { id, imgUrl, name: item.name, startX, startY, endX, endY, midX, midY }]);

    window.setTimeout(() => {
      setCartPulse((p) => p + 1);
    }, 460);
    window.setTimeout(() => {
      setFlyItems((prev) => prev.filter((f) => f.id !== id));
    }, 560);
  };

  // Dish Option Modal
  const [activeItem, setActiveItem] = useState<MenuItem | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [chosenOpts, setChosenOpts] = useState<Record<string, string[]>>({});
  const [itemNote, setItemNote] = useState('');

  // Checkout info
  const [guestName, setGuestName] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Tải SIÊU NHANH theo cơ chế SWR riêng từng quán
  const loadMenuFast = async () => {
    const hasCached = Boolean(readCache<{ menu?: MenuItem[] }>(cacheKey)?.menu?.length);
    if (!hasCached) setLoading(true);
    const res = await apiRequest('getPublicData');
    if (res.ok) {
      const nextMenu = res.menu || [];
      const nextTables = res.tables || [];
      const nextAnnouncements = res.announcements || [];
      const nextSettings: StoreSettings | null = res.settings
        ? { ...res.settings, storeName: res.settings.storeName || res.store?.name || 'OrderQR' }
        : res.store?.name
        ? ({ storeName: res.store.name, tagline: '', currency: 'VND', holidays: [], dailyReportHour: 22, slaCheckMinutes: 15, skipEmptyReports: true } as StoreSettings)
        : null;
      setMenu(nextMenu);
      setTables(nextTables);
      setAnnouncements(nextAnnouncements);
      setSettings(nextSettings);
      if (nextSettings?.storeName) document.title = `${nextSettings.storeName} — OrderQR`;
      writeCache(cacheKey, {
        menu: nextMenu,
        tables: nextTables,
        announcements: nextAnnouncements,
        settings: nextSettings,
      });
    } else if (!hasCached) {
      toast(res.error || 'Không tải được thực đơn', 'error');
    }
    setLoading(false);
  };

  // Lazy load đơn đã đặt của bàn CHỈ khi khách bấm xem mục "Đơn" hoặc vừa đặt món xong
  const loadTableOrdersOnly = async (code: string) => {
    if (!code) return;
    setRefreshingOrders(true);
    const res = await apiRequest('getTableOrders', { tableCode: code });
    if (res.ok) {
      setTableOrders(res.tableOrders || []);
      if (res.workflows) setWorkflows(res.workflows);
    }
    setRefreshingOrders(false);
  };

  useEffect(() => {
    void loadMenuFast();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentTable = useMemo(
    () =>
      tables.find(
        (t) =>
          String(t.code ?? '').trim().toLowerCase() === String(selectedTableCode ?? '').trim().toLowerCase() ||
          String(t.id ?? '').trim() === String(selectedTableCode ?? '').trim()
      ),
    [tables, selectedTableCode]
  );

  const categories = useMemo(
    () => ['Tất cả', ...Array.from(new Set(menu.map((m) => String(m.category || 'Khác'))))],
    [menu]
  );

  const filteredMenu = useMemo(() => {
    return menu.filter((m) => {
      const okCat = category === 'Tất cả' || String(m.category || 'Khác') === category;
      const q = search.trim().toLowerCase();
      const okSearch =
        !q ||
        String(m.name ?? '').toLowerCase().includes(q) ||
        String(m.description ?? '').toLowerCase().includes(q);
      return okCat && okSearch;
    });
  }, [menu, category, search]);

  const groupedGuestMenu = useMemo(() => {
    const map = new Map<string, MenuItem[]>();
    filteredMenu.forEach((m) => {
      const cat = m.category || 'Khác';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(m);
    });
    return Array.from(map.entries());
  }, [filteredMenu]);

  const openOptionModal = (item: MenuItem) => {
    if (!item.available) return;
    const defaults: Record<string, string[]> = {};
    (item.options || []).forEach((g) => {
      if (g.type === 'single' && g.choices.length > 0) defaults[g.name] = [g.choices[0].label];
      else defaults[g.name] = [];
    });
    setChosenOpts(defaults);
    setItemNote('');
    setModalQty(1);
    setActiveItem(item);
  };

  const toggleOption = (groupName: string, label: string, type: 'single' | 'multi') => {
    setChosenOpts((prev) => {
      const cur = prev[groupName] || [];
      if (type === 'single') return { ...prev, [groupName]: [label] };
      return {
        ...prev,
        [groupName]: cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label],
      };
    });
  };

  const modalUnitPrice = useMemo(() => {
    if (!activeItem) return 0;
    let extra = 0;
    (activeItem.options || []).forEach((g) => {
      const picked = chosenOpts[g.name] || [];
      g.choices.forEach((c) => {
        if (picked.includes(c.label)) extra += Number(c.extraPrice || 0);
      });
    });
    return activeItem.price + extra;
  }, [activeItem, chosenOpts]);

  const addFromModal = (e?: React.MouseEvent<HTMLButtonElement>) => {
    if (!activeItem) return;
    // Bắt buộc chọn 1 đối với nhóm single (VD: Size)
    for (const g of activeItem.options || []) {
      if (g.type === 'single' && (!chosenOpts[g.name] || chosenOpts[g.name].length === 0)) {
        toast(`Vui lòng chọn 1 mục trong "${g.name}"`, 'warning');
        return;
      }
    }
    const addedItem = activeItem;
    const modalEl = e?.currentTarget?.closest('[data-fm-modal="true"]') as HTMLElement | null;
    const modalImg = modalEl?.querySelector('img') as HTMLElement | null;
    const selectedOptions = Object.values(chosenOpts).flat();
    const key = `${activeItem.id}::${selectedOptions.join('|')}::${itemNote.trim()}`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) =>
          c.key === key ? { ...c, quantity: c.quantity + modalQty } : c
        );
      }
      return [
        ...prev,
        {
          key,
          item: activeItem,
          quantity: modalQty,
          unitPrice: modalUnitPrice,
          selectedOptions,
          note: itemNote.trim(),
        },
      ];
    });
    triggerFlyToCart(addedItem, modalImg || e?.currentTarget || null);
    toast(`Đã thêm ${modalQty}x "${activeItem.name}" vào giỏ`, 'success');
    setActiveItem(null);
  };

  const quickAdd = (item: MenuItem, e?: React.MouseEvent<HTMLButtonElement>) => {
    if (!item.available) return;
    if (item.options && item.options.length > 0) {
      openOptionModal(item);
      return;
    }
    const key = `${item.id}::::`;
    setCart((prev) => {
      const ex = prev.find((c) => c.key === key);
      if (ex) return prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + 1 } : c));
      return [...prev, { key, item, quantity: 1, unitPrice: item.price, selectedOptions: [], note: '' }];
    });
    triggerFlyToCart(item, e?.currentTarget || null);
  };

  const updateCartQtyByItem = (itemId: string, delta: number) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.item.id === itemId);
      if (idx === -1) return prev;
      const next = [...prev];
      const newQty = next[idx].quantity + delta;
      if (newQty <= 0) next.splice(idx, 1);
      else next[idx] = { ...next[idx], quantity: newQty };
      return next;
    });
  };

  const getItemQtyInCart = (itemId: string) =>
    cart.filter((c) => c.item.id === itemId).reduce((s, c) => s + c.quantity, 0);

  const updateQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const clearCart = async () => {
    const ok = await confirm('Xóa giỏ hàng', 'Bạn muốn xóa toàn bộ món đang chọn trong giỏ?', {
      danger: true,
      confirmText: 'Xóa tất cả',
    });
    if (ok) setCart([]);
  };

  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const cartTotal = cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
  const tableOrdersTotal = tableOrders.reduce((s, o) => s + Number(o.total || 0), 0);

  const submitOrder = async () => {
    if (!cart.length || submitting) return;
    const tableLabel = currentTable?.name || (selectedTableCode ? `Bàn ${selectedTableCode}` : 'Mang đi');
    const ok = await confirm(
      'Xác nhận đặt món?',
      `Bạn chắc chắn muốn gửi đơn gồm ${cartCount} món (${formatVnd(cartTotal)}) cho "${tableLabel}"?`,
      {
        confirmText: 'Chắc chắn đặt món',
        cancelText: 'Xem lại',
      }
    );
    if (!ok) return;
    setSubmitting(true);
    const res = await apiRequest<{ order: Order }>('createGuestOrder', {
      tableId: currentTable?.id || '',
      tableName: currentTable?.name || (selectedTableCode ? `Bàn ${selectedTableCode}` : 'Mang đi'),
      orderType: currentTable ? 'dine_in' : 'takeaway',
      guestName: guestName.trim() || 'Khách QR',
      note: orderNote.trim(),
      items: cart.map((c) => ({
        menuItemId: c.item.id,
        name: c.item.name,
        unitPrice: c.unitPrice,
        quantity: c.quantity,
        selectedOptions: c.selectedOptions,
        note: c.note,
      })),
    });
    setSubmitting(false);

    if (!res.ok) {
      toast(res.error || 'Không thể gửi đơn hàng. Vui lòng thử lại.', 'error');
      return;
    }

    toast(`Đặt món thành công! Mã đơn: ${res.order.orderCode}`, 'success');
    // Hiển thị ngay đơn vừa đặt trong danh sách đơn của bàn (thông báo đẩy điện thoại được backend tự gửi)
    setTableOrders((prev) => [res.order, ...prev.filter((o) => o.id !== res.order.id)]);
    setCart([]);
    try {
      localStorage.removeItem(cartStorageKey);
    } catch {
      // ignore
    }
    setOrderNote('');
    setCartOpen(false);
    setOrdersOpen(true);
  };

  const handleCancelGuestItem = async (order: Order, itemIndex: number) => {
    const item = order.items[itemIndex];
    if (!item) return;
    const isLast = order.items.length === 1;
    const ok = await confirm(
      isLast ? 'Hủy món cuối cùng & hủy đơn?' : 'Hủy món chưa duyệt?',
      isLast
        ? `Bạn có chắc muốn hủy "${item.quantity}x ${item.name}"? Vì đây là món duy nhất nên đơn ${order.orderCode} sẽ được hủy.`
        : `Bạn có chắc muốn hủy "${item.quantity}x ${item.name}" khỏi đơn ${order.orderCode}?`,
      {
        confirmText: 'Xác nhận hủy',
        danger: true,
      }
    );
    if (!ok) return;

    const res = await apiRequest<{
      cancelled?: boolean;
      orderId?: string;
      subtotal?: number;
      total?: number;
      items?: Order['items'];
      updatedAt?: string;
    }>('cancelGuestOrderItem', {
      orderId: order.id,
      itemIndex,
      tableId: currentTable?.id || '',
    });

    if (!res.ok) {
      toast(res.error || 'Không thể hủy món. Vui lòng thử lại.', 'error');
      if (selectedTableCode) void loadTableOrdersOnly(selectedTableCode);
      return;
    }

    if (res.cancelled) {
      setTableOrders((prev) => prev.filter((o) => o.id !== order.id));
      toast(`Đã hủy "${item.name}" và hủy đơn ${order.orderCode}`, 'success');
    } else {
      setTableOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                items: res.items ?? o.items.filter((_, idx) => idx !== itemIndex),
                subtotal: res.subtotal ?? o.subtotal,
                total: res.total ?? o.total,
                updatedAt: res.updatedAt ?? o.updatedAt,
              }
            : o
        )
      );
      toast(`Đã hủy món "${item.name}"`, 'success');
    }
  };

  const handleCallStaff = async (type: 'support' | 'bill') => {
    const curCd = type === 'bill' ? billCooldown : supportCooldown;
    if (curCd > 0) {
      toast(`Vui lòng đợi ${curCd} giây nữa để gọi lại.`, 'warning');
      return;
    }
    const tableLabel = currentTable?.name || (selectedTableCode ? `Bàn ${selectedTableCode}` : 'Khách QR');
    const msg = type === 'bill' ? 'Yêu cầu tính tiền' : 'Cần nhân viên hỗ trợ tại bàn';
    const res = await apiRequest<{ cooldownLeft?: number }>('guestCallStaff', {
      tableId: currentTable?.id || '',
      tableName: tableLabel,
      type,
    });
    if (res.ok) {
      const cd = Number(res.cooldownLeft || 60);
      if (type === 'bill') setBillCooldown(cd);
      else setSupportCooldown(cd);
      toast(`Đã gửi thông báo "${msg}" tới nhân viên!`, 'success');
    } else {
      if (res.cooldownLeft && res.cooldownLeft > 0) {
        if (type === 'bill') setBillCooldown(res.cooldownLeft);
        else setSupportCooldown(res.cooldownLeft);
      }
      toast(res.error || 'Không gửi được yêu cầu. Vui lòng thử lại.', 'error');
    }
  };

  const getOrderSteps = (order: Order) => {
    const wf = workflows.find((w) => w.id === order.workflowId) || workflows[0];
    return (wf?.steps || []).filter((s) => s.enabled).sort((a, b) => a.order - b.order);
  };

  const pinnedBanner = announcements.find((a) => a.pinned);

  const formatTableLabel = (raw?: unknown) => {
    const s = String(raw ?? '').trim();
    if (!s) return 'Mang đi';
    return /^\d+$/.test(s) ? `Bàn ${s}` : s;
  };

  const displayTableName = currentTable
    ? formatTableLabel(currentTable.name)
    : selectedTableCode
      ? formatTableLabel(selectedTableCode)
      : 'Mang đi';

  return (
    <div className="min-h-screen bg-slate-50 pb-[calc(76px+env(safe-area-inset-bottom))]">

      {/* Sticky Top Header — chừa vùng tai thỏ/Dynamic Island iPhone */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <BrandLogo className="h-8 w-8 rounded-lg shadow-xs" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold text-slate-900 leading-tight">
                {settings?.storeName || (loading ? 'Đang tải quán...' : 'OrderQR')}
              </h1>
              <p className="truncate text-[11px] text-slate-500 leading-tight">
                {displayTableName}
                {currentTable?.area ? ` • ${currentTable.area}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                setOrdersOpen(true);
                void loadTableOrdersOnly(selectedTableCode);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              title="Đơn đã đặt"
            >
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              {tableOrders.length > 0 && (
                <span className="font-bold text-amber-700 text-[11px]">{tableOrders.length}</span>
              )}
            </button>

            <button
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
              title={theme === 'dark' ? 'Chuyển giao diện Sáng' : 'Chuyển giao diện Tối'}
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-slate-600" />
              )}
            </button>

            <button
              onClick={onOpenStaffLogin}
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              title="Đăng nhập nhân viên"
            >
              <LogIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-2.5 sm:px-4 pt-2 sm:pt-3">
        {/* Compact Table Strip — không chiếm hết màn hình điện thoại */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-3 py-2 text-white shadow-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <select
              value={selectedTableCode}
              onChange={(e) => {
                setSelectedTableCode(e.target.value);
                setTableOrders([]);
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-bold text-white focus:border-amber-400 focus:outline-none max-w-[155px]"
            >
              <option value="">Mang đi</option>
              {tables.map((t) => (
                <option key={t.id} value={String(t.code ?? '')}>
                  {formatTableLabel(t.name)} ({String(t.area ?? '')})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => void handleCallStaff('support')}
              disabled={supportCooldown > 0}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-white transition cursor-pointer ${
                supportCooldown > 0 ? 'bg-white/5 text-white/60 cursor-not-allowed' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              <BellRing className="h-3 w-3 text-amber-300" />
              {supportCooldown > 0 ? `Gọi NV (${supportCooldown}s)` : 'Gọi NV'}
            </button>
            <button
              onClick={() => void handleCallStaff('bill')}
              disabled={billCooldown > 0}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition cursor-pointer ${
                billCooldown > 0
                  ? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-200/60 cursor-not-allowed'
                  : 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/30 text-emerald-200'
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              {billCooldown > 0 ? `Tính tiền (${billCooldown}s)` : 'Tính tiền'}
            </button>
          </div>
        </div>

        {/* Pinned store announcement */}
        {pinnedBanner && !loading && (
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <Megaphone className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <b className="font-bold">{pinnedBanner.title}:</b> {pinnedBanner.content}
            </div>
          </div>
        )}

        {/* Search + Categories (gọn trên 1 vùng) */}
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm món ăn, đồ uống..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 shadow-xs focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200"
            />
          </div>

          {loading ? (
            <div className="flex gap-2 overflow-hidden">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="shimmer-box h-9 w-20 shrink-0 rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="flex gap-2 overflow-x-auto pb-1 thin-scroll">
              {categories.map((cat) => {
                const count =
                  cat === 'Tất cả'
                    ? menu.length
                    : menu.filter((m) => (m.category || 'Khác') === cat).length;
                return (
                  <button
                    key={cat}
                    onClick={() => setCategory(cat)}
                    className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${category === cat
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                  >
                    {cat} <span className="opacity-70">({count})</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Unified Brand Logo Loader while loading menu */}
        {loading ? (
          <div className="flex min-h-[45vh] items-center justify-center py-12">
            <BrandLoader size="lg" label="Đang tải thực đơn..." />
          </div>
        ) : groupedGuestMenu.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            Không tìm thấy món phù hợp.
          </div>
        ) : (
          <div className="mt-4 space-y-5 sm:space-y-8">
            {groupedGuestMenu.map(([catName, catItems]) => (
              <section key={catName} className="space-y-2 sm:space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                  <h3 className="text-sm sm:text-lg font-extrabold text-slate-900">
                    {catName}{' '}
                    <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] sm:text-xs font-bold text-amber-800">
                      {catItems.length} món
                    </span>
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3">
                  {catItems.map((item) => {
                    const imgs = item.images?.length ? item.images : item.imageUrl ? [item.imageUrl] : [];
                    const qtyInCart = getItemQtyInCart(item.id);
                    return (
                      <div
                        key={item.id}
                        data-dish-card="true"
                        className={`group flex flex-col overflow-hidden rounded-xl sm:rounded-2xl border bg-white shadow-xs transition-shadow hover:shadow-md ${qtyInCart > 0 ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200'
                          } ${!item.available ? 'opacity-65' : ''}`}
                      >
                        <div className="relative">
                          <ImageCarousel
                            images={imgs}
                            alt={item.name}
                            heightClass="h-32 sm:h-44"
                            onClick={() => openOptionModal(item)}
                          />
                          <div className="pointer-events-none absolute left-1.5 top-1.5 flex flex-wrap gap-1">
                            {item.featured && (
                              <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-slate-950 shadow">
                                Hot
                              </span>
                            )}
                            {!item.available && (
                              <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
                                Hết
                              </span>
                            )}
                          </div>
                          {qtyInCart > 0 && (
                            <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-slate-900 px-1.5 text-[10px] font-extrabold text-amber-400 shadow">
                              x{qtyInCart}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-1 flex-col p-2.5 sm:p-4">
                          <h4
                            onClick={() => openOptionModal(item)}
                            className={`text-[13px] sm:text-base font-bold text-slate-900 leading-snug line-clamp-2 ${item.available ? 'cursor-pointer hover:text-amber-700' : ''
                              }`}
                          >
                            {item.name}
                          </h4>
                          <p className="mt-0.5 line-clamp-1 sm:line-clamp-2 flex-1 text-[10px] sm:text-xs text-slate-500">
                            {item.description}
                          </p>
                          <div className="mt-2 sm:mt-3 flex items-center justify-between gap-1">
                            <span className="text-[13px] sm:text-base font-extrabold text-amber-700">
                              {formatVnd(item.price)}
                            </span>

                            {qtyInCart > 0 && !(item.options?.length) ? (
                              <div className="flex items-center gap-0.5 sm:gap-1">
                                <button
                                  onClick={() => updateCartQtyByItem(item.id, -1)}
                                  className="flex h-6 w-6 sm:h-8 sm:w-8 items-center justify-center rounded-md sm:rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Minus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                                </button>
                                <span className="w-5 text-center text-xs sm:text-sm font-extrabold text-slate-900">
                                  {qtyInCart}
                                </span>
                                <button
                                  onClick={(e) => quickAdd(item, e)}
                                  className="flex h-6 w-6 sm:h-8 sm:w-8 items-center justify-center rounded-md sm:rounded-lg bg-slate-900 text-white hover:bg-amber-600 cursor-pointer"
                                >
                                  <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                disabled={!item.available}
                                onClick={(e) => quickAdd(item, e)}
                                className="inline-flex items-center gap-0.5 rounded-lg sm:rounded-xl bg-slate-900 px-2 py-1 sm:px-3.5 sm:py-2 text-[10px] sm:text-xs font-bold text-white transition hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                                {item.options?.length ? 'Chọn' : 'Thêm'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* Floating Cart Bubble (kiểu bong bóng chat — ẩn gọn khi mở, nảy lại khi đóng) */}
      <AnimatePresence>
        {!cartOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.4 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            className="fixed right-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-30 flex flex-col items-end gap-1.5"
          >
            {cartCount > 0 && (
              <motion.span
                key={`price-${cartTotal}`}
                initial={{ opacity: 0, y: 6, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className="pointer-events-none rounded-full bg-slate-900/95 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-400 shadow-lg border border-amber-400/20"
              >
                {formatVnd(cartTotal)}
              </motion.span>
            )}
            <motion.button
              ref={cartBubbleRef}
              key={cartPulse}
              initial={cartPulse > 0 ? { scale: 1 } : false}
              animate={cartPulse > 0 ? { scale: [1, 1.24, 0.92, 1.06, 1] } : { scale: 1 }}
              transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => setCartOpen(true)}
              aria-label={cartCount > 0 ? `Giỏ hàng (${cartCount} món)` : 'Giỏ hàng trống'}
              title={cartCount > 0 ? `Xem giỏ hàng (${cartCount} món)` : 'Giỏ hàng trống'}
              className={`relative flex h-14 w-14 sm:h-[60px] sm:w-[60px] items-center justify-center rounded-full shadow-[0_10px_30px_rgba(15,23,42,0.28)] transition-colors duration-200 cursor-pointer active:scale-95 ${
                cartCount > 0
                  ? 'bg-slate-900 text-amber-400 ring-2 ring-amber-400/50 hover:bg-slate-800'
                  : 'bg-white text-slate-800 border border-slate-200/90 hover:bg-slate-50'
              }`}
            >
              <ShoppingCart className="h-6 w-6 sm:h-6 sm:w-6" />
              <span
                className={`absolute -right-1 -top-1 flex h-6 min-w-[24px] items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold shadow-md transition-colors ${
                  cartCount > 0
                    ? 'bg-amber-400 text-slate-950 ring-2 ring-white'
                    : 'bg-slate-200 text-slate-600 ring-2 ring-white'
                }`}
              >
                {cartCount}
              </span>
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hiệu ứng món thu nhỏ bay vào bóng bóng giỏ hàng */}
      <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
        {flyItems.map((f) => (
          <motion.div
            key={f.id}
            initial={{ x: f.startX - 24, y: f.startY - 24, scale: 1.05, opacity: 1 }}
            animate={{
              x: [f.startX - 24, f.midX - 24, f.endX - 24],
              y: [f.startY - 24, f.midY - 24, f.endY - 24],
              scale: [1.05, 0.78, 0.24],
              opacity: [1, 1, 0.35],
            }}
            transition={{
              duration: 0.5,
              times: [0, 0.45, 1],
              ease: [0.22, 1, 0.36, 1],
            }}
            className="fixed left-0 top-0 flex h-12 w-12 items-center justify-center overflow-hidden rounded-full border-2 border-amber-400 bg-white shadow-2xl"
          >
            {f.imgUrl ? (
              <img src={f.imgUrl} alt={f.name} className="h-full w-full object-cover" />
            ) : (
              <UtensilsCrossed className="h-5 w-5 text-amber-600" />
            )}
          </motion.div>
        ))}
      </div>

      {/* Dish Detail & Option Modal */}
      <AnimatePresence>
        {activeItem && (
          <div data-fm-modal="true" className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={() => setActiveItem(null)}
              className="absolute inset-0 bg-slate-950/55"
            />
            <motion.div
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 28, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl max-h-[88vh] flex flex-col"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-[11px] font-bold uppercase text-amber-600">
                    {activeItem.category}
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900">{activeItem.name}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{activeItem.description}</p>
                </div>
                <button
                  onClick={() => setActiveItem(null)}
                  aria-label="Đóng chi tiết món"
                  title="Đóng"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto py-4 space-y-4 thin-scroll">
                <div className="overflow-hidden rounded-2xl">
                  <ImageCarousel
                    images={activeItem.images?.length ? activeItem.images : activeItem.imageUrl ? [activeItem.imageUrl] : []}
                    alt={activeItem.name}
                    heightClass="h-48 sm:h-56"
                    targetWidth={900}
                  />
                </div>
                {(activeItem.options || []).map((g) => (
                  <div key={g.name}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        {g.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${g.type === 'single'
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : 'bg-sky-50 text-sky-700 border border-sky-200'
                          }`}
                      >
                        {g.type === 'single' ? 'Bắt buộc • Chọn 1' : 'Tùy chọn • Chọn nhiều'}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {g.choices.map((c) => {
                        const checked = (chosenOpts[g.name] || []).includes(c.label);
                        return (
                          <button
                            key={c.label}
                            type="button"
                            onClick={() => toggleOption(g.name, c.label, g.type)}
                            className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm transition cursor-pointer ${checked
                              ? 'border-amber-500 bg-amber-50 text-amber-950 font-semibold'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            <span>{c.label}</span>
                            <span className="text-xs text-slate-500">
                              {c.extraPrice > 0 ? `+${formatVnd(c.extraPrice)}` : 'Miễn phí'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Ghi chú cho món này
                  </label>
                  <input
                    value={itemNote}
                    onChange={(e) => setItemNote(e.target.value)}
                    placeholder="VD: Ít đường, không hành..."
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 p-1">
                  <button
                    type="button"
                    aria-label="Giảm số lượng"
                    onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-7 text-center text-sm font-extrabold">{modalQty}</span>
                  <button
                    type="button"
                    aria-label="Tăng số lượng"
                    onClick={() => setModalQty((q) => q + 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <button
                  onClick={(e) => addFromModal(e)}
                  className="flex-1 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white hover:bg-amber-600 transition cursor-pointer"
                >
                  Thêm vào giỏ — {formatVnd(modalUnitPrice * modalQty)}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Cart Pop-out Bubble Panel (hiệu ứng nảy mở/thu nhỏ kiểu Messenger) */}
      <AnimatePresence>
        {cartOpen && (
          <div
            data-fm-modal="true"
            className="fixed inset-0 z-50 flex items-end justify-end p-2.5 pb-[max(14px,env(safe-area-inset-bottom))] sm:p-5"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={() => setCartOpen(false)}
              className="absolute inset-0 bg-slate-950/50"
            />
            <motion.div
              style={{ transformOrigin: 'calc(100% - 28px) calc(100% - 28px)' }}
              initial={{ opacity: 0, scale: 0.14, y: 26, borderRadius: 48 }}
              animate={{ opacity: 1, scale: 1, y: 0, borderRadius: 24 }}
              exit={{
                opacity: 0,
                scale: 0.14,
                y: 26,
                borderRadius: 48,
                transition: { duration: 0.2, ease: [0.4, 0, 1, 1] },
              }}
              transition={{ type: 'spring', stiffness: 400, damping: 27, mass: 0.82 }}
              className="relative z-10 flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden bg-white shadow-[0_24px_64px_rgba(15,23,42,0.3)] border border-slate-200/80"
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">
                    Giỏ hàng ({cartCount} món)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {currentTable ? `${currentTable.name} • ${currentTable.area}` : 'Đặt mang đi'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {cart.length > 0 && (
                    <button
                      onClick={clearCart}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      Xóa hết
                    </button>
                  )}
                  <button
                    onClick={() => setCartOpen(false)}
                    aria-label="Đóng giỏ hàng"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {cart.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
                    <ShoppingCart className="h-8 w-8" />
                  </div>
                  <h4 className="text-base font-bold text-slate-900">Giỏ hàng chưa có món nào</h4>
                  <p className="mt-1 text-xs text-slate-500">
                    Hãy chọn món ăn hoặc đồ uống từ thực đơn rồi quay lại đây để gửi đơn.
                  </p>
                  <button
                    onClick={() => setCartOpen(false)}
                    className="mt-5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                  >
                    Quay lại chọn món
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 thin-scroll">
                    {cart.map((c) => {
                      const thumb = normalizeDriveImageUrl(
                        (c.item.images?.length ? c.item.images[0] : c.item.imageUrl) || '',
                        200
                      );
                      return (
                        <div
                          key={c.key}
                          className="rounded-2xl border border-slate-200 p-3 flex items-center gap-3"
                        >
                          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-slate-100 flex items-center justify-center">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={c.item.name}
                                referrerPolicy="no-referrer"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <UtensilsCrossed className="h-6 w-6 text-slate-300" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-sm text-slate-900 leading-snug line-clamp-2">
                              {c.item.name}
                            </div>
                            {c.selectedOptions.length > 0 && (
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                {c.selectedOptions.join(' • ')}
                              </div>
                            )}
                            {c.note && (
                              <div className="text-[11px] text-amber-700 mt-0.5 truncate">
                                Ghi chú: {c.note}
                              </div>
                            )}
                            <div className="text-sm font-extrabold text-amber-700 mt-1">
                              {formatVnd(c.unitPrice * c.quantity)}
                            </div>
                          </div>
                          <div className="flex flex-col items-center gap-1 shrink-0">
                            <button
                              aria-label={`Tăng số lượng ${c.item.name}`}
                              onClick={() => updateQty(c.key, 1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-amber-600 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <span className="text-xs font-extrabold text-slate-900">{c.quantity}</span>
                            <button
                              aria-label={c.quantity === 1 ? `Xóa ${c.item.name}` : `Giảm số lượng ${c.item.name}`}
                              onClick={() => updateQty(c.key, -1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-rose-50 cursor-pointer"
                            >
                              {c.quantity === 1 ? (
                                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                              ) : (
                                <Minus className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    <div className="pt-2 space-y-2.5 border-t border-slate-100">
                      <input
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        placeholder="Tên của bạn (tùy chọn)"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={orderNote}
                        onChange={(e) => setOrderNote(e.target.value)}
                        placeholder="Ghi chú chung cho đơn hàng (ít cay, mang ra cùng lúc...)"
                        className="w-full resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="border-t border-slate-200 p-4 sm:p-5 bg-slate-50">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-slate-600">Tổng thanh toán</span>
                      <span className="text-xl font-extrabold text-amber-700">
                        {formatVnd(cartTotal)}
                      </span>
                    </div>
                    <button
                      disabled={submitting}
                      onClick={submitOrder}
                      className="w-full rounded-xl bg-amber-400 py-3.5 text-sm font-extrabold text-slate-950 hover:bg-amber-300 shadow-sm disabled:opacity-60 transition cursor-pointer"
                    >
                      {submitting ? 'Đang gửi đơn xuống bếp...' : 'Xác nhận Gửi Đơn hàng'}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Active table orders tracking modal */}
      <AnimatePresence>
        {ordersOpen && (
          <div data-fm-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={() => setOrdersOpen(false)}
              className="absolute inset-0 bg-slate-950/55"
            />
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-lg rounded-3xl bg-white p-5 shadow-2xl max-h-[85vh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Đơn đã đặt của bàn</h3>
                  <p className="text-xs text-slate-500">
                    {currentTable ? currentTable.name : selectedTableCode || 'Mang đi'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => loadTableOrdersOnly(selectedTableCode)}
                    disabled={refreshingOrders}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingOrders ? 'animate-spin' : ''}`} />
                    Cập nhật
                  </button>
                  <button
                    onClick={() => setOrdersOpen(false)}
                    className="rounded-lg p-1.5 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto py-4 space-y-3 thin-scroll">
                {tableOrders.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    Bàn này chưa có đơn hàng nào.
                  </div>
                ) : (
                  tableOrders.map((o) => {
                    const steps = getOrderSteps(o);
                    const curIdx = steps.findIndex((s) => s.id === o.currentStepId);
                    const approvalStepId = steps[0]?.id || 'receive';
                    const isUnapproved = o.status === 'processing' && o.currentStepId === approvalStepId;
                    return (
                      <div key={o.id} className="rounded-2xl border border-slate-200 p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-extrabold text-slate-900">{o.orderCode}</span>
                            <div className="text-[11px] text-slate-400">
                              Đặt lúc {formatTimeShort(o.createdAt)}
                            </div>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${o.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : isUnapproved
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-amber-50 text-amber-800'
                              }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {o.status === 'completed' ? 'Hoàn tất' : isUnapproved ? 'Chờ duyệt' : 'Đang xử lý'}
                          </span>
                        </div>

                        {/* Live stepper */}
                        {steps.length > 0 && (
                          <div className="flex items-center gap-1 overflow-x-auto pb-1 thin-scroll">
                            {steps.map((s, idx) => {
                              const done = o.status === 'completed' || (curIdx > -1 && idx < curIdx);
                              const active = o.status === 'processing' && idx === curIdx;
                              return (
                                <React.Fragment key={s.id}>
                                  <span
                                    className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${done
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : active
                                        ? 'bg-amber-400 text-slate-950 font-bold'
                                        : 'bg-slate-100 text-slate-400'
                                      }`}
                                  >
                                    {s.name}
                                  </span>
                                  {idx < steps.length - 1 && (
                                    <span className="text-slate-300 text-xs">›</span>
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </div>
                        )}

                        <ul className="space-y-1.5 text-sm text-slate-700">
                          {o.items.map((it, idx) => (
                            <li key={idx} className="flex items-center justify-between gap-2">
                              <span className="min-w-0 flex-1">
                                <b>{it.quantity}x</b> {it.name}
                                {it.selectedOptions?.length ? (
                                  <span className="text-xs text-slate-400">
                                    {' '}
                                    ({it.selectedOptions.join(', ')})
                                  </span>
                                ) : null}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-medium">
                                  {formatVnd(it.unitPrice * it.quantity)}
                                </span>
                                {isUnapproved && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelGuestItem(o, idx)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-100 cursor-pointer"
                                    title="Hủy món chưa duyệt"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Hủy
                                  </button>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>

                        {isUnapproved && (
                          <div className="text-[11px] text-rose-600/90">
                            Món đang chờ duyệt — bạn có thể bấm <b>Hủy</b> nếu gọi nhầm.
                          </div>
                        )}

                        <div className="pt-2 border-t border-slate-100 flex justify-between text-sm font-bold">
                          <span>Tổng đơn</span>
                          <span className="text-amber-700">{formatVnd(o.total)}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {tableOrders.length > 0 && (
                <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-sm font-extrabold">
                  <span>Tổng tạm tính cả bàn ({tableOrders.length} đơn)</span>
                  <span className="text-lg text-amber-700">{formatVnd(tableOrdersTotal)}</span>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Unified Loading Overlay khi khách gửi đơn */}
      <BrandLoadingOverlay visible={submitting} label="Đang gửi đơn..." />
    </div>
  );
};
