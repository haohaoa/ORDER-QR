import React, { useState } from 'react';
import {
  Bluetooth,
  Check,
  CheckCircle2,
  Eye,
  Moon,
  Pencil,
  Printer,
  RotateCcw,
  Sun,
  Tag,
  Type,
  Unlink,
  UtensilsCrossed,
  Wifi,
  X,
} from 'lucide-react';
import {
  DEFAULT_APP_PREFS,
  FONT_FAMILY_OPTIONS,
  FONT_SCALE_OPTIONS,
  getAppPrefs,
  saveAppPrefs,
  type AppPrefs,
} from '../../utils/appPrefs';
import { formatDateTime } from '../../utils/format';
import {
  clearSavedPrinter,
  getSavedPrinterInfo,
  scanBluetoothPrinter,
  setSavedPaperSize,
  setSavedPrinterInfo,
  type PrintPaperSize,
  type SavedPrinterInfo,
} from '../../utils/printReceipt';
import { useTheme } from '../../utils/theme';
import { useDialog } from '../AppDialogProvider';
import { PrintBillModal } from '../PrintBillModal';

interface SettingsTabProps {
  storeName: string;
  userName: string;
}

const KITCHEN_PAPER_OPTIONS: { id: PrintPaperSize; label: string; desc: string }[] = [
  { id: '80mm', label: '80mm', desc: 'Nhiệt lớn' },
  { id: '58mm', label: '58mm', desc: 'Nhiệt nhỏ' },
  { id: '50x30', label: '50×30mm', desc: 'Tem dán ly' },
  { id: 'A5', label: 'A5', desc: 'Giấy thường' },
];

export const SettingsTab: React.FC<SettingsTabProps> = ({ storeName, userName }) => {
  const { theme, toggleTheme } = useTheme();
  const { toast } = useDialog();
  const [prefs, setPrefs] = useState<AppPrefs>(getAppPrefs);
  const [printerInfo, setPrinterInfo] = useState<SavedPrinterInfo | null>(getSavedPrinterInfo);
  const [scanningBt, setScanningBt] = useState(false);
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [editingPrinterName, setEditingPrinterName] = useState(false);
  const [draftPrinterName, setDraftPrinterName] = useState('');

  React.useEffect(() => {
    const syncPrinter = () => setPrinterInfo(getSavedPrinterInfo());
    window.addEventListener('orderqr-printer-changed', syncPrinter);
    return () => window.removeEventListener('orderqr-printer-changed', syncPrinter);
  }, []);

  const printerName = printerInfo?.name || '';

  const update = (patch: Partial<AppPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveAppPrefs(next);
    if (patch.kitchenPaperSize) {
      setSavedPaperSize(patch.kitchenPaperSize);
    }
  };

  const handleReset = () => {
    setPrefs({ ...DEFAULT_APP_PREFS });
    saveAppPrefs({ ...DEFAULT_APP_PREFS });
    toast('Đã đặt lại cài đặt mặc định trên thiết bị này!', 'success');
  };

  const handleFindBluetoothPrinter = async (showAll = false) => {
    setScanningBt(true);
    const result = await scanBluetoothPrinter(showAll);
    setScanningBt(false);

    if (!result.ok || !result.info) {
      if (!result.cancelled && result.error) {
        toast(result.error, result.unsupported ? 'info' : 'warning');
      }
      return;
    }

    const info = result.info;
    setSavedPrinterInfo(info);
    setPrinterInfo(info);

    if (info.isPrinterVerified === false) {
      toast(
        `Đã chọn "${info.name}" nhưng thiết bị này KHÔNG giống máy in nhiệt. Vui lòng kiểm tra lại để tránh chọn nhầm tai nghe/loa/TV!`,
        'warning'
      );
      return;
    }

    if (!prefs.autoPrintKitchen) {
      update({ autoPrintKitchen: true });
    }
    toast(
      info.gattConnected
        ? `Đã kết nối máy in "${info.name}" & tự bật in phiếu bếp! (Hóa đơn chỉ in khi bấm In)`
        : `Đã nhận diện máy in "${info.name}" (chưa kết nối GATT trực tiếp). Hãy bấm Xem & In thử để kiểm tra!`,
      info.gattConnected ? 'success' : 'info'
    );
  };

  const handleUseRawBt = () => {
    const label = 'RawBT (Android: Bluetooth / Wi-Fi / USB)';
    const info: SavedPrinterInfo = {
      name: label,
      type: 'rawbt',
      connectedAt: new Date().toISOString(),
      isPrinterVerified: true,
    };
    setSavedPrinterInfo(info);
    setPrinterInfo(info);
    if (!prefs.autoPrintKitchen) {
      update({ autoPrintKitchen: true });
    }
    toast(
      'Đã bật chế độ in thẳng qua RawBT! Hãy đảm bảo đã cài app RawBT trên Android và chọn máy in BT / Wi-Fi (IP:9100) / USB bên trong RawBT.',
      'success'
    );
  };

  const handleUseSystemPrinter = () => {
    // Không giả báo "Đã kết nối" vì trình duyệt web không thể tự dò/kiểm tra máy in Wi-Fi/USB/AirPrint.
    // Thay vào đó mở ngay màn hình Xem & In thử để người dùng kiểm tra hộp thoại In thật của thiết bị.
    setSavedPaperSize(prefs.kitchenPaperSize);
    setTestModalOpen(true);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast(
        'Thiết bị đang ngoại tuyến (không có Wi-Fi/mạng). Nếu dùng cáp USB bạn vẫn có thể bấm In để kiểm tra hộp thoại In hệ thống.',
        'warning'
      );
    } else {
      toast(
        'Trình duyệt không tự dò được máy in Wi-Fi / USB / AirPrint. Hãy bấm "In" để kiểm tra xem thiết bị có thấy máy in thật không, sau đó mới xác nhận lưu.',
        'info'
      );
    }
  };

  const handleSavePrinterName = () => {
    const clean = draftPrinterName.trim();
    if (!clean) {
      toast('Vui lòng nhập tên máy in.', 'warning');
      return;
    }
    const next: SavedPrinterInfo = {
      name: clean,
      type: printerInfo?.type || 'system',
      connectedAt: printerInfo?.connectedAt || new Date().toISOString(),
      deviceId: printerInfo?.deviceId,
    };
    setSavedPrinterInfo(next);
    setPrinterInfo(next);
    setEditingPrinterName(false);
    toast(`Đã lưu tên máy in: ${clean}`, 'success');
  };

  const handleDisconnectPrinter = () => {
    clearSavedPrinter();
    setPrinterInfo(null);
    setEditingPrinterName(false);
    if (prefs.autoPrintKitchen) {
      update({ autoPrintKitchen: false });
    }
    toast('Đã ngắt kết nối máy in trên thiết bị này.', 'info');
  };

  const handleOpenTestPreview = () => {
    setSavedPaperSize(prefs.kitchenPaperSize);
    setTestModalOpen(true);
  };

  const testPrintData = {
    storeName: storeName || 'OrderQR',
    titleCode: 'TEST-001',
    tableName: 'Bàn 01',
    guestName: 'Khách in thử',
    createdAt: new Date().toISOString(),
    note: 'Phiếu in thử từ trang Cài đặt',
    printedBy: userName,
    items: [
      {
        menuItemId: 't1',
        name: 'Trà sữa trân châu đường đen',
        unitPrice: 35000,
        quantity: prefs.kitchenPrintMode === 'cup_label' ? 2 : 1,
        selectedOptions: ['Size L', '50% đường', 'Ít đá'],
        note: 'Ít ngọt',
      },
      {
        menuItemId: 't2',
        name: 'Cà phê sữa đá',
        unitPrice: 25000,
        quantity: 1,
      },
    ],
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">Cài đặt &amp; Máy in trên thiết bị này</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Áp dụng riêng cho điện thoại / máy tính đang dùng — bất kỳ tài khoản nào (Bếp, Nhân viên, Chủ quán) cũng kết nối máy in được.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Đặt lại mặc định
        </button>
      </div>

      {/* 1. Font chữ & Kích thước chữ */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Type className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Giao diện &amp; Chữ hiển thị</h3>
              <p className="text-[11px] text-slate-500">Áp dụng tức thì trên thiết bị này</p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-amber-500" /> : <Moon className="h-3.5 w-3.5" />}
            {theme === 'dark' ? 'Giao diện Sáng' : 'Giao diện Tối'}
          </button>
        </div>

        {/* Font family */}
        <div>
          <div className="text-[11px] font-bold uppercase text-slate-500 mb-2">Font chữ</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {FONT_FAMILY_OPTIONS.map((f) => {
              const active = prefs.fontFamily === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => update({ fontFamily: f.id })}
                  style={{ fontFamily: f.css }}
                  className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                    active
                      ? 'border-amber-500 bg-amber-50 text-amber-950 shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-extrabold">{f.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{f.sample}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font scale */}
        <div>
          <div className="text-[11px] font-bold uppercase text-slate-500 mb-2">Kích thước chữ</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {FONT_SCALE_OPTIONS.map((s) => {
              const active = prefs.fontScale === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => update({ fontScale: s.id })}
                  className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-extrabold">{s.label}</span>
                    <span className={`text-[10px] ${active ? 'text-amber-300' : 'text-slate-400'}`}>{s.px}</span>
                  </div>
                  <div className={`text-[10px] mt-0.5 ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {s.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Máy in Bếp / Pha chế */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Máy in Bếp / Pha chế</h3>
              <p className="text-[11px] text-slate-500">
                Mặc định tự bật in phiếu bếp / tem ly khi có món mới duyệt. <b>Hóa đơn</b> chỉ in khi nhân viên bấm In.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={prefs.autoPrintKitchen}
            onClick={() => {
              const nextVal = !prefs.autoPrintKitchen;
              update({ autoPrintKitchen: nextVal });
              toast(
                nextVal
                  ? 'Đã BẬT tự động in khi đơn được duyệt chuyển xuống bếp!'
                  : 'Đã TẮT tự động in phiếu bếp.',
                nextVal ? 'success' : 'info'
              );
            }}
            className={`relative h-7 w-12 shrink-0 rounded-full transition cursor-pointer ${
              prefs.autoPrintKitchen ? 'bg-emerald-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                prefs.autoPrintKitchen ? 'left-6' : 'left-1'
              }`}
            />
          </button>
        </div>

        {/* Device-scoped printer connection status */}
        <div
          className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 ${
            printerInfo
              ? 'border-emerald-200 bg-emerald-50/75'
              : 'border-amber-300 bg-amber-50/80'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div
                className={`flex items-center gap-1.5 text-xs font-extrabold ${
                  printerInfo ? 'text-emerald-900' : 'text-amber-950'
                }`}
              >
                {printerInfo ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <Printer className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <span>
                  {printerInfo
                    ? 'Thiết bị này đã kết nối máy in'
                    : 'Chưa kết nối máy in trên thiết bị này'}
                </span>
              </div>

              {printerInfo ? (
                <div className="rounded-xl border border-emerald-200 bg-white px-3 py-2.5 space-y-1.5">
                  {editingPrinterName ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={draftPrinterName}
                        onChange={(e) => setDraftPrinterName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSavePrinterName();
                          if (e.key === 'Escape') setEditingPrinterName(false);
                        }}
                        placeholder="VD: Xprinter XP-80C Bếp, Epson Quầy pha chế..."
                        className="h-9 flex-1 min-w-[180px] rounded-lg border border-emerald-300 px-2.5 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-400"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={handleSavePrinterName}
                        className="h-9 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" /> Lưu
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingPrinterName(false)}
                        className="h-9 inline-flex items-center rounded-lg border border-slate-200 px-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase text-slate-400">Tên thiết bị đã kết nối</div>
                        <div className="text-sm font-black text-slate-900 break-words">{printerName}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftPrinterName(printerName);
                          setEditingPrinterName(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" /> Đổi tên
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 font-extrabold text-emerald-900">
                      {printerInfo.type === 'bluetooth'
                        ? 'Kết nối: Bluetooth'
                        : printerInfo.type === 'rawbt'
                        ? 'Kết nối: RawBT (BT / Wi-Fi / USB)'
                        : 'Kết nối: Wi-Fi / USB / AirPrint'}
                    </span>
                    {printerInfo.type === 'bluetooth' && (
                      <span
                        className={`rounded-md px-2 py-0.5 font-extrabold ${
                          printerInfo.isPrinterVerified === false
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {printerInfo.isPrinterVerified === false
                          ? '⚠ Không giống máy in'
                          : '✓ Đúng loại máy in nhiệt'}
                      </span>
                    )}
                    {printerInfo.type === 'bluetooth' && (
                      <span
                        className={`rounded-md px-2 py-0.5 font-bold ${
                          printerInfo.gattConnected
                            ? 'bg-emerald-200/80 text-emerald-950'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {printerInfo.gattConnected ? 'Tín hiệu GATT: Đã kết nối' : 'Chưa kết nối GATT'}
                      </span>
                    )}
                    {printerInfo.connectedAt && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                        Lúc: {formatDateTime(printerInfo.connectedAt)}
                      </span>
                    )}
                    {printerInfo.deviceId && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-slate-600 break-all">
                        ID: {printerInfo.deviceId}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-amber-900 leading-relaxed">
                  Mỗi điện thoại/máy tính cài độc lập. Kết nối máy in trên máy đặt tại Bếp / Quầy để in phiếu bếp, tem dán ly hoặc hóa đơn.
                </p>
              )}
            </div>
            {printerInfo && (
              <button
                type="button"
                onClick={handleDisconnectPrinter}
                className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                <Unlink className="h-3.5 w-3.5" /> Ngắt kết nối
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={scanningBt}
              onClick={() => void handleFindBluetoothPrinter(false)}
              className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-sky-400 bg-sky-50 px-3 text-xs font-extrabold text-sky-900 hover:bg-sky-100 disabled:opacity-60 cursor-pointer"
            >
              <Bluetooth className="h-3.5 w-3.5" />
              {scanningBt ? 'Đang quét...' : 'Tìm máy in Bluetooth (Lọc máy in)'}
            </button>
            <button
              type="button"
              disabled={scanningBt}
              onClick={() => void handleFindBluetoothPrinter(true)}
              className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              Hiện tất cả thiết bị BT
            </button>
            <button
              type="button"
              onClick={handleUseRawBt}
              className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-emerald-400 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Dùng RawBT (Android: BT + Wi-Fi + USB)
            </button>
            <button
              type="button"
              onClick={handleUseSystemPrinter}
              className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Wifi className="h-3.5 w-3.5" />
              Kiểm tra máy in Wi-Fi / USB / AirPrint
            </button>
          </div>
          <p className="text-[10px] leading-relaxed text-slate-500">
            <b>Mẹo kết nối Wi-Fi / LAN &amp; Bluetooth trên Android (kể cả app ghim màn hình chính):</b> cài app miễn phí{' '}
            <a
              href="https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-sky-700 underline"
            >
              RawBT Print Service
            </a>{' '}
            trên CH Play → chọn máy in thật bên trong RawBT → quay lại bấm nút xanh lá <b>Dùng RawBT</b> ở trên.
          </p>
        </div>

        {/* Warning note required by user */}
        <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
          <Printer className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <div className="leading-relaxed">
            <b>Lưu ý quan trọng:</b> Để đơn vừa duyệt tự động in ra ngay lập tức,{' '}
            <b>cần có 1 điện thoại hoặc máy tính đặt tại quầy/bếp luôn mở sẵn OrderQR và kết nối sẵn với máy in</b>{' '}
            (USB / Wi-Fi / AirPrint / Bluetooth). Nhân viên chỉ cần lấy tem dán lên ly hoặc đưa phiếu thẳng cho bếp làm!
          </div>
        </div>

        {/* Print mode selector */}
        <div>
          <div className="text-[11px] font-bold uppercase text-slate-500 mb-2">Loại phiếu in tự động</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => update({ kitchenPrintMode: 'kitchen', kitchenPaperSize: prefs.kitchenPaperSize === '50x30' ? '80mm' : prefs.kitchenPaperSize })}
              className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                prefs.kitchenPrintMode === 'kitchen'
                  ? 'border-amber-500 bg-amber-50'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <UtensilsCrossed className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-extrabold text-slate-900">Phiếu bếp (gộp cả đơn)</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  In 1 tờ gồm đủ tên bàn, danh sách món, size &amp; ghi chú để đưa bếp làm.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => update({ kitchenPrintMode: 'cup_label', kitchenPaperSize: '50x30' })}
              className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                prefs.kitchenPrintMode === 'cup_label'
                  ? 'border-emerald-500 bg-emerald-50'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <Tag className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-extrabold text-slate-900">Tem dán ly (mỗi ly 1 tem)</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  In riêng từng tem `50×30mm` (STT `1/2`, `2/2`, đường/đá/topping) để dán thẳng lên ly.
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Paper size & copies */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500 mb-2">Khổ giấy máy in bếp</div>
            <div className="grid grid-cols-4 gap-1.5">
              {KITCHEN_PAPER_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => update({ kitchenPaperSize: p.id })}
                  className={`rounded-xl border px-2 py-2 text-center cursor-pointer transition ${
                    prefs.kitchenPaperSize === p.id
                      ? 'border-amber-500 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] font-extrabold">{p.label}</div>
                  <div className="text-[9px] opacity-80">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500 mb-2">Số liên in</div>
            <div className="grid grid-cols-2 gap-2">
              {[1, 2].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => update({ kitchenCopies: c as 1 | 2 })}
                  className={`h-12 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
                    prefs.kitchenCopies === c
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {c === 1 ? '1 liên (chuẩn)' : '2 liên (bếp + quầy)'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenTestPreview}
          className="h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-xs font-extrabold text-white hover:bg-amber-600 transition cursor-pointer"
        >
          <Eye className="h-4 w-4" />
          Xem &amp; In thử {prefs.kitchenPrintMode === 'cup_label' ? 'Tem dán ly' : 'Phiếu bếp'} ({prefs.kitchenPaperSize})
        </button>
      </section>

      <PrintBillModal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        defaultDocType={prefs.kitchenPrintMode}
        defaultCopies={prefs.kitchenCopies}
        onPrinterChange={() => setPrinterInfo(getSavedPrinterInfo())}
        data={testPrintData}
      />
    </div>
  );
};
