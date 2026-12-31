import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarPlus,
  Copy,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Store,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { StoreItem } from '../../types';
import {
  formatNumber,
  getStorePlanMeta,
  getStoreWorkflowLabel,
  STORE_FEATURE_OPTIONS,
  STORE_PLAN_OPTIONS,
  STORE_WORKFLOW_PRESETS,
} from '../../utils/format';
import { useDialog } from '../AppDialogProvider';

interface StoresTabProps {
  activeStoreId: string;
  onEnterStore: (store: StoreItem) => void;
}

function toSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function addDaysIso(baseIso: string | undefined, days: number): string {
  if (days <= 0) return '';
  const base = baseIso && new Date(baseIso).getTime() > Date.now() ? new Date(baseIso) : new Date();
  base.setDate(base.getDate() + days);
  return base.toISOString();
}

export const StoresTab: React.FC<StoresTabProps> = ({ activeStoreId, onEnterStore }) => {
  const { confirm, toast } = useDialog();
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'active' | 'expiring' | 'locked'>('all');

  // Form tạo quán mới
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerUsername, setOwnerUsername] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [plan, setPlan] = useState<string>('1y');
  const [workflowPreset, setWorkflowPreset] = useState<string>('standard');
  const [features, setFeatures] = useState<string[]>(() => STORE_FEATURE_OPTIONS.map((f) => f.id));

  // Form cập nhật quán đã tạo
  const [editing, setEditing] = useState<{
    id: string;
    name: string;
    slug: string;
    ownerName: string;
    ownerPhone: string;
    plan: string;
    expiresDate: string; // YYYY-MM-DD hoặc rỗng = vĩnh viễn
    status: 'active' | 'locked';
    workflowPreset: string;
    features: string[];
  } | null>(null);

  const loadStores = useCallback(async () => {
    setLoading(true);
    const res = await apiRequest<{ stores?: StoreItem[] }>('listStores');
    setLoading(false);
    if (res.ok && res.stores) setStores(res.stores);
    else if (!res.ok) toast(res.error || 'Không tải được danh sách quán', 'error');
  }, [toast]);

  useEffect(() => {
    void loadStores();
  }, [loadStores]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalSlug = toSlug(slug || name);
    const planMeta = STORE_PLAN_OPTIONS.find((p) => p.id === plan);
    const expiresAt = planMeta && planMeta.days > 0 ? addDaysIso('', planMeta.days) : '';
    const res = await apiRequest('createStore', {
      name: name.trim(),
      slug: finalSlug,
      ownerName: ownerName.trim() || `Chủ ${name.trim()}`,
      ownerPhone: ownerPhone.trim(),
      ownerUsername: ownerUsername.trim().toLowerCase(),
      ownerPassword: ownerPassword.trim() || '123456',
      plan,
      expiresAt,
      workflowPreset,
      features,
    });
    if (!res.ok) {
      toast(res.error || 'Không tạo được quán mới', 'error');
      return;
    }
    toast(`Đã tạo quán "${name.trim()}" (${planMeta?.label || plan})!`, 'success');
    setCreateOpen(false);
    setName('');
    setSlug('');
    setOwnerName('');
    setOwnerPhone('');
    setOwnerUsername('');
    setOwnerPassword('');
    setPlan('1y');
    setWorkflowPreset('standard');
    setFeatures(STORE_FEATURE_OPTIONS.map((f) => f.id));
    void loadStores();
  };

  const openEditStore = (st: StoreItem) => {
    setEditing({
      id: st.id,
      name: st.name,
      slug: st.slug,
      ownerName: st.ownerName || '',
      ownerPhone: st.ownerPhone || '',
      plan: st.plan || (st.expiresAt ? '1y' : 'lifetime'),
      expiresDate: st.expiresAt ? st.expiresAt.slice(0, 10) : '',
      status: st.status === 'locked' ? 'locked' : 'active',
      workflowPreset: st.workflowPreset || 'standard',
      features: Array.isArray(st.features) ? [...st.features] : STORE_FEATURE_OPTIONS.map((f) => f.id),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.name.trim()) {
      toast('Tên quán không được để trống.', 'warning');
      return;
    }
    const expiresAt =
      editing.plan === 'lifetime' || !editing.expiresDate
        ? ''
        : new Date(`${editing.expiresDate}T23:59:59.000Z`).toISOString();

    const res = await apiRequest('updateStore', {
      id: editing.id,
      name: editing.name.trim(),
      ownerName: editing.ownerName.trim(),
      ownerPhone: editing.ownerPhone.trim(),
      plan: editing.plan,
      expiresAt,
      status: editing.status,
      workflowPreset: editing.workflowPreset,
      features: editing.features,
    });
    if (!res.ok) {
      toast(res.error || 'Không cập nhật được quán', 'error');
      return;
    }
    toast(`Đã cập nhật quán "${editing.name.trim()}"!`, 'success');
    setEditing(null);
    void loadStores();
  };

  const handleToggleLock = async (st: StoreItem) => {
    const nextStatus = st.status === 'active' ? 'locked' : 'active';
    const res = await apiRequest('updateStore', { id: st.id, status: nextStatus });
    if (!res.ok) {
      toast(res.error || 'Không cập nhật được trạng thái quán', 'error');
      return;
    }
    toast(nextStatus === 'active' ? `Đã mở khóa "${st.name}"` : `Đã tạm khóa "${st.name}"`, 'success');
    void loadStores();
  };

  const handleRenewPlan = async (st: StoreItem, planId: string, days: number, label: string) => {
    const nextExp = days <= 0 ? '' : addDaysIso(st.expiresAt, days);
    const res = await apiRequest('updateStore', { id: st.id, status: 'active', plan: planId, expiresAt: nextExp });
    if (!res.ok) {
      toast(res.error || 'Không gia hạn được quán', 'error');
      return;
    }
    toast(`Đã cập nhật "${st.name}" sang ${label}!`, 'success');
    void loadStores();
  };

  const handleDelete = async (st: StoreItem) => {
    const ok = await confirm(
      'Xóa quán vĩnh viễn',
      `Xóa toàn bộ quán "${st.name}" gồm tài khoản, menu, bàn và đơn hàng của quán này? Không thể hoàn tác.`,
      { danger: true, confirmText: 'Xóa quán' }
    );
    if (!ok) return;
    const res = await apiRequest('deleteStore', { id: st.id });
    if (!res.ok) {
      toast(res.error || 'Không xóa được quán', 'error');
      return;
    }
    toast(`Đã xóa quán "${st.name}"`, 'success');
    void loadStores();
  };

  const copyGuestLink = async (st: StoreItem) => {
    const base = window.location.origin;
    const link = st.slug === 'default' ? base : `${base}/?store=${encodeURIComponent(st.slug)}`;
    try {
      await navigator.clipboard.writeText(link);
      toast(`Đã sao chép link quán: ${link}`, 'success');
    } catch {
      toast(link, 'info');
    }
  };

  const activeCount = stores.filter((s) => s.status === 'active').length;
  const lockedCount = stores.filter((s) => s.status !== 'active').length;
  const expiringCount = stores.filter((s) => {
    if (s.status !== 'active' || !s.expiresAt) return false;
    const ms = new Date(s.expiresAt).getTime() - Date.now();
    return ms >= 0 && ms <= 14 * 86400000;
  }).length;
  const totalOrders = stores.reduce((sum, s) => sum + (s.counts?.orders || 0), 0);

  const visibleStores = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stores.filter((s) => {
      const expMs = s.expiresAt ? new Date(s.expiresAt).getTime() : NaN;
      const isExp = Number.isFinite(expMs) && expMs < Date.now();
      const isSoon = Number.isFinite(expMs) && expMs >= Date.now() && expMs - Date.now() <= 14 * 86400000;
      if (filterMode === 'active' && (s.status !== 'active' || isExp)) return false;
      if (filterMode === 'expiring' && (!isSoon || s.status !== 'active')) return false;
      if (filterMode === 'locked' && s.status === 'active' && !isExp) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        String(s.ownerName || '').toLowerCase().includes(q) ||
        String(s.ownerPhone || '').toLowerCase().includes(q)
      );
    });
  }, [stores, search, filterMode]);

  return (
    <div className="space-y-5 w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">Quản lý Quán (Multi-Tenant SaaS)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Mỗi quán tách biệt hoàn toàn <b>tài khoản, nhân viên, thực đơn, bàn QR, đơn hàng &amp; thông báo đẩy</b>.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void loadStores()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-amber-600' : ''}`} />
            Tải lại
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 transition cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Tạo quán mới
          </button>
        </div>
      </div>

      {/* KPI summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">Tổng số quán</div>
          <div className="text-xl font-black text-slate-900 mt-0.5">{stores.length}</div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <div className="text-[11px] font-semibold text-emerald-700">Đang hoạt động</div>
          <div className="text-xl font-black text-emerald-800 mt-0.5">{activeCount}</div>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
          <div className="text-[11px] font-semibold text-rose-700">Tạm khóa</div>
          <div className="text-xl font-black text-rose-800 mt-0.5">{lockedCount}</div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
          <div className="text-[11px] font-semibold text-amber-800">Tổng đơn toàn hệ thống</div>
          <div className="text-xl font-black text-amber-900 mt-0.5">{formatNumber(totalOrders)}</div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên quán, mã QR, chủ quán, SĐT..."
            className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-amber-400 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: `Tất cả (${stores.length})` },
            { id: 'active', label: `Hoạt động (${activeCount})` },
            { id: 'expiring', label: `Sắp hết hạn (${expiringCount})` },
            { id: 'locked', label: `Khóa / Hết hạn (${lockedCount})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id as typeof filterMode)}
              className={`h-8 rounded-full px-3 text-[11px] font-bold transition-[color,background-color] cursor-pointer ${
                filterMode === f.id
                  ? 'bg-slate-900 text-amber-400'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Store cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleStores.map((st) => {
          const isCurrent = (activeStoreId || 'store_default') === st.id;
          const isExpired = Boolean(st.expiresAt && new Date(st.expiresAt).getTime() < Date.now());
          const isDefault = st.id === 'store_default';
          const planMeta = getStorePlanMeta(st.plan, st.expiresAt);
          return (
            <div
              key={st.id}
              className={`h-full flex flex-col justify-between rounded-2xl border bg-white p-4 sm:p-5 shadow-xs space-y-3.5 ${
                isCurrent ? 'border-amber-400 ring-2 ring-amber-100' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-amber-400">
                    <Store className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-sm sm:text-base font-extrabold text-slate-900">{st.name}</h3>
                      {isCurrent && (
                        <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                          Đang xem
                        </span>
                      )}
                      {isDefault && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          Quán gốc
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                      Mã QR: <b>?store={st.slug}</b>
                      {st.ownerName ? ` • ${st.ownerName}` : ''}
                      {st.ownerPhone ? ` • ${st.ownerPhone}` : ''}
                    </div>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    st.status !== 'active'
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : isExpired
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {st.status !== 'active' ? 'Đã khóa' : isExpired ? 'Hết hạn' : 'Hoạt động'}
                </span>
              </div>

              {/* Badge gói dịch vụ & hạn dùng RÕ RÀNG */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-extrabold ${planMeta.badgeCls}`}>
                  {planMeta.label}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                  QT: {getStoreWorkflowLabel(st.workflowPreset)}
                </span>
                <span className="text-slate-600">
                  Hạn:{' '}
                  <b className={isExpired ? 'text-rose-600' : 'text-slate-900'}>
                    {st.expiresAt ? new Date(st.expiresAt).toLocaleDateString('vi-VN') : 'Vĩnh viễn'}
                  </b>
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                {[
                  { label: 'Nhân viên', val: st.counts?.users || 0 },
                  { label: 'Món ăn', val: st.counts?.menu || 0 },
                  { label: 'Bàn QR', val: st.counts?.tables || 0 },
                  { label: 'Đơn hàng', val: st.counts?.orders || 0 },
                ].map((c) => (
                  <div key={c.label} className="rounded-xl bg-slate-50 py-2">
                    <div className="text-sm font-black text-slate-900">{formatNumber(c.val)}</div>
                    <div className="text-[10px] text-slate-500">{c.label}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                <button
                  onClick={() => onEnterStore(st)}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                >
                  Quản lý quán <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => openEditStore(st)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" /> Sửa
                </button>
                <button
                  onClick={() => void copyGuestLink(st)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" /> Link QR
                </button>
                {!isDefault && (
                  <>
                    <button
                      onClick={() => void handleRenewPlan(st, '6m', 180, 'Gói 6 tháng')}
                      className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-bold text-violet-800 hover:bg-violet-100 cursor-pointer"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" /> +6 tháng
                    </button>
                    <button
                      onClick={() => void handleRenewPlan(st, '1y', 365, 'Gói 1 năm')}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                    >
                      +1 năm
                    </button>
                    <button
                      onClick={() => void handleToggleLock(st)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {st.status === 'active' ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                      {st.status === 'active' ? 'Khóa' : 'Mở'}
                    </button>
                    <button
                      onClick={() => void handleDelete(st)}
                      aria-label={`Xóa quán ${st.name}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Create Store Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-md">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-3xl bg-white shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">Tạo quán mới</h3>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs thin-scroll">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tên quán *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setSlug(toSlug(e.target.value));
                  }}
                  placeholder="VD: Trà Sữa Nhà Mây"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mã đường dẫn QR (slug) *</label>
                <input
                  required
                  value={slug}
                  onChange={(e) => setSlug(toSlug(e.target.value))}
                  placeholder="tra-sua-nha-may"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
                <div className="text-[10px] text-slate-500 mt-1">
                  Link khách quét: <b>?store={slug || 'ma-quan'}&amp;table=B01</b>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tên chủ quán</label>
                  <input
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Nguyễn Văn B"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">SĐT liên hệ</label>
                  <input
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    placeholder="09xxxxxxxx"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">TK đăng nhập chủ *</label>
                  <input
                    required
                    value={ownerUsername}
                    onChange={(e) => setOwnerUsername(e.target.value)}
                    placeholder="chupho01"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mật khẩu *</label>
                  <input
                    required
                    minLength={6}
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Gói dịch vụ khách mua *</label>
                <select
                  value={plan}
                  onChange={(e) => setPlan(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                >
                  {STORE_PLAN_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Chọn quy trình cho quán *</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {STORE_WORKFLOW_PRESETS.map((wf) => {
                    const active = workflowPreset === wf.id;
                    return (
                      <button
                        key={wf.id}
                        type="button"
                        onClick={() => setWorkflowPreset(wf.id)}
                        className={`text-left rounded-2xl border p-3 transition cursor-pointer ${
                          active
                            ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-200'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-sm font-extrabold text-slate-900">{wf.label}</span>
                          {'badge' in wf && wf.badge && (
                            <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                              {wf.badge}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-slate-600 leading-snug">
                          {wf.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Cấp quyền tính năng cho quán</label>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  {STORE_FEATURE_OPTIONS.map((f) => {
                    const checked = features.includes(f.id);
                    return (
                      <label key={f.id} className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setFeatures((prev) =>
                              prev.includes(f.id) ? prev.filter((x) => x !== f.id) : [...prev, f.id]
                            )
                          }
                        />
                        {f.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="shrink-0 flex justify-end gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-600 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Tạo quán ngay
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Store Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-md">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-3xl bg-white shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Cập nhật thông tin quán</h3>
                <p className="text-[11px] text-slate-500">?store={editing.slug}</p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs thin-scroll">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tên quán *</label>
                <input
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tên chủ quán</label>
                  <input
                    value={editing.ownerName}
                    onChange={(e) => setEditing({ ...editing, ownerName: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">SĐT liên hệ</label>
                  <input
                    value={editing.ownerPhone}
                    onChange={(e) => setEditing({ ...editing, ownerPhone: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Gói dịch vụ đang dùng</label>
                <select
                  value={editing.plan}
                  onChange={(e) => {
                    const nextPlan = e.target.value;
                    const meta = STORE_PLAN_OPTIONS.find((p) => p.id === nextPlan);
                    let nextDate = editing.expiresDate;
                    if (nextPlan === 'lifetime') {
                      nextDate = '';
                    } else if (meta && meta.days > 0) {
                      const d = new Date();
                      d.setDate(d.getDate() + meta.days);
                      nextDate = d.toISOString().slice(0, 10);
                    }
                    setEditing({ ...editing, plan: nextPlan, expiresDate: nextDate });
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                >
                  {STORE_PLAN_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {editing.plan !== 'lifetime' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ngày hết hạn</label>
                  <input
                    type="date"
                    value={editing.expiresDate}
                    onChange={(e) => setEditing({ ...editing, expiresDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Trạng thái hoạt động</label>
                <select
                  value={editing.status}
                  onChange={(e) => setEditing({ ...editing, status: e.target.value as 'active' | 'locked' })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                >
                  <option value="active">Đang hoạt động</option>
                  <option value="locked">Tạm khóa quán</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Quy trình của quán (chỉ Super Admin đổi)</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {STORE_WORKFLOW_PRESETS.map((wf) => {
                    const active = editing.workflowPreset === wf.id;
                    return (
                      <button
                        key={wf.id}
                        type="button"
                        onClick={() => setEditing({ ...editing, workflowPreset: wf.id })}
                        className={`text-left rounded-2xl border p-3 transition cursor-pointer ${
                          active
                            ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-200'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-sm font-extrabold text-slate-900">{wf.label}</span>
                          {'badge' in wf && wf.badge && (
                            <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                              {wf.badge}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-slate-600 leading-snug">
                          {wf.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Quyền tính năng cấp cho quán</label>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  {STORE_FEATURE_OPTIONS.map((f) => {
                    const checked = editing.features.includes(f.id);
                    return (
                      <label key={f.id} className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEditing({
                              ...editing,
                              features: checked
                                ? editing.features.filter((x) => x !== f.id)
                                : [...editing.features, f.id],
                            })
                          }
                        />
                        {f.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="shrink-0 flex justify-end gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-600 cursor-pointer"
              >
                Lưu thay đổi
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
