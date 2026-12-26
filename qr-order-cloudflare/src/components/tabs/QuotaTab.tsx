import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  HardDrive,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { BrandLoader } from '../BrandSplash';
import { apiRequest } from '../../services/api';
import { formatNumber, formatTimeShort } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';

interface SystemUsageData {
  today: string;
  requestsToday: number;
  requestsLimit: number;
  d1UsedBytes: number;
  d1LimitBytes: number;
  d1ReadsLimit: number;
  d1WritesLimit: number;
  mediaCount: number;
  mediaBytes: number;
  ordersTotal: number;
  ordersToday: number;
  menuCount: number;
  tableCount: number;
  userCount: number;
  pushDeviceCount: number;
  checkedAt: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const QuotaTab: React.FC = () => {
  const { toast } = useDialog();
  const [usage, setUsage] = useState<SystemUsageData | null>(null);
  const [loading, setLoading] = useState(false);

  const loadUsage = useCallback(
    async (notify = false) => {
      setLoading(true);
      const res = await apiRequest<{ usage?: SystemUsageData }>('getSystemUsage');
      setLoading(false);
      if (res.ok && res.usage) {
        setUsage(res.usage);
        if (notify) toast('Đã cập nhật số liệu hạn mức mới nhất!', 'success');
      } else if (notify) {
        toast(res.error || 'Không lấy được số liệu hạn mức', 'error');
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadUsage(false);
  }, [loadUsage]);

  const reqPct = usage ? Math.min(100, (usage.requestsToday / usage.requestsLimit) * 100) : 0;
  const d1Pct = usage ? Math.min(100, (usage.d1UsedBytes / usage.d1LimitBytes) * 100) : 0;
  const mediaPctOfD1 =
    usage && usage.d1UsedBytes > 0 ? Math.min(100, (usage.mediaBytes / usage.d1UsedBytes) * 100) : 0;
  const maxPct = Math.max(reqPct, d1Pct);

  const statusMeta =
    maxPct >= 90
      ? {
          title: 'Sắp chạm trần gói Free — Nên nâng cấp gói $5/tháng',
          desc: 'Một hoặc nhiều tài nguyên đã vượt 90% ngưỡng miễn phí trong ngày/dung lượng.',
          cls: 'border-rose-300 bg-rose-50 text-rose-900',
          iconCls: 'bg-rose-100 text-rose-600',
          icon: ShieldAlert,
        }
      : maxPct >= 70
      ? {
          title: 'Mức sử dụng cao — Nên theo dõi sát',
          desc: 'Hệ thống đang vượt 70% hạn mức Free. Chưa bị gián đoạn nhưng nên chuẩn bị nâng cấp khi thêm quán.',
          cls: 'border-amber-300 bg-amber-50 text-amber-900',
          iconCls: 'bg-amber-100 text-amber-700',
          icon: TrendingUp,
        }
      : {
          title: 'Rất an toàn — Đang chạy dư dả trên gói Free (0đ)',
          desc: 'Chưa cần nâng cấp. Bạn có thể tiếp tục vận hành bình thường và thêm nhiều đơn / món / quán nhỏ.',
          cls: 'border-emerald-200 bg-emerald-50 text-emerald-900',
          iconCls: 'bg-emerald-100 text-emerald-700',
          icon: CheckCircle2,
        };

  const StatusIcon = statusMeta.icon;
  const barColor = (pct: number) => (pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500');

  const avgOrderBytes = 1200; // ~1.2 KB/đơn SQL chuẩn hóa
  const remainingD1Bytes = usage ? Math.max(0, usage.d1LimitBytes - usage.d1UsedBytes) : 0;
  const estRemainingOrders = Math.floor(remainingD1Bytes / avgOrderBytes);
  const estRemainingReq = usage ? Math.max(0, usage.requestsLimit - usage.requestsToday) : 0;

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Top header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">Hạn mức &amp; Tài nguyên Cloudflare</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Theo dõi trực tiếp gói Free hiện tại để chủ động nâng cấp đúng lúc khi quy mô tăng.
          </p>
        </div>
        <button
          onClick={() => void loadUsage(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 transition cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Đang đo...' : 'Đo lại ngay'}
        </button>
      </div>

      {/* Status banner */}
      {usage && (
        <div className={`flex items-start gap-3 rounded-2xl border p-4 ${statusMeta.cls}`}>
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${statusMeta.iconCls}`}>
            <StatusIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-extrabold">{statusMeta.title}</div>
            <p className="text-xs opacity-90 mt-0.5">{statusMeta.desc}</p>
            <p className="text-[11px] opacity-75 mt-1">
              Ngày thống kê: <b>{usage.today}</b> • Cập nhật lúc: <b>{formatTimeShort(usage.checkedAt)}</b>
            </p>
          </div>
        </div>
      )}

      {/* Main 2 progress cards */}
      {usage ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Worker Requests */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                    <Zap className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">Lượt gọi Worker hôm nay</div>
                    <div className="text-[11px] text-slate-500">1 request = 1 lượt gọi API backend</div>
                  </div>
                </div>
                <span className="text-lg font-black text-slate-900">{reqPct.toFixed(2)}%</span>
              </div>

              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${barColor(reqPct)}`}
                  style={{ width: `${Math.max(reqPct, 1.5)}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">Đã dùng</div>
                  <div className="font-extrabold text-slate-900">{formatNumber(usage.requestsToday)}</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">Còn lại hôm nay</div>
                  <div className="font-extrabold text-emerald-700">{formatNumber(estRemainingReq)}</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">Trần Free/ngày</div>
                  <div className="font-extrabold text-slate-900">{formatNumber(usage.requestsLimit)}</div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Đếm nội bộ (đệm RAM, ghi mỗi 25 lượt để tiết kiệm D1). Số tuyệt đối 100% xem thêm ở{' '}
                <b>Cloudflare Dashboard → Workers → Analytics</b>.
              </p>
            </div>

            {/* D1 Database Storage */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                    <HardDrive className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">Dung lượng Database D1</div>
                    <div className="text-[11px] text-slate-500">Gồm toàn bộ đơn, menu, tài khoản &amp; ảnh nén</div>
                  </div>
                </div>
                <span className="text-lg font-black text-slate-900">{d1Pct.toFixed(3)}%</span>
              </div>

              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${barColor(d1Pct)}`}
                  style={{ width: `${Math.max(d1Pct, 1.5)}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">Đã dùng</div>
                  <div className="font-extrabold text-slate-900">{formatBytes(usage.d1UsedBytes)}</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">Còn trống</div>
                  <div className="font-extrabold text-emerald-700">{formatBytes(remainingD1Bytes)}</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">Trần Free</div>
                  <div className="font-extrabold text-slate-900">5 GB</div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Trong đó <b>ảnh món ăn ({usage.mediaCount} file)</b> chiếm{' '}
                <b>{formatBytes(usage.mediaBytes)}</b> ({mediaPctOfD1.toFixed(1)}% dung lượng DB hiện tại).
              </p>
            </div>
          </div>

          {/* Resource counts grid */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-slate-700" />
              <h3 className="text-sm font-extrabold text-slate-900">Chi tiết dữ liệu đang lưu</h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {[
                { label: 'Đơn hôm nay', val: formatNumber(usage.ordersToday), tone: 'text-amber-700' },
                { label: 'Tổng đơn hàng', val: formatNumber(usage.ordersTotal), tone: 'text-slate-900' },
                { label: 'Món thực đơn', val: formatNumber(usage.menuCount), tone: 'text-slate-900' },
                { label: 'Số bàn / QR', val: formatNumber(usage.tableCount), tone: 'text-slate-900' },
                { label: 'Tài khoản NV', val: formatNumber(usage.userCount), tone: 'text-slate-900' },
                { label: 'Máy bật Push', val: formatNumber(usage.pushDeviceCount), tone: 'text-emerald-700' },
                { label: 'Ảnh lưu D1', val: formatNumber(usage.mediaCount), tone: 'text-sky-700' },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-center">
                  <div className={`text-lg font-black ${stat.tone}`}>{stat.val}</div>
                  <div className="text-[10px] font-semibold text-slate-500 mt-0.5">{stat.label}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-slate-400" />
                Ước tính còn lưu thêm được <b>~{formatNumber(estRemainingOrders)}</b> đơn hàng nữa trên gói Free
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5 text-slate-400" />
                Trần D1 đọc/ghi miễn phí: <b>{formatNumber(usage.d1ReadsLimit)}</b> đọc &amp;{' '}
                <b>{formatNumber(usage.d1WritesLimit)}</b> ghi mỗi ngày
              </span>
            </div>
          </div>

          {/* Free vs Paid comparison */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3 overflow-x-auto">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-amber-600" />
              <h3 className="text-sm font-extrabold text-slate-900">Khi nào nên nâng cấp gói Cloudflare?</h3>
            </div>
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-bold">Hạng mục</th>
                  <th className="py-2 pr-3 font-bold text-emerald-700">Gói Free (đang dùng • 0đ)</th>
                  <th className="py-2 font-bold text-amber-700">Workers Paid (~$5/tháng ≈ 125k)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr>
                  <td className="py-2.5 pr-3 font-semibold">Lượt gọi Worker</td>
                  <td className="py-2.5 pr-3">100.000 lượt / ngày</td>
                  <td className="py-2.5 font-semibold">10.000.000 lượt / tháng (+phụ phí rất rẻ)</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-semibold">Dung lượng D1 SQL</td>
                  <td className="py-2.5 pr-3">5 GB</td>
                  <td className="py-2.5 font-semibold">25 GB (tính theo mức dùng thực tế)</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-semibold">Lượt đọc / ghi D1</td>
                  <td className="py-2.5 pr-3">5 triệu đọc &amp; 100.000 ghi / ngày</td>
                  <td className="py-2.5 font-semibold">25 tỷ đọc &amp; 50 triệu ghi / tháng</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-semibold">Phù hợp quy mô</td>
                  <td className="py-2.5 pr-3">1 quán hoặc ~10–25 quán nhỏ (đã tối ưu Push)</td>
                  <td className="py-2.5 font-semibold">Hàng trăm quán bán user (thuê bao tháng)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
          {loading ? (
            <BrandLoader size="md" label="Đang đo hạn mức Cloudflare D1..." />
          ) : (
            'Bấm "Đo lại ngay" để kiểm tra hạn mức.'
          )}
        </div>
      )}
    </div>
  );
};
