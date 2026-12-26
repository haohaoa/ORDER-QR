import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  HardDrive,
  RefreshCw,
  ShoppingBag,
  Store,
  Users,
  UtensilsCrossed,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import type { StoreItem } from '../types';
import { formatNumber, getStorePlanMeta } from '../utils/format';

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

  const activeStores = stores.filter((s) => s.status === 'active').length;
  const lockedStores = stores.length - activeStores;
  const totalOrders = stores.reduce((s, x) => s + (x.counts?.orders || 0), 0);
  const totalDishes = stores.reduce((s, x) => s + (x.counts?.menu || 0), 0);
  const totalTables = stores.reduce((s, x) => s + (x.counts?.tables || 0), 0);
  const totalUsers = stores.reduce((s, x) => s + (x.counts?.users || 0), 0);

  const reqPct = usage ? Math.min(100, (usage.requestsToday / usage.requestsLimit) * 100) : 0;
  const d1Pct = usage ? Math.min(100, (usage.d1UsedBytes / usage.d1LimitBytes) * 100) : 0;
  const barColor = (pct: number) => (pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">Tổng quan toàn hệ thống</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Theo dõi toàn bộ các quán, số lượng đơn hàng, nhân viên &amp; hạn mức Cloudflare Free.
          </p>
        </div>
        <button
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-amber-600' : ''}`} />
          {loading ? 'Đang tải...' : 'Làm mới'}
        </button>
      </div>

      {/* 4 Top KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Tổng số quán</span>
            <Store className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{stores.length}</div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5">
            <b className="text-emerald-700">{activeStores} hoạt động</b>
            {lockedStores > 0 ? ` • ${lockedStores} khóa` : ''}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Tổng đơn hàng</span>
            <ShoppingBag className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            {formatNumber(usage?.ordersTotal ?? totalOrders)}
          </div>
          <div className="text-[10px] sm:text-[11px] text-amber-700 font-semibold mt-0.5">
            Hôm nay: {formatNumber(usage?.ordersToday || 0)} đơn
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Món ăn &amp; Bàn QR</span>
            <UtensilsCrossed className="h-4 w-4 text-sky-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{formatNumber(totalDishes)}</div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5">
            {formatNumber(totalTables)} bàn đang cấu hình
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">Tài khoản &amp; Push</span>
            <Users className="h-4 w-4 text-violet-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{formatNumber(totalUsers)}</div>
          <div className="text-[10px] sm:text-[11px] text-emerald-700 font-semibold mt-0.5">
            {formatNumber(usage?.pushDeviceCount || 0)} máy bật thông báo
          </div>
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
            onClick={onGoQuota}
            className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:text-amber-900 cursor-pointer"
          >
            Xem chi tiết <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {usage ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                  <Zap className="h-3.5 w-3.5 text-amber-600" /> Lượt gọi Worker hôm nay
                </span>
                <span className="font-black text-slate-900">{reqPct.toFixed(2)}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${barColor(reqPct)}`}
                  style={{ width: `${Math.max(reqPct, 1.5)}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Đã dùng: <b className="text-slate-800">{formatNumber(usage.requestsToday)}</b></span>
                <span>Trần Free: <b>{formatNumber(usage.requestsLimit)}/ngày</b></span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                  <HardDrive className="h-3.5 w-3.5 text-sky-600" /> Dung lượng Database D1
                </span>
                <span className="font-black text-slate-900">{d1Pct.toFixed(3)}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${barColor(d1Pct)}`}
                  style={{ width: `${Math.max(d1Pct, 1.5)}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500">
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

      {/* All Stores Overview Table / Cards */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">Danh sách toàn bộ quán ({stores.length})</h3>
          <button
            onClick={onGoStores}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
          >
            Quản lý / Tạo quán mới <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {stores.map((st) => {
            const expired = Boolean(st.expiresAt && new Date(st.expiresAt).getTime() < Date.now());
            const planMeta = getStorePlanMeta(st.plan, st.expiresAt);
            return (
              <div
                key={st.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-extrabold text-slate-900">{st.name}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${planMeta.badgeCls}`}>
                        {planMeta.label}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-500 mt-0.5">
                      ?store={st.slug}
                      {st.ownerName ? ` • ${st.ownerName}` : ''}
                      {st.expiresAt ? ` • Hạn: ${new Date(st.expiresAt).toLocaleDateString('vi-VN')}` : ' • Vĩnh viễn'}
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

                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                    <span><b>{st.counts?.tables || 0}</b> bàn</span>
                    <span><b>{st.counts?.menu || 0}</b> món</span>
                    <span><b>{formatNumber(st.counts?.orders || 0)}</b> đơn</span>
                    <span><b>{st.counts?.users || 0}</b> NV</span>
                  </div>
                  <button
                    onClick={() => onSelectStore(st)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                  >
                    Vào quán <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
