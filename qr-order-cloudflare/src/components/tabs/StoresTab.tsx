import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarPlus,
  Copy,
  Lock,
  Plus,
  RefreshCw,
  Store,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { StoreItem } from '../../types';
import { formatNumber } from '../../utils/format';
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
  const base = baseIso && new Date(baseIso).getTime() > Date.now() ? new Date(baseIso) : new Date();
  base.setDate(base.getDate() + days);
  return base.toISOString();
}

export const StoresTab: React.FC<StoresTabProps> = ({ activeStoreId, onEnterStore }) => {
  const { confirm, toast } = useDialog();
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  // Form tạo quán mới
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerUsername, setOwnerUsername] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [plan, setPlan] = useState<'free' | 'pro'>('pro');
  const [days, setDays] = useState<number>(30);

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
    const expiresAt = days > 0 ? addDaysIso('', days) : '';
    const res = await apiRequest<{ store?: { id: string; slug: string; name: string; ownerUsername: string } }>(
      'createStore',
      {
        name: name.trim(),
        slug: finalSlug,
        ownerName: ownerName.trim() || `Chủ ${name.trim()}`,
        ownerPhone: ownerPhone.trim(),
        ownerUsername: ownerUsername.trim().toLowerCase(),
        ownerPassword: ownerPassword.trim() || '123456',
        plan,
        expiresAt,
      }
    );
    if (!res.ok) {
      toast(res.error || 'Không tạo được quán mới', 'error');
      return;
    }
    toast(`Đã tạo quán "${name.trim()}" & tài khoản "${ownerUsername.trim()}"!`, 'success');
    setCreateOpen(false);
    setName('');
    setSlug('');
    setOwnerName('');
    setOwnerPhone('');
    setOwnerUsername('');
    setOwnerPassword('');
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

  const handleRenew = async (st: StoreItem, addDays: number) => {
    const nextExp = addDaysIso(st.expiresAt, addDays);
    const res = await apiRequest('updateStore', { id: st.id, status: 'active', expiresAt: nextExp });
    if (!res.ok) {
      toast(res.error || 'Không gia hạn được quán', 'error');
      return;
    }
    toast(`Đã gia hạn "${st.name}" thêm ${addDays} ngày!`, 'success');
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
  const totalOrders = stores.reduce((sum, s) => sum + (s.counts?.orders || 0), 0);

  return (
    <div className="space-y-5 max-w-6xl">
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

      {/* Store cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {stores.map((st) => {
          const isCurrent = (activeStoreId || 'store_default') === st.id;
          const isExpired = Boolean(st.expiresAt && new Date(st.expiresAt).getTime() < Date.now());
          const isDefault = st.id === 'store_default';
          return (
            <div
              key={st.id}
              className={`rounded-2xl border bg-white p-4 sm:p-5 shadow-xs space-y-3.5 ${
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

              <div className="text-[11px] text-slate-500">
                Gói: <b className="uppercase text-slate-800">{st.plan}</b> • Hạn dùng:{' '}
                <b>{st.expiresAt ? new Date(st.expiresAt).toLocaleDateString('vi-VN') : 'Vĩnh viễn'}</b>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                <button
                  onClick={() => onEnterStore(st)}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                >
                  Quản lý quán <ArrowRight className="h-3.5 w-3.5" />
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
                      onClick={() => void handleRenew(st, 30)}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" /> +30 ngày
                    </button>
                    <button
                      onClick={() => void handleRenew(st, 365)}
                      className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100 cursor-pointer"
                    >
                      +1 năm
                    </button>
                    <button
                      onClick={() => void handleToggleLock(st)}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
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
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Gói dịch vụ</label>
                  <select
                    value={plan}
                    onChange={(e) => setPlan(e.target.value as 'free' | 'pro')}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="pro">Pro (Thu phí)</option>
                    <option value="free">Free (Dùng thử)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Thời hạn</label>
                  <select
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value={7}>Dùng thử 7 ngày</option>
                    <option value={30}>1 tháng (30 ngày)</option>
                    <option value={90}>3 tháng (90 ngày)</option>
                    <option value={365}>1 năm (365 ngày)</option>
                    <option value={0}>Không giới hạn</option>
                  </select>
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
    </div>
  );
};
