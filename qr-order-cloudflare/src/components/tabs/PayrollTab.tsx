import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  LocateFixed,
  MapPin,
  Pencil,
  RefreshCw,
  Save,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { AttendanceLog, StoreGpsSettings, User } from '../../types';
import { formatDateTime, formatVnd } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';

interface PayrollStaffRow {
  userId: string;
  fullName: string;
  email: string;
  isOnShift: boolean;
  hourlyRate: number;
  shifts: number;
  totalMinutes: number;
  totalEarned: number;
  bonus: number;
  deduction: number;
  finalAmount: number;
  payStatus: 'paid' | 'unpaid';
  paidAt: string;
  payNote: string;
}

interface PayrollTabProps {
  user: User;
}

export const PayrollTab: React.FC<PayrollTabProps> = ({ user }) => {
  const { toast } = useDialog();
  const isManager = Boolean(
    user.isSuperAdmin || user.permissions.adminAccounts || user.permissions.manageGeneral
  );

  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [payDay, setPayDay] = useState(5);
  const [payrollNote, setPayrollNote] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [staffSummary, setStaffSummary] = useState<PayrollStaffRow[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [viewMode, setViewMode] = useState<'summary' | 'logs'>('summary');

  // Cấu hình tọa độ GPS chấm công của quán
  const [gps, setGps] = useState<StoreGpsSettings>({ enabled: false, lat: 0, lng: 0, radius: 150 });
  const [gpsRadius, setGpsRadius] = useState(150);
  const [samplingGps, setSamplingGps] = useState(false);
  const [sampleProgress, setSampleProgress] = useState(0);
  const [sampledCoords, setSampledCoords] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [savingGps, setSavingGps] = useState(false);

  // Modal chốt lương / thưởng / khấu trừ
  const [paying, setPaying] = useState<{
    row: PayrollStaffRow;
    bonus: number;
    deduction: number;
    note: string;
  } | null>(null);

  // Modal cập nhật mức lương theo giờ (₫/giờ) cho nhân viên
  const [editingRate, setEditingRate] = useState<{
    row: PayrollStaffRow;
    rate: number;
    recalcMonth: boolean;
  } | null>(null);
  const [savingRate, setSavingRate] = useState(false);

  const loadData = async (m = month) => {
    setLoading(true);
    const res = await apiRequest<{
      payDay?: number;
      payrollNote?: string;
      gps?: StoreGpsSettings;
      staffSummary?: PayrollStaffRow[];
      logs?: AttendanceLog[];
    }>('getAttendanceSummary', { month: m });
    setLoading(false);
    setInitialized(true);
    if (!res.ok) {
      toast(res.error || 'Không tải được dữ liệu chấm công & lương', 'error');
      return;
    }
    if (typeof res.payDay === 'number') setPayDay(res.payDay);
    if (typeof res.payrollNote === 'string') setPayrollNote(res.payrollNote);
    if (res.gps) {
      setGps(res.gps);
      setGpsRadius(res.gps.radius || 150);
    }
    setStaffSummary(res.staffSummary || []);
    setLogs(res.logs || []);
  };

  // Lấy mẫu tọa độ GPS trong ~3.5 giây để vị trí chính xác nhất (chọn mẫu có sai số accuracy nhỏ nhất)
  const handleSampleStoreGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast('Thiết bị hoặc trình duyệt không hỗ trợ định vị GPS.', 'error');
      return;
    }
    setSamplingGps(true);
    setSampleProgress(1);
    setSampledCoords(null);
    let best: { lat: number; lng: number; accuracy: number } | null = null;
    let watchId: number | null = null;
    const startedAt = Date.now();
    const durationMs = 3500;

    const finish = () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      window.clearInterval(timer);
      setSamplingGps(false);
      setSampleProgress(0);
      if (best) {
        setSampledCoords(best);
        toast(`Đã lấy tọa độ chuẩn xác (sai số ±${best.accuracy}m). Bấm "Xác nhận & lưu GPS" để kích hoạt!`, 'success');
      } else {
        toast('Không lấy được tín hiệu GPS. Vui lòng bật quyền Vị trí và thử lại.', 'error');
      }
    };

    const timer = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - startedAt) / durationMs) * 100));
      setSampleProgress(pct);
      if (Date.now() - startedAt >= durationMs) {
        finish();
      }
    }, 150);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const candidate = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0),
        };
        if (!best || candidate.accuracy < best.accuracy) {
          best = candidate;
        }
      },
      (err) => {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        window.clearInterval(timer);
        setSamplingGps(false);
        setSampleProgress(0);
        toast(
          err.code === err.PERMISSION_DENIED
            ? 'Bạn chưa cấp quyền Vị trí (GPS). Vui lòng cho phép vị trí trong trình duyệt!'
            : 'Lỗi lấy tọa độ GPS. Hãy thử đứng gần cửa sổ/ngoài trời hơn.',
          'error'
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
    );
  };

  const handleSaveGps = async (enabled: boolean) => {
    const targetLat = sampledCoords?.lat ?? gps.lat;
    const targetLng = sampledCoords?.lng ?? gps.lng;
    if (enabled && (!targetLat || !targetLng)) {
      toast('Vui lòng bấm "Lấy tọa độ quán" trước khi lưu!', 'warning');
      return;
    }
    setSavingGps(true);
    const res = await apiRequest<{ gps?: StoreGpsSettings }>('saveStoreGpsSettings', {
      enabled,
      lat: targetLat,
      lng: targetLng,
      radius: gpsRadius,
    });
    setSavingGps(false);
    if (!res.ok) {
      toast(res.error || 'Không lưu được cấu hình GPS', 'error');
      return;
    }
    if (res.gps) setGps(res.gps);
    setSampledCoords(null);
    toast(
      enabled
        ? `Đã bật chấm công GPS (bán kính ${gpsRadius}m)! Nhân viên sẽ bắt buộc bật vị trí khi làm việc.`
        : 'Đã tắt yêu cầu GPS. Nhân viên vẫn check-in/out bình thường và giờ làm vẫn được lưu.',
      'success'
    );
  };

  useEffect(() => {
    void loadData(month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    const res = await apiRequest('savePayrollSettings', { payDay, payrollNote });
    setSavingSettings(false);
    if (!res.ok) {
      toast(res.error || 'Không lưu được cài đặt trả lương', 'error');
      return;
    }
    toast(`Đã lưu ngày trả lương: ngày ${payDay} hàng tháng!`, 'success');
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRate) return;
    const rate = Math.max(0, Math.round(Number(editingRate.rate || 0)));
    setSavingRate(true);
    const res = await apiRequest<{ updatedShifts?: number }>('updateStaffHourlyRate', {
      userId: editingRate.row.userId,
      hourlyRate: rate,
      month,
      recalcMonth: editingRate.recalcMonth,
    });
    setSavingRate(false);
    if (!res.ok) {
      toast(res.error || 'Không thể cập nhật lương giờ', 'error');
      return;
    }
    const extra = res.updatedShifts ? ` (đã tính lại ${res.updatedShifts} ca)` : '';
    toast(`Đã lưu lương ${formatVnd(rate)}/giờ cho ${editingRate.row.fullName}${extra}!`, 'success');
    setEditingRate(null);
    void loadData(month);
  };

  const handleConfirmPay = async (e: React.FormEvent, status: 'paid' | 'unpaid') => {
    e.preventDefault();
    if (!paying) return;
    const finalAmount = Math.max(0, paying.row.totalEarned + paying.bonus - paying.deduction);
    const res = await apiRequest('markPayrollPaid', {
      userId: paying.row.userId,
      month,
      baseAmount: paying.row.totalEarned,
      bonus: paying.bonus,
      deduction: paying.deduction,
      status,
      note: paying.note,
    });
    if (!res.ok) {
      toast(res.error || 'Không thể cập nhật trạng thái trả lương', 'error');
      return;
    }
    toast(
      status === 'paid'
        ? `Đã chốt trả lương cho ${paying.row.fullName} (${formatVnd(finalAmount)})!`
        : `Đã chuyển ${paying.row.fullName} về chưa trả.`,
      'success'
    );
    setPaying(null);
    void loadData(month);
  };

  const exportCsv = () => {
    const header = [
      'Nhân viên',
      'Tài khoản',
      'Số ca',
      'Tổng giờ',
      'Lương/giờ',
      'Lương giờ làm',
      'Thưởng',
      'Khấu trừ',
      'Thực nhận',
      'Trạng thái',
      'Ghi chú',
    ];
    const rows = staffSummary.map((r) => [
      `"${r.fullName.replace(/"/g, '""')}"`,
      r.email,
      r.shifts,
      (r.totalMinutes / 60).toFixed(2),
      r.hourlyRate,
      r.totalEarned,
      r.bonus,
      r.deduction,
      r.finalAmount,
      r.payStatus === 'paid' ? 'Đã trả' : 'Chưa trả',
      `"${(r.payNote || '').replace(/"/g, '""')}"`,
    ]);
    const csv = '\uFEFF' + [header.join(','), ...rows.map((x) => x.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bang-luong-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const missingRateCount = useMemo(
    () => staffSummary.filter((r) => r.hourlyRate <= 0).length,
    [staffSummary]
  );

  const totals = useMemo(() => {
    const onShift = staffSummary.filter((s) => s.isOnShift).length;
    const totalMinutes = staffSummary.reduce((s, r) => s + r.totalMinutes, 0);
    const totalPayroll = staffSummary.reduce((s, r) => s + r.finalAmount, 0);
    const paidCount = staffSummary.filter((s) => s.payStatus === 'paid').length;
    return { onShift, totalMinutes, totalPayroll, paidCount };
  }, [staffSummary]);

  if (!initialized) {
    return (
      <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-xs font-semibold text-slate-500">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-amber-600" />
        Đang tải cấu hình chấm công &amp; lương...
      </div>
    );
  }

  // Khi quán CHƯA cấu hình tọa độ GPS: ẩn toàn bộ thông tin lương/bảng công,
  // chỉ hiển thị duy nhất bảng chưa cấu hình tọa độ & hướng dẫn thiết lập.
  if (!gps.enabled) {
    return (
      <div className="mx-auto max-w-xl py-4 sm:py-8">
        <div className="rounded-3xl border border-amber-300 bg-amber-50/80 p-5 sm:p-7 shadow-sm space-y-5">
          <div className="flex flex-col items-center text-center gap-3">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-200/80 text-amber-900 shadow-inner">
              <MapPin className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <span className="inline-flex rounded-full bg-amber-200 px-3 py-0.5 text-[11px] font-bold text-amber-900">
                Chưa kích hoạt GPS
              </span>
              <h2 className="text-lg sm:text-xl font-black text-slate-900">
                Chưa cấu hình tọa độ quán
              </h2>
            </div>
          </div>

          {isManager ? (
            <>
              <div className="rounded-2xl bg-white border border-amber-200 px-4 py-3 text-center text-xs font-bold text-amber-950">
                Bật định vị GPS trên thiết bị rồi bấm <b>Lấy tọa độ quán</b>
              </div>

              {samplingGps && (
                <div className="rounded-2xl bg-white border border-amber-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                    <span className="inline-flex items-center gap-1.5">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-600" />
                      Đang lấy tọa độ chuẩn xác, vui lòng giữ yên máy...
                    </span>
                    <span>{sampleProgress}%</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-amber-100">
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all duration-150"
                      style={{ width: `${sampleProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {sampledCoords && !samplingGps && (
                <div className="rounded-2xl bg-white border border-emerald-300 p-3.5 text-xs text-emerald-900 text-center space-y-0.5">
                  <div className="font-extrabold">Đã bắt tọa độ chuẩn xác!</div>
                  <div>
                    {sampledCoords.lat.toFixed(6)}, {sampledCoords.lng.toFixed(6)}{' '}
                    <span className="text-emerald-700">(sai số ±{sampledCoords.accuracy}m)</span>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-center gap-2 rounded-2xl bg-white border border-slate-200 px-3 py-2 text-xs">
                  <span className="font-bold text-slate-500">Bán kính cho phép:</span>
                  {[100, 150, 200].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setGpsRadius(r)}
                      className={`h-8 rounded-xl px-3 text-xs font-extrabold transition cursor-pointer ${
                        gpsRadius === r
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {r}m
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={samplingGps || savingGps}
                    onClick={handleSampleStoreGps}
                    className="h-12 inline-flex items-center justify-center gap-2 rounded-2xl bg-white border border-slate-300 px-4 text-xs sm:text-sm font-extrabold text-slate-900 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                  >
                    <LocateFixed className={`h-4 w-4 text-amber-600 ${samplingGps ? 'animate-pulse' : ''}`} />
                    {samplingGps ? 'Đang định vị...' : 'Lấy tọa độ quán'}
                  </button>

                  <button
                    type="button"
                    disabled={samplingGps || savingGps || !sampledCoords}
                    onClick={() => void handleSaveGps(true)}
                    className="h-12 inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 text-xs sm:text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer shadow-xs"
                  >
                    <Save className="h-4 w-4" />
                    {savingGps ? 'Đang lưu...' : 'Xác nhận & bật GPS'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-2xl bg-white border border-amber-200 p-4 text-center text-xs text-slate-600">
              Vui lòng báo chủ quán vào mục <b>Chấm công &amp; Lương</b> để thiết lập tọa độ quán.
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Month Picker */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
            Chấm công &amp; Tính lương
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kỳ lương <b>{month}</b> • Ngày trả lương: <b>ngày {payDay} hàng tháng</b>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900"
          />
          <button
            type="button"
            onClick={() => void loadData(month)}
            disabled={loading}
            className="h-10 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-amber-600' : ''}`} />
            Làm mới
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="h-10 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> Xuất Excel
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
            <span>Nhân sự</span>
            <Users className="h-4 w-4 text-slate-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            {staffSummary.length}
          </div>
          <div className="text-[11px] font-semibold text-emerald-700 mt-0.5">
            {totals.onShift} đang trong ca
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
            <span>Tổng giờ làm</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            {(totals.totalMinutes / 60).toFixed(1)}h
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {logs.length} lượt chấm công
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
            <span>Quỹ lương tháng</span>
            <Banknote className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-amber-700 mt-1">
            {formatVnd(totals.totalPayroll)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {totals.paidCount}/{staffSummary.length} đã trả lương
          </div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-amber-800">
            <span>Ngày trả lương</span>
            <Calendar className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-amber-950 mt-1">
            Ngày {payDay}
          </div>
          <div className="text-[11px] text-amber-800 mt-0.5 truncate">
            Hàng tháng
          </div>
        </div>
      </div>

      {/* Cấu hình tọa độ GPS chấm công của quán (Hướng dẫn trực tiếp khi chưa bật) */}
      {isManager && (
        <div
          className={`rounded-2xl border p-4 shadow-xs space-y-3 ${
            gps.enabled
              ? 'border-emerald-200 bg-emerald-50/60'
              : 'border-amber-300 bg-amber-50/70'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  gps.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-200/80 text-amber-900'
                }`}
              >
                {gps.enabled ? <ShieldCheck className="h-5 w-5" /> : <MapPin className="h-5 w-5" />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {gps.enabled ? 'Chấm công GPS đang hoạt động' : 'Chưa cấu hình tọa độ GPS của quán'}
                  </h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      gps.enabled
                        ? 'bg-emerald-200/80 text-emerald-900'
                        : 'bg-amber-200 text-amber-900'
                    }`}
                  >
                    {gps.enabled ? `Bán kính ${gps.radius}m` : 'Đang tắt GPS'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  {gps.enabled
                    ? `Tọa độ quán: ${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)} • Nhân viên bắt buộc bật vị trí khi làm việc; rời quán quá 15 phút sẽ tự động tan ca & cảnh báo.`
                    : 'Hiện nhân viên vẫn Check-in / Tan ca & lưu giờ làm bình thường. Hãy cài đặt tọa độ để bắt buộc định vị và tự động tan ca khi nhân viên quên out!'}
                </p>
              </div>
            </div>
            {gps.enabled && (
              <button
                type="button"
                disabled={savingGps}
                onClick={() => void handleSaveGps(false)}
                className="h-8 rounded-xl border border-rose-200 bg-white px-3 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60 cursor-pointer shrink-0"
              >
                Tắt GPS
              </button>
            )}
          </div>

          {!gps.enabled && (
            <div className="rounded-xl bg-white/90 border border-amber-200 p-3 text-xs text-slate-700 space-y-1">
              <div className="font-extrabold text-amber-950 mb-1">Hướng dẫn thiết lập nhanh (1 lần duy nhất):</div>
              <div><b>Bước 1:</b> Đứng tại quán (gần quầy thu ngân hoặc chính giữa quán).</div>
              <div><b>Bước 2:</b> Bấm <b>Lấy tọa độ quán</b> bên dưới và đợi <b>3–5 giây</b> để điện thoại chốt vị trí chuẩn xác nhất.</div>
              <div><b>Bước 3:</b> Chọn bán kính cho phép rồi bấm <b>Xác nhận &amp; bật GPS</b>.</div>
            </div>
          )}

          {samplingGps && (
            <div className="rounded-xl bg-white border border-amber-200 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-600" />
                  Đang lấy tọa độ chuẩn xác, vui lòng giữ yên máy...
                </span>
                <span>{sampleProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-amber-100">
                <div
                  className="h-full rounded-full bg-amber-500 transition-all duration-150"
                  style={{ width: `${sampleProgress}%` }}
                />
              </div>
            </div>
          )}

          {sampledCoords && !samplingGps && (
            <div className="rounded-xl bg-white border border-emerald-300 p-3 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <div>
                <b>Đã bắt tọa độ mới:</b> {sampledCoords.lat.toFixed(6)}, {sampledCoords.lng.toFixed(6)}{' '}
                <span className="text-emerald-700">(sai số ±{sampledCoords.accuracy}m)</span>
              </div>
              <span className="text-[11px] font-bold text-emerald-700">Sẵn sàng lưu!</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-2.5 h-10 text-xs">
              <span className="font-bold text-slate-500">Bán kính:</span>
              {[100, 150, 200].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setGpsRadius(r)}
                  className={`h-7 rounded-lg px-2.5 text-[11px] font-extrabold transition cursor-pointer ${
                    gpsRadius === r
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {r}m
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={samplingGps || savingGps}
              onClick={handleSampleStoreGps}
              className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-slate-300 px-3.5 text-xs font-extrabold text-slate-900 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <LocateFixed className={`h-4 w-4 text-amber-600 ${samplingGps ? 'animate-pulse' : ''}`} />
              {samplingGps ? 'Đang định vị...' : gps.enabled ? 'Cập nhật lại tọa độ' : 'Lấy tọa độ quán'}
            </button>

            <button
              type="button"
              disabled={samplingGps || savingGps || (!sampledCoords && !gps.enabled)}
              onClick={() => void handleSaveGps(true)}
              className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              <Save className="h-4 w-4" />
              {savingGps ? 'Đang lưu...' : sampledCoords ? 'Xác nhận & bật GPS' : 'Lưu bán kính'}
            </button>
          </div>
        </div>
      )}

      {/* Cài đặt ngày trả lương (Chỉ chủ quán / quản lý) */}
      {isManager && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="w-full sm:w-44">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Ngày trả lương hàng tháng (1–31)
            </label>
            <input
              type="number"
              min={1}
              max={31}
              value={payDay}
              onChange={(e) => setPayDay(Math.min(31, Math.max(1, Number(e.target.value || 1))))}
              className="w-full h-10 rounded-xl border border-slate-300 px-3 text-sm font-extrabold text-slate-900"
            />
          </div>
          <div className="flex-1">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Ghi chú / Chính sách lương quán
            </label>
            <input
              value={payrollNote}
              onChange={(e) => setPayrollNote(e.target.value)}
              placeholder="VD: Chốt công cuối tháng, chuyển khoản ngày 5 hàng tháng..."
              className="w-full h-10 rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="h-10 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {savingSettings ? 'Đang lưu...' : 'Lưu cài đặt'}
          </button>
        </form>
      )}

      {/* Segmented Switch: Bảng lương / Lịch sử Check-in */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-200 p-1 max-w-sm">
        <button
          type="button"
          onClick={() => setViewMode('summary')}
          className={`h-10 rounded-xl text-xs font-extrabold transition cursor-pointer ${
            viewMode === 'summary' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-700'
          }`}
        >
          Bảng lương ({staffSummary.length})
        </button>
        <button
          type="button"
          onClick={() => setViewMode('logs')}
          className={`h-10 rounded-xl text-xs font-extrabold transition cursor-pointer ${
            viewMode === 'logs' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-700'
          }`}
        >
          Lịch sử ca ({logs.length})
        </button>
      </div>

      {/* View 1: Payroll Summary Table */}
      {viewMode === 'summary' ? (
        <div className="space-y-3">
          {isManager && missingRateCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div>
                <b>Có {missingRateCount} nhân viên chưa có mức lương/giờ</b> nên chưa tính được tiền công. Bấm nút{' '}
                <b>Đặt lương</b> ngay ở từng dòng bên dưới để cập nhật.
              </div>
            </div>
          )}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto thin-scroll">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-bold">Nhân viên</th>
                  <th className="px-3 py-3 font-bold text-right">Ca / Giờ</th>
                  <th className="px-3 py-3 font-bold text-right">Lương/giờ &amp; Tạm tính</th>
                  <th className="px-3 py-3 font-bold text-right">Thưởng / Phạt</th>
                  <th className="px-3 py-3 font-bold text-right">Thực nhận</th>
                  <th className="px-3 py-3 font-bold">Trạng thái</th>
                  {isManager && <th className="px-4 py-3 font-bold text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffSummary.map((row) => (
                  <tr key={row.userId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            row.isOnShift ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        />
                        {row.fullName}
                      </div>
                      <div className="text-[11px] text-slate-400">{row.email}</div>
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      <b className="text-slate-800">{(row.totalMinutes / 60).toFixed(1)}h</b>
                      <div className="text-[10px] text-slate-400">{row.shifts} ca</div>
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      <div className="font-semibold text-slate-700">{formatVnd(row.totalEarned)}</div>
                      {isManager ? (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingRate({
                              row,
                              rate: row.hourlyRate > 0 ? row.hourlyRate : 25000,
                              recalcMonth: true,
                            })
                          }
                          className={`mt-0.5 inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                            row.hourlyRate > 0
                              ? 'bg-slate-100 text-slate-700 hover:bg-amber-100 hover:text-amber-900'
                              : 'bg-amber-200 text-amber-950 hover:bg-amber-300'
                          }`}
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          {row.hourlyRate > 0 ? `${formatVnd(row.hourlyRate)}/h` : 'Đặt lương/h'}
                        </button>
                      ) : (
                        <div className="text-[10px] text-slate-400">
                          {row.hourlyRate > 0 ? `${formatVnd(row.hourlyRate)}/h` : 'Chưa đặt lương/h'}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {row.bonus > 0 && <div className="text-emerald-700 font-bold">+{formatVnd(row.bonus)}</div>}
                      {row.deduction > 0 && <div className="text-rose-600 font-bold">-{formatVnd(row.deduction)}</div>}
                      {row.bonus === 0 && row.deduction === 0 && <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap text-sm font-black text-amber-700 tabular-nums">
                      {formatVnd(row.finalAmount)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {row.payStatus === 'paid' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" /> Đã trả
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          Chưa trả
                        </span>
                      )}
                    </td>
                    {isManager && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingRate({
                                row,
                                rate: row.hourlyRate > 0 ? row.hourlyRate : 25000,
                                recalcMonth: true,
                              })
                            }
                            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {row.hourlyRate > 0 ? 'Sửa lương' : 'Đặt lương'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPaying({
                                row,
                                bonus: row.bonus,
                                deduction: row.deduction,
                                note: row.payNote,
                              })
                            }
                            className="rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                          >
                            {row.payStatus === 'paid' ? 'Xem / Sửa' : 'Chốt trả'}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {staffSummary.length === 0 && (
                  <tr>
                    <td colSpan={isManager ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                      {loading ? 'Đang tải bảng lương...' : 'Chưa có nhân viên nào.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      ) : (
        /* View 2: Check-in / Check-out History */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto thin-scroll">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-bold">Nhân viên</th>
                  <th className="px-3 py-3 font-bold">Vào ca</th>
                  <th className="px-3 py-3 font-bold">Tan ca</th>
                  <th className="px-3 py-3 font-bold text-right">Thời lượng</th>
                  <th className="px-4 py-3 font-bold text-right">Tiền công</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => {
                  const isManualOut = /\[NHẬP TAY/i.test(String(l.note || ''));
                  return (
                    <tr key={l.id} className={isManualOut ? 'bg-amber-50/70' : ''}>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">{l.fullName || 'Nhân viên'}</span>
                          {isManualOut && (
                            <span className="rounded-md border border-rose-300 bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-800">
                              ⚠ Nhập tay giờ tan ca
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">{l.email}</div>
                        {l.note && (
                          <div
                            className={`mt-1 text-[10px] leading-snug ${
                              isManualOut ? 'font-bold text-rose-700' : 'text-slate-500'
                            }`}
                          >
                            {l.note}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-700">
                        {formatDateTime(l.checkInAt)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {l.checkOutAt ? (
                          <span className={isManualOut ? 'font-bold text-rose-800' : 'text-slate-700'}>
                            {formatDateTime(l.checkOutAt)}
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            Đang làm
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-semibold text-slate-700 tabular-nums">
                        {l.durationMinutes > 0 ? `${(l.durationMinutes / 60).toFixed(1)}h` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap font-extrabold text-amber-700 tabular-nums">
                        {l.earnedAmount > 0 ? formatVnd(l.earnedAmount) : '—'}
                      </td>
                    </tr>
                  );
                })}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      Chưa có lượt chấm công nào trong tháng {month}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Cập nhật lương theo giờ (₫/giờ) */}
      {editingRate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleSaveRate(e)}
            className="w-full max-w-md rounded-3xl bg-white p-5 sm:p-6 shadow-2xl space-y-4 border border-slate-200"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase text-amber-700">
                  Mức lương theo giờ
                </div>
                <h3 className="text-lg font-extrabold text-slate-900">{editingRate.row.fullName}</h3>
                <div className="text-xs text-slate-500">{editingRate.row.email}</div>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setEditingRate(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Lương mỗi giờ (VNĐ / giờ)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                required
                value={editingRate.rate}
                onChange={(e) =>
                  setEditingRate({
                    ...editingRate,
                    rate: Math.max(0, Number(e.target.value || 0)),
                  })
                }
                placeholder="VD: 25000"
                className="w-full h-11 rounded-xl border border-slate-300 px-3 text-base font-extrabold text-slate-900 tabular-nums"
                autoFocus
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[20000, 25000, 30000, 35000, 40000, 50000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setEditingRate({ ...editingRate, rate: preset })}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer tabular-nums ${
                      editingRate.rate === preset
                        ? 'border-amber-500 bg-amber-100 text-amber-950'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {formatVnd(preset)}/h
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={editingRate.recalcMonth}
                onChange={(e) =>
                  setEditingRate({ ...editingRate, recalcMonth: e.target.checked })
                }
                className="mt-0.5"
              />
              <span>
                Tính lại tiền cho các ca đã hoàn thành trong tháng <b>{month}</b> (đang có{' '}
                <b>{(editingRate.row.totalMinutes / 60).toFixed(1)} giờ</b>).
              </span>
            </label>

            <div className="flex items-baseline justify-between rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3">
              <span className="text-xs font-bold text-amber-900">Tạm tính tháng {month}</span>
              <span className="text-lg font-black text-amber-800 tabular-nums">
                {formatVnd(
                  Math.round((editingRate.row.totalMinutes / 60) * Math.max(0, editingRate.rate || 0))
                )}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setEditingRate(null)}
                className="h-11 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingRate}
                className="h-11 rounded-xl bg-amber-400 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60 cursor-pointer shadow-xs"
              >
                {savingRate ? 'Đang lưu...' : 'Lưu lương giờ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Chốt trả lương */}
      {paying && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleConfirmPay(e, 'paid')}
            className="w-full max-w-md rounded-3xl bg-white p-5 sm:p-6 shadow-2xl space-y-4 border border-slate-200"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase text-amber-700">
                  Chốt lương tháng {month}
                </div>
                <h3 className="text-lg font-extrabold text-slate-900">{paying.row.fullName}</h3>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setPaying(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Tổng giờ làm ({paying.row.shifts} ca)</span>
                <b>{(paying.row.totalMinutes / 60).toFixed(1)} giờ</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Lương giờ làm</span>
                <b>{formatVnd(paying.row.totalEarned)}</b>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Thưởng thêm (₫)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={paying.bonus}
                  onChange={(e) => setPaying({ ...paying, bonus: Math.max(0, Number(e.target.value || 0)) })}
                  className="w-full h-10 rounded-xl border border-slate-300 px-3 text-sm font-bold text-emerald-700"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Khấu trừ (₫)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={paying.deduction}
                  onChange={(e) => setPaying({ ...paying, deduction: Math.max(0, Number(e.target.value || 0)) })}
                  className="w-full h-10 rounded-xl border border-slate-300 px-3 text-sm font-bold text-rose-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Ghi chú trả lương</label>
              <input
                value={paying.note}
                onChange={(e) => setPaying({ ...paying, note: e.target.value })}
                placeholder="VD: Đã CK qua MB Bank, thưởng chuyên cần..."
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="flex items-baseline justify-between rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3">
              <span className="text-xs font-bold text-amber-900">Thực nhận</span>
              <span className="text-xl font-black text-amber-800">
                {formatVnd(Math.max(0, paying.row.totalEarned + paying.bonus - paying.deduction))}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {paying.row.payStatus === 'paid' ? (
                <button
                  type="button"
                  onClick={(e) => void handleConfirmPay(e, 'unpaid')}
                  className="h-11 rounded-xl border border-rose-300 bg-white text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  Đặt lại chưa trả
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setPaying(null)}
                  className="h-11 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
              )}
              <button
                type="submit"
                className="h-11 rounded-xl bg-emerald-600 text-xs font-extrabold text-white hover:bg-emerald-700 cursor-pointer shadow-xs"
              >
                Xác nhận đã trả lương
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
