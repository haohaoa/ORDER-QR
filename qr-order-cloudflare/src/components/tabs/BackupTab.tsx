import React, { useCallback, useEffect, useState } from 'react';
import { Activity, DatabaseBackup, Download, FileSpreadsheet, HardDrive, RefreshCw, Save, Upload } from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { Order, StoreSettings } from '../../types';
import { exportFullBackupExcel, exportOrdersReportExcel, importFullBackupExcel } from '../../utils/excel';
import { buildVietQrUrl, formatNumber, VN_BANKS } from '../../utils/format';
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

interface BackupTabProps {
  orders: Order[];
  settings: StoreSettings | null;
  onRefresh: () => void;
}

export const BackupTab: React.FC<BackupTabProps> = ({ orders, settings, onRefresh }) => {
  const { confirm, toast } = useDialog();
  const [usage, setUsage] = useState<SystemUsageData | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);

  const loadUsage = useCallback(async () => {
    setUsageLoading(true);
    const res = await apiRequest<{ usage?: SystemUsageData }>('getSystemUsage');
    setUsageLoading(false);
    if (res.ok && res.usage) setUsage(res.usage);
  }, []);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);
  const [storeName, setStoreName] = useState(settings?.storeName || 'OrderQR Bistro');
  const [dailyReportHour, setDailyReportHour] = useState(settings?.dailyReportHour ?? 22);
  const [holidaysText, setHolidaysText] = useState((settings?.holidays || []).join('\n'));
  const [skipEmptyReports, setSkipEmptyReports] = useState(settings?.skipEmptyReports ?? true);
  const [bankCode, setBankCode] = useState(settings?.bankCode || 'MB');
  const [bankAccountNo, setBankAccountNo] = useState(settings?.bankAccountNo || '');
  const [bankAccountName, setBankAccountName] = useState(settings?.bankAccountName || '');

  const handleExportReport = async () => {
    await exportOrdersReportExcel(orders);
    toast('Đã xuất báo cáo doanh thu (.xlsx)!', 'success');
  };

  const handleFullBackup = async () => {
    const res = await apiRequest<{ data: Record<string, Record<string, unknown>[]> }>('exportBackupJson');
    if (!res.ok) {
      toast(res.error || 'Không thể lấy dữ liệu sao lưu', 'error');
      return;
    }
    await exportFullBackupExcel(res.data);
    toast('Đã xuất file sao lưu toàn hệ thống (nhiều sheet .xlsx)!', 'success');
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ok = await confirm(
      'Khôi phục toàn bộ dữ liệu',
      'Thao tác này sẽ ghi đè dữ liệu hiện tại bằng dữ liệu từ file Excel. Bạn chắc chắn muốn tiếp tục?',
      { danger: true, confirmText: 'Khôi phục ngay' }
    );
    if (!ok) return;
    try {
      const data = await importFullBackupExcel(file);
      const res = await apiRequest('importBackupJson', { data });
      if (res.ok) {
        toast('Khôi phục dữ liệu thành công!', 'success');
        onRefresh();
      } else {
        toast(res.error || 'Khôi phục thất bại', 'error');
      }
    } catch (err: any) {
      toast(err.message || 'File sao lưu không hợp lệ', 'error');
    }
  };

  const saveSettings = async () => {
    const holidays = holidaysText.split('\n').map((s) => s.trim()).filter(Boolean);
    const res = await apiRequest('saveSettings', {
      key: 'storeConfig',
      value: {
        ...settings,
        storeName,
        dailyReportHour: Number(dailyReportHour),
        holidays,
        skipEmptyReports,
        bankCode,
        bankAccountNo: bankAccountNo.trim(),
        bankAccountName: bankAccountName.trim().toUpperCase(),
      },
    });
    if (res.ok) {
      toast('Đã lưu cài đặt cửa hàng & lịch báo cáo!', 'success');
      onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      {/* Cloudflare Free Quota Monitor */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">Hạn mức Cloudflare Free</h3>
              <p className="text-[11px] text-slate-500">
                Theo dõi trực tiếp để biết khi nào sắp chạm trần &amp; cần nâng cấp gói $5/tháng
              </p>
            </div>
          </div>
          <button
            onClick={() => void loadUsage()}
            disabled={usageLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${usageLoading ? 'animate-spin text-amber-600' : ''}`} />
            {usageLoading ? 'Đang đo...' : 'Đo lại'}
          </button>
        </div>

        {usage ? (
          (() => {
            const reqPct = Math.min(100, (usage.requestsToday / usage.requestsLimit) * 100);
            const d1Pct = Math.min(100, (usage.d1UsedBytes / usage.d1LimitBytes) * 100);
            const maxPct = Math.max(reqPct, d1Pct);
            const statusTone =
              maxPct >= 90
                ? { label: 'Sắp chạm trần — Nên nâng cấp $5/tháng', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
                : maxPct >= 70
                ? { label: 'Đang dùng cao — Theo dõi thêm', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
                : { label: 'Rất an toàn — Chưa cần nâng cấp', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
            const barColor = (pct: number) =>
              pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500';

            return (
              <div className="space-y-4">
                <div className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold ${statusTone.cls}`}>
                  <span>{statusTone.label}</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Worker Requests Today */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-700">Lượt gọi Worker hôm nay ({usage.today})</span>
                      <span className="font-extrabold text-slate-900">{reqPct.toFixed(2)}%</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${barColor(reqPct)}`}
                        style={{ width: `${Math.max(reqPct, 1)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>Đã dùng: <b className="text-slate-800">{formatNumber(usage.requestsToday)}</b> lượt</span>
                      <span>Trần Free: <b>{formatNumber(usage.requestsLimit)}</b>/ngày</span>
                    </div>
                  </div>

                  {/* D1 Storage */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                        <HardDrive className="h-3.5 w-3.5" /> Dung lượng Database D1
                      </span>
                      <span className="font-extrabold text-slate-900">{d1Pct.toFixed(3)}%</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${barColor(d1Pct)}`}
                        style={{ width: `${Math.max(d1Pct, 1)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>
                        Đã dùng: <b className="text-slate-800">{formatBytes(usage.d1UsedBytes)}</b>
                        {usage.mediaCount > 0 ? ` (Ảnh: ${formatBytes(usage.mediaBytes)} / ${usage.mediaCount} file)` : ''}
                      </span>
                      <span>Trần Free: <b>5 GB</b></span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                  {[
                    { label: 'Đơn hôm nay', val: usage.ordersToday },
                    { label: 'Tổng đơn', val: usage.ordersTotal },
                    { label: 'Món ăn', val: usage.menuCount },
                    { label: 'Số bàn', val: usage.tableCount },
                    { label: 'Tài khoản', val: usage.userCount },
                    { label: 'Máy Push', val: usage.pushDeviceCount },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl border border-slate-100 bg-slate-50 px-2 py-2">
                      <div className="text-sm sm:text-base font-black text-slate-900">{formatNumber(item.val)}</div>
                      <div className="text-[10px] font-semibold text-slate-500">{item.label}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()
        ) : (
          <div className="py-4 text-center text-xs text-slate-400">
            {usageLoading ? 'Đang lấy số liệu thực tế từ Cloudflare D1...' : 'Bấm "Đo lại" để kiểm tra hạn mức.'}
          </div>
        )}
      </div>

      {/* Excel cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <FileSpreadsheet className="h-7 w-7 text-emerald-600 mb-3" />
            <h3 className="font-extrabold text-slate-900">Báo cáo doanh thu</h3>
            <p className="text-xs text-slate-500 mt-1">Xuất chi tiết toàn bộ đơn hàng, trạng thái thanh toán & doanh thu ra file .xlsx.</p>
          </div>
          <button
            onClick={handleExportReport}
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <Download className="h-4 w-4" /> Xuất Báo cáo (.xlsx)
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <DatabaseBackup className="h-7 w-7 text-amber-600 mb-3" />
            <h3 className="font-extrabold text-slate-900">Sao lưu toàn hệ thống</h3>
            <p className="text-xs text-slate-500 mt-1">Xuất 1 file Excel chứa đầy đủ tất cả các bảng dữ liệu (Menu, Bàn, Đơn, Quy trình, Audit...).</p>
          </div>
          <button
            onClick={handleFullBackup}
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
          >
            <Download className="h-4 w-4" /> Tải Backup (.xlsx)
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <Upload className="h-7 w-7 text-rose-600 mb-3" />
            <h3 className="font-extrabold text-slate-900">Khôi phục từ Excel</h3>
            <p className="text-xs text-slate-500 mt-1">Nạp lại file Backup nhiều sheet (.xlsx) để phục hồi toàn bộ trạng thái hệ thống.</p>
          </div>
          <label className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer">
            <Upload className="h-4 w-4" /> Chọn file Backup
            <input type="file" accept=".xlsx" onChange={handleRestore} className="hidden" />
          </label>
        </div>
      </div>

      {/* Store Settings */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <h3 className="text-base font-extrabold text-slate-900">Cài đặt cửa hàng & Lịch báo cáo tự động</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tên cửa hàng</label>
            <input
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Giờ gửi báo cáo chốt ca (0-23)</label>
            <input
              type="number"
              min={0}
              max={23}
              value={dailyReportHour}
              onChange={(e) => setDailyReportHour(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Danh sách ngày nghỉ lễ (bỏ qua cảnh báo SLA & báo cáo tự động, định dạng YYYY-MM-DD mỗi dòng 1 ngày)
          </label>
          <textarea
            rows={3}
            value={holidaysText}
            onChange={(e) => setHolidaysText(e.target.value)}
            placeholder={'2026-01-01\n2026-04-30'}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
          />
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={skipEmptyReports}
            onChange={(e) => setSkipEmptyReports(e.target.checked)}
          />
          Im lặng không gửi báo cáo thừa khi trong ngày không có đơn phát sinh hoặc đơn tồn
        </label>

        {/* Thiết lập Tài khoản Ngân hàng (VietQR) */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900">
              Tài khoản Ngân hàng nhận chuyển khoản (Mã VietQR)
            </h4>
            <p className="text-xs text-slate-500">
              Dùng để tự động hiển thị mã QR chuyển khoản đúng số tiền khi khách chọn thanh toán bằng ngân hàng.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ngân hàng</label>
              <select
                value={bankCode}
                onChange={(e) => setBankCode(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {VN_BANKS.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Số tài khoản</label>
              <input
                value={bankAccountNo}
                onChange={(e) => setBankAccountNo(e.target.value)}
                placeholder="VD: 0987654321"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên chủ tài khoản</label>
              <input
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value.toUpperCase())}
                placeholder="NGUYEN VAN A"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
          </div>
          {bankAccountNo.trim() && (
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
              <img
                src={buildVietQrUrl({
                  bankCode,
                  bankAccountNo,
                  bankAccountName,
                  amount: 10000,
                  memo: 'TEST ORDERQR',
                })}
                alt="VietQR preview"
                className="h-20 w-20 rounded-lg border border-slate-200 bg-white object-contain"
              />
              <div className="text-xs text-slate-600">
                <div className="font-bold text-slate-900">Xem trước mã VietQR</div>
                <div>{bankCode} • {bankAccountNo}</div>
                <div className="uppercase">{bankAccountName || '—'}</div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            onClick={saveSettings}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
          >
            <Save className="h-4 w-4" /> Lưu cài đặt
          </button>
        </div>
      </div>
    </div>
  );
};
