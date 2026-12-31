import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  HardDrive,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Users,
  UtensilsCrossed,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import type { StoreItem } from '../types';
import { formatNumber, getStorePlanMeta, getStoreWorkflowLabel } from '../utils/format';

interface SystemUsageData {
  today: string;
  requestsToday: number;
  requestsLimit: number;
  d1UsedBytes: number;
  d1LimitBytes: number;
  mediaCount: number;
  mediaBytes: number;
  ordersTotal: number;
  ordersToday: number;
  menuCount: number;
  tableCount: number;
  userCount: number;
  pushDeviceCount: number;
}

interface SuperDashboardViewProps {
  onSelectStore: (store: StoreItem) => void;
  onGoStores: () => void;
  onGoQuota: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const SuperDashboardView: React.FC<SuperDashboardViewProps> = ({
  onSelectStore,
  onGoStores,
  onGoQuota,
}) => {
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [usage, setUsage] = useState<SystemUsageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expiring' | 'attention'>('all');

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [stRes, usRes] = await Promise.all([
      apiRequest<{ stores?: StoreItem[] }>('listStores'),
      apiRequest<{ usage?: SystemUsageData }>('getSystemUsage'),
    ]);
    if (stRes.ok && stRes.stores) setStores(stRes.stores);
    if (usRes.ok && usRes.usage) setUsage(usRes.usage);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const nowMs = Date.now();
  const msIn14Days = 14 * 86400000;

  const stats = useMemo(() => {
    let active = 0;
    let locked = 0;
    let expired = 0;
    let expiringSoon = 0;
    let totalOrders = 0;
    let totalDishes = 0;
    let totalTables = 0;
    let totalUsers = 0;

    for (const s of stores) {
      const expMs = s.expiresAt ? new Date(s.expiresAt).getTime() : NaN;
      const isExp = Number.isFinite(expMs) && expMs < nowMs;
      const isSoon = Number.isFinite(expMs) && expMs >= nowMs && expMs - nowMs <= msIn14Days;
      if (s.status !== 'active') locked += 1;
      else if (isExp) expired += 1;
      else {
        active += 1;
        if (isSoon) expiringSoon += 1;
      }
      totalOrders += s.counts?.orders || 0;
      totalDishes += s.counts?.menu || 0;
      totalTables += s.counts?.tables || 0;
      totalUsers += s.counts?.users || 0;
    }
    return { active, locked, expired, expiringSoon, totalOrders, totalDishes, totalTables, totalUsers };
  }, [stores, nowMs, msIn14Days]);

  const filteredStores = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stores.filter((st) => {
      const expMs = st.expiresAt ? new Date(st.expiresAt).getTime() : NaN;
      const isExp = Number.isFinite(expMs) && expMs < nowMs;
      const isSoon = Number.isFinite(expMs) && expMs >= nowMs && expMs - nowMs <= msIn14Days;
      if (statusFilter === 'active' && (st.status !== 'active' || isExp)) return false;
      if (statusFilter === 'expiring' && (!isSoon || st.status !== 'active')) return false;
      if (statusFilter === 'attention' && st.status === 'active' && !isExp) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.slug.toLowerCase().includes(q) ||
        String(st.ownerName || '').toLowerCase().includes(q) ||
        String(st.ownerPhone || '').toLowerCase().includes(q)
      );
    });
  }, [stores, search, statusFilter, nowMs, msIn14Days]);

  const reqPct = usage ? Math.min(100, (usage.requestsToday / usage.requestsLimit) * 100) : 0;
  const d1Pct = usage ? Math.min(100, (usage.d1UsedBytes / usage.d1LimitBytes) * 100) : 0;
  const barColor = (pct: number) => (pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500');
  const attentionCount = stats.locked + stats.expired + stats.expiringSoon;

  return (
    <div className="space-y-5">
      {/* Executive Command Strip */}
      <div className="rounded-3xl bg-slate-950 p-5 sm:p-6 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-amber-400">Tổng quan toàn hệ thống OrderQR</div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight tabular-nums">
            {stores.length} quán đang quản lý
          </h2>
          <p className="text-xs text-slate-300">
            <b className="text-emerald-400">{stats.active}</b> hoạt động
            {stats.expiringSoon > 0 ? ` • ${stats.expiringSoon} sắp hết hạn` : ''}
            {stats.expired + stats.locked > 0 ? ` • ${stats.expired + stats.locked} hết hạn / khóa` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="h-10 inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 text-xs font-bold text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-amber-400' : ''}`} />
            Làm mới
          </button>
          <button
            type="button"
            onClick={onGoStores}
            className="h-10 inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 text-xs font-black text-slate-950 hover:bg-amber-300 cursor-pointer shadow-xs"
          >
            <Plus className="h-4 w-4" /> Tạo / Quản lý quán
          </button>
        </div>
      </div>

      {/* Actionable alert bar only when stores need attention */}
      {attentionCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Có <b>{attentionCount} quán</b> cần chú ý (
              {[
                stats.expired > 0 ? `${stats.expired} hết hạn` : '',
                stats.expiringSoon > 0 ? `${stats.expiringSoon} sắp hết hạn trong 14 ngày` : '',
                stats.locked > 0 ? `${stats.locked} đang khóa` : '',
              ]
                .filter(Boolean)
                .join(', ')}
              ).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter(stats.expired + stats.locked > 0 ? 'attention' : 'expiring')}
            className="shrink-0 rounded-lg bg-amber-950 px-3 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-slate-900 cursor-pointer"
          >
            Lọc xem ngay
          </button>
        </div>
      )}

      {/* 4 Multi-Store KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Hoạt động / Tổng</span>
            <Store className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.active}<span className="text-base font-bold text-slate-400"> / {stores.length}</span>
          </div>
          <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 tabular-nums">
            {stats.locked > 0 ? `${stats.locked} quán đang khóa` : 'Tất cả quán ổn định'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Tổng đơn toàn chuỗi</span>
            <ShoppingBag className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {formatNumber(usage?.ordersTotal ?? stats.totalOrders)}
          </div>
          <div className="text-[11px] text-amber-700 font-semibold mt-0.5 tabular-nums">
            Hôm nay: {formatNumber(usage?.ordersToday || 0)} đơn
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Thực đơn &amp; Bàn QR</span>
            <UtensilsCrossed className="h-4 w-4 text-sky-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {formatNumber(stats.totalDishes)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {formatNumber(stats.totalTables)} bàn đang cấu hình
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Tài khoản &amp; TB Push</span>
            <Users className="h-4 w-4 text-violet-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {formatNumber(stats.totalUsers)}
          </div>
          <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 tabular-nums">
            {formatNumber(usage?.pushDeviceCount || 0)} máy bật thông báo
          </div>
        </div>
      </div>

      {/* Multi-Store Directory Table (Search + Status Filter) */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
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
              { id: 'active', label: `Hoạt động (${stats.active})` },
              { id: 'expiring', label: `Sắp hết hạn (${stats.expiringSoon})` },
              { id: 'attention', label: `Khóa/Hết hạn (${stats.locked + stats.expired})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id as typeof statusFilter)}
                className={`h-8 rounded-full px-3 text-[11px] font-bold transition-[color,background-color,border-color] cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-slate-900 text-amber-400'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto thin-scroll">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-bold">Quán &amp; Mã QR</th>
                <th className="px-3 py-3 font-bold">Chủ quán</th>
                <th className="px-3 py-3 font-bold">Gói &amp; Hạn dùng</th>
                <th className="px-3 py-3 font-bold">Trạng thái</th>
                <th className="px-3 py-3 font-bold text-right">Bàn / Món / Đơn / NV</th>
                <th className="px-4 py-3 font-bold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStores.map((st) => {
                const expMs = st.expiresAt ? new Date(st.expiresAt).getTime() : NaN;
                const expired = Number.isFinite(expMs) && expMs < nowMs;
                const planMeta = getStorePlanMeta(st.plan, st.expiresAt);
                return (
                  <tr key={st.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-extrabold text-slate-900">{st.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">?store={st.slug}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-800">{st.ownerName || '—'}</div>
                      <div className="text-[11px] text-slate-400 tabular-nums">{st.ownerPhone || '—'}</div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${planMeta.badgeCls}`}>
                        {planMeta.label}
                      </span>
                      <div className="text-[10px] text-slate-500 mt-1 tabular-nums">
                        {st.expiresAt ? `Hạn: ${new Date(st.expiresAt).toLocaleDateString('vi-VN')}` : 'Vĩnh viễn'} • {getStoreWorkflowLabel(st.workflowPreset)}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          st.status !== 'active'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : expired
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {st.status !== 'active' ? 'Đã khóa' : expired ? 'Hết hạn' : 'Hoạt động'}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap text-slate-600 tabular-nums">
                      <b>{st.counts?.tables || 0}</b> / <b>{st.counts?.menu || 0}</b> /{' '}
                      <b>{formatNumber(st.counts?.orders || 0)}</b> / <b>{st.counts?.users || 0}</b>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectStore(st)}
                        className="rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                      >
                        Vào quán
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredStores.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    {loading ? 'Đang tải danh sách quán...' : 'Không tìm thấy quán nào khớp bộ lọc.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredStores.map((st) => {
            const expMs = st.expiresAt ? new Date(st.expiresAt).getTime() : NaN;
            const expired = Number.isFinite(expMs) && expMs < nowMs;
            const planMeta = getStorePlanMeta(st.plan, st.expiresAt);
            return (
              <div key={st.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-slate-900">{st.name}</div>
                    <div className="truncate text-[11px] text-slate-500">
                      ?store={st.slug} • {st.ownerName || 'Chưa gắn chủ'}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      st.status !== 'active'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : expired
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    {st.status !== 'active' ? 'Đã khóa' : expired ? 'Hết hạn' : 'Hoạt động'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className={`rounded-full border px-2 py-0.5 font-bold ${planMeta.badgeCls}`}>
                    {planMeta.label}
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {st.expiresAt ? `Hạn ${new Date(st.expiresAt).toLocaleDateString('vi-VN')}` : 'Vĩnh viễn'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 tabular-nums">
                    <span><b>{st.counts?.tables || 0}</b> bàn</span>
                    <span><b>{st.counts?.menu || 0}</b> món</span>
                    <span><b>{formatNumber(st.counts?.orders || 0)}</b> đơn</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectStore(st)}
                    className="h-9 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                  >
                    Vào quán
                  </button>
                </div>
              </div>
            );
          })}
          {filteredStores.length === 0 && (
            <div className="p-8 text-center text-xs text-slate-400">
              {loading ? 'Đang tải danh sách quán...' : 'Không tìm thấy quán nào khớp bộ lọc.'}
            </div>
          )}
        </div>
      </div>

      {/* Cloudflare Free Quota live card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-extrabold text-slate-900">Hạn mức Cloudflare Free (trực tiếp)</h3>
          </div>
          <button
            type="button"
            onClick={onGoQuota}
            className="text-xs font-bold text-amber-700 hover:text-amber-900 cursor-pointer"
          >
            Xem chi tiết
          </button>
        </div>

        {usage ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                  <Zap className="h-3.5 w-3.5 text-amber-600" /> Lượt gọi Worker hôm nay
                </span>
                <span className="font-black text-slate-900 tabular-nums">{reqPct.toFixed(2)}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${barColor(reqPct)}`}
                  style={{ width: `${Math.max(reqPct, 1.5)}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                <span>Đã dùng: <b className="text-slate-800">{formatNumber(usage.requestsToday)}</b></span>
                <span>Trần Free: <b>{formatNumber(usage.requestsLimit)}/ngày</b></span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                  <HardDrive className="h-3.5 w-3.5 text-sky-600" /> Dung lượng Database D1
                </span>
                <span className="font-black text-slate-900 tabular-nums">{d1Pct.toFixed(3)}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${barColor(d1Pct)}`}
                  style={{ width: `${Math.max(d1Pct, 1.5)}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                <span>
                  Đã dùng: <b className="text-slate-800">{formatBytes(usage.d1UsedBytes)}</b>
                  {usage.mediaCount > 0 ? ` (${usage.mediaCount} ảnh)` : ''}
                </span>
                <span>Trần Free: <b>5 GB</b></span>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-3 text-xs text-slate-400">Đang đo hạn mức từ Cloudflare D1...</div>
        )}
      </div>
    </div>
  );
};
