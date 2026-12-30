import React, { useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import {
  Bluetooth,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Printer,
  Receipt,
  Share2,
  Unlink,
  UtensilsCrossed,
  Wifi,
  X,
} from 'lucide-react';
import {
  clearSavedPrinter,
  getActiveBluetoothDevice,
  getSavedPaperSize,
  getSavedPrinterInfo,
  printReceipt,
  scanBluetoothPrinter,
  setSavedPaperSize,
  setSavedPrinterInfo,
  type PrintDocType,
  type PrintPaperSize,
  type PrintReceiptPayload,
  type SavedPrinterInfo,
} from '../utils/printReceipt';
import { printViaRawBt, printViaWebBluetooth } from '../utils/escpos';
import { getAppPrefs, saveAppPrefs } from '../utils/appPrefs';
import { formatDateTime, formatVnd } from '../utils/format';
import { useDialog } from './AppDialogProvider';

interface PrintBillModalProps {
  open: boolean;
  onClose: () => void;
  defaultDocType?: PrintDocType;
  defaultCopies?: 1 | 2;
  onPrinterChange?: (name: string) => void;
  data: Omit<PrintReceiptPayload, 'docType' | 'paperSize'> | null;
}

const PAPER_OPTIONS: { id: PrintPaperSize; label: string; desc: string }[] = [
  { id: '80mm', label: '80mm', desc: 'Nhiệt lớn' },
  { id: '58mm', label: '58mm', desc: 'Nhiệt nhỏ' },
  { id: '50x30', label: '50×30', desc: 'Tem dán ly' },
  { id: 'A5', label: 'A5', desc: 'Thường' },
  { id: 'A4', label: 'A4', desc: 'Lớn' },
];

export const PrintBillModal: React.FC<PrintBillModalProps> = ({
  open,
  onClose,
  defaultDocType = 'invoice',
  defaultCopies = 1,
  onPrinterChange,
  data,
}) => {
  const { toast } = useDialog();
  const [docType, setDocType] = useState<PrintDocType>(defaultDocType);
  const [paperSize, setPaperSize] = useState<PrintPaperSize>(getSavedPaperSize);
  const [printerInfo, setPrinterInfo] = useState<SavedPrinterInfo | null>(getSavedPrinterInfo);
  const [scanningBt, setScanningBt] = useState(false);
  const [exportingImg, setExportingImg] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const receiptCardRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (open) {
      setDocType(defaultDocType);
      setPrinterInfo(getSavedPrinterInfo());
    }
  }, [open, defaultDocType]);

  React.useEffect(() => {
    const syncPrinter = () => setPrinterInfo(getSavedPrinterInfo());
    window.addEventListener('orderqr-printer-changed', syncPrinter);
    return () => window.removeEventListener('orderqr-printer-changed', syncPrinter);
  }, []);

  const printerName = printerInfo?.name || '';

  if (!open || !data) return null;

  const isKitchen = docType === 'kitchen';
  const isCupLabel = docType === 'cup_label';
  const totalQty = data.items.reduce((s, it) => s + Number(it.quantity || 1), 0);
  const subtotal =
    data.subtotal !== undefined
      ? data.subtotal
      : data.items.reduce((s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1), 0);
  const discount = Number(data.discount || 0);
  const total = data.total !== undefined ? data.total : Math.max(0, subtotal - discount);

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
        `Thiết bị "${info.name}" không giống máy in nhiệt — hãy kiểm tra lại xem có chọn nhầm tai nghe/TV không!`,
        'warning'
      );
      return;
    }
    const prefs = getAppPrefs();
    if (!prefs.autoPrintKitchen) {
      saveAppPrefs({ ...prefs, autoPrintKitchen: true });
    }
    onPrinterChange?.(info.name);
    toast(
      info.gattConnected
        ? `Đã kết nối máy in "${info.name}" & tự bật in phiếu bếp!`
        : `Đã lưu máy in "${info.name}" — hãy bấm In thử để kiểm tra!`,
      info.gattConnected ? 'success' : 'info'
    );
  };

  const handleUseSystemPrinter = () => {
    const label = 'Máy in hệ thống (Wi-Fi / USB / AirPrint)';
    const info: SavedPrinterInfo = {
      name: label,
      type: 'system',
      connectedAt: new Date().toISOString(),
    };
    setSavedPrinterInfo(info);
    setPrinterInfo(info);
    const prefs = getAppPrefs();
    if (!prefs.autoPrintKitchen) {
      saveAppPrefs({ ...prefs, autoPrintKitchen: true });
    }
    onPrinterChange?.(label);
    toast('Đã ghi nhớ máy in hệ thống sau khi bạn xác nhận (có thể đổi tên trong Cài đặt).', 'success');
  };

  const handleDisconnectPrinter = () => {
    clearSavedPrinter();
    setPrinterInfo(null);
    onPrinterChange?.('');
    toast('Đã ngắt kết nối máy in trên thiết bị này.', 'info');
  };

  const handlePrint = async () => {
    setSavedPaperSize(paperSize);
    const payload: PrintReceiptPayload = {
      ...data,
      docType,
      paperSize,
      copies: defaultCopies,
      subtotal,
      discount,
      total,
    };

    // 1. Android RawBT: gửi ESC/POS trực tiếp (Bluetooth + Wi-Fi/LAN IP:9100 + USB OTG) không cần hộp thoại!
    if (printerInfo?.type === 'rawbt') {
      const ok = printViaRawBt(payload);
      toast(
        ok
          ? 'Đã gửi lệnh in thẳng sang RawBT!'
          : 'Không mở được RawBT. Hãy kiểm tra đã cài ứng dụng RawBT trên Android chưa.',
        ok ? 'success' : 'warning'
      );
      return;
    }

    // 2. Web Bluetooth đã ghép nối GATT trong phiên hiện tại: gửi byte ESC/POS trực tiếp tới máy in!
    if (printerInfo?.type === 'bluetooth') {
      const btDev = getActiveBluetoothDevice();
      if (btDev?.gatt) {
        const res = await printViaWebBluetooth(payload, btDev);
        if (res.ok) {
          toast(`Đã in trực tiếp tới máy in Bluetooth: ${printerInfo.name}!`, 'success');
          return;
        }
        toast(`Gửi Bluetooth lỗi (${res.error || 'mất kết nối'}) — đang mở hộp thoại In dự phòng.`, 'warning');
      }
    }

    // 3. Mặc định: hộp thoại In hệ thống (AirPrint / PC USB / Wi-Fi / Lưu PDF)
    const ok = printReceipt(payload);
    if (ok) {
      if (printerName) {
        toast(`Đang mở hộp thoại In cho: ${printerName}`, 'info');
      } else {
        toast('Thiết bị chưa cấu hình máy in — trong hộp thoại vừa mở hãy chọn máy in hoặc "Lưu thành PDF".', 'warning');
      }
    } else {
      toast('Trình duyệt đang chặn cửa sổ In. Vui lòng cho phép mở popup hoặc nhấn Ctrl+P / menu Chia sẻ → In.', 'warning');
    }
  };

  const buildPlainTextReceipt = (): string => {
    const lines: string[] = [
      `${data.storeName || 'OrderQR'}`,
      isCupLabel ? 'TEM DAN LY' : isKitchen ? 'PHIẾU BẾP' : 'HÓA ĐƠN ĐIỆN TỬ',
      `Mã đơn: ${data.titleCode}`,
      `Bàn: ${data.tableName || 'Mang đi'}`,
      `Thời gian: ${formatDateTime(data.createdAt || new Date().toISOString())}`,
    ];
    if (data.guestName) lines.push(`Khách: ${data.guestName}`);
    lines.push('------------------------');
    for (const it of data.items) {
      const qty = Number(it.quantity || 1);
      const lineTotal = Number(it.unitPrice || 0) * qty;
      lines.push(
        isKitchen ? `${qty}x ${it.name}` : `${qty}x ${it.name} — ${formatVnd(lineTotal)}`
      );
      if (it.selectedOptions?.length) lines.push(`  + ${it.selectedOptions.join(', ')}`);
      if (it.note) lines.push(`  ! ${it.note}`);
    }
    if (data.note) lines.push(`Ghi chú: ${data.note}`);
    lines.push('------------------------');
    lines.push(`Tổng số lượng: ${totalQty} món`);
    if (!isKitchen) {
      if (discount > 0) lines.push(`Giảm giá: -${formatVnd(discount)}`);
      lines.push(`TỔNG CỘNG: ${formatVnd(total)}`);
      lines.push('Cảm ơn quý khách & hẹn gặp lại!');
    }
    return lines.join('\n');
  };

  const renderReceiptPng = async (): Promise<string | null> => {
    if (!receiptCardRef.current) return null;
    try {
      return await toPng(receiptCardRef.current, {
        cacheBust: true,
        pixelRatio: 2.5,
        backgroundColor: '#ffffff',
      });
    } catch {
      return null;
    }
  };

  const handleSaveReceiptImage = async () => {
    setExportingImg(true);
    const dataUrl = await renderReceiptPng();
    setExportingImg(false);
    if (!dataUrl) {
      toast('Không tạo được ảnh hóa đơn. Bạn có thể bấm "Sao chép" nội dung hoặc "In giấy → Lưu PDF".', 'warning');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `hoa-don-${data.titleCode || 'orderqr'}.png`;
    a.click();
    toast('Đã lưu ảnh hóa đơn PNG về máy!', 'success');
  };

  const handleShareReceipt = async () => {
    setExportingImg(true);
    const text = buildPlainTextReceipt();
    const dataUrl = await renderReceiptPng();
    setExportingImg(false);

    if (dataUrl && typeof navigator !== 'undefined' && navigator.share) {
      try {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const file = new File([blob], `hoa-don-${data.titleCode || 'orderqr'}.png`, {
          type: 'image/png',
        });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `Hóa đơn ${data.titleCode}`,
            text: `Hóa đơn điện tử từ ${data.storeName || 'OrderQR'} (${formatVnd(total)})`,
            files: [file],
          });
          toast('Đã mở chia sẻ hóa đơn cho khách!', 'success');
          return;
        }
        await navigator.share({
          title: `Hóa đơn ${data.titleCode}`,
          text,
        });
        toast('Đã mở chia sẻ hóa đơn cho khách!', 'success');
        return;
      } catch (err) {
        if (err instanceof Error && /abort|cancel/i.test(err.message)) return;
      }
    }

    // Fallback: lưu ảnh + chép nội dung để dán ngay vào Zalo/Messenger
    if (dataUrl) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `hoa-don-${data.titleCode || 'orderqr'}.png`;
      a.click();
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard errors
    }
    toast('Đã lưu ảnh & sao chép nội dung hóa đơn — bạn dán gửi thẳng qua Zalo / Messenger cho khách!', 'info');
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainTextReceipt());
      setCopiedText(true);
      toast('Đã sao chép nội dung hóa đơn!', 'success');
      window.setTimeout(() => setCopiedText(false), 1800);
    } catch {
      toast('Không sao chép được tự động, hãy chọn "Lưu ảnh".', 'warning');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-md">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">Hóa đơn điện tử &amp; In phiếu</h3>
              <p className="text-[11px] text-slate-500">Đã lưu lịch sử • Lưu ảnh hoặc gửi khách khi cần (không bắt buộc máy in)</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 thin-scroll">
          {/* Doc type switch */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setDocType('invoice')}
              className={`inline-flex items-center justify-center gap-1 rounded-xl border py-2.5 text-[11px] font-bold cursor-pointer transition ${
                docType === 'invoice'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Receipt className="h-3.5 w-3.5" /> Hóa đơn
            </button>
            <button
              type="button"
              onClick={() => setDocType('kitchen')}
              className={`inline-flex items-center justify-center gap-1 rounded-xl border py-2.5 text-[11px] font-bold cursor-pointer transition ${
                docType === 'kitchen'
                  ? 'border-amber-500 bg-amber-500 text-slate-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <UtensilsCrossed className="h-3.5 w-3.5" /> Phiếu bếp
            </button>
            <button
              type="button"
              onClick={() => {
                setDocType('cup_label');
                setPaperSize('50x30');
                setSavedPaperSize('50x30');
              }}
              className={`inline-flex items-center justify-center gap-1 rounded-xl border py-2.5 text-[11px] font-bold cursor-pointer transition ${
                docType === 'cup_label'
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Printer className="h-3.5 w-3.5" /> Tem dán ly
            </button>
          </div>

          {/* Paper size selector */}
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">Khổ giấy máy in</div>
            <div className="grid grid-cols-5 gap-1.5">
              {PAPER_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPaperSize(p.id);
                    setSavedPaperSize(p.id);
                  }}
                  className={`rounded-xl border px-2 py-2 text-center cursor-pointer transition ${
                    paperSize === p.id
                      ? 'border-amber-500 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-extrabold">{p.label}</div>
                  <div className="text-[9px] opacity-80">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Printer status & setup on this device */}
          <div
            className={`rounded-2xl border p-3 text-[11px] space-y-2.5 ${
              printerName
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-amber-300 bg-amber-50/80'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div
                  className={`flex items-center gap-1.5 font-extrabold truncate ${
                    printerName ? 'text-emerald-900' : 'text-amber-950'
                  }`}
                >
                  {printerName ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <Printer className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  )}
                  <span className="truncate">
                    {printerName
                      ? `Đã kết nối: ${printerName}`
                      : 'Chưa cấu hình máy in trên thiết bị này'}
                  </span>
                </div>
                {printerInfo && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-emerald-900">
                    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 font-bold">
                      {printerInfo.type === 'bluetooth' ? 'Bluetooth' : 'Wi-Fi / USB / AirPrint'}
                    </span>
                    {printerInfo.connectedAt && (
                      <span className="text-emerald-700">
                        Lúc {formatDateTime(printerInfo.connectedAt)}
                      </span>
                    )}
                    {printerInfo.deviceId && (
                      <span className="text-emerald-700 font-mono truncate max-w-[160px]">
                        ID: {printerInfo.deviceId}
                      </span>
                    )}
                  </div>
                )}
                <div
                  className={`text-[10px] mt-0.5 leading-relaxed ${
                    printerName ? 'text-emerald-800' : 'text-amber-900'
                  }`}
                >
                  {printerName
                    ? 'Thiết bị này đang được đặt làm máy in. Bấm nút In bên dưới để xuất phiếu.'
                    : 'Kết nối máy in Bluetooth hoặc đánh dấu dùng Wi-Fi / USB / AirPrint. Nếu chưa có máy in, bấm In → chọn Lưu PDF để xem thử.'}
                </div>
              </div>
              {printerName && (
                <button
                  type="button"
                  onClick={handleDisconnectPrinter}
                  title="Ngắt kết nối máy in"
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Unlink className="h-3 w-3" /> Hủy
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={scanningBt}
                onClick={() => void handleFindBluetoothPrinter(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-400 bg-sky-50 px-2.5 py-1.5 text-[11px] font-extrabold text-sky-900 hover:bg-sky-100 disabled:opacity-60 cursor-pointer"
              >
                <Bluetooth className="h-3.5 w-3.5" />
                {scanningBt ? 'Đang tìm...' : 'Tìm máy in Bluetooth'}
              </button>
              <button
                type="button"
                disabled={scanningBt}
                onClick={() => void handleFindBluetoothPrinter(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                Hiện tất cả BT
              </button>
              {!printerName && (
                <button
                  type="button"
                  onClick={handleUseSystemPrinter}
                  title="Chỉ bấm sau khi bạn đã bấm In và thấy máy in thật hiện ra trong hộp thoại hệ thống"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  Xác nhận đã thấy máy in khi in thử
                </button>
              )}
            </div>
          </div>

          {/* Live Preview (white canvas for crisp PNG e-receipt export even in dark mode) */}
          <div
            ref={receiptCardRef}
            style={{ backgroundColor: '#ffffff', color: '#0f172a' }}
            className="rounded-2xl border border-dashed border-slate-300 p-4 text-xs space-y-2 font-sans shadow-xs"
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-2">
              <div className="font-extrabold text-sm">{data.storeName || 'OrderQR'}</div>
              <div className="font-bold text-[11px] uppercase tracking-wide text-slate-600 mt-0.5">
                {isCupLabel ? 'TEM DÁN LY (MỖI LY 1 TEM)' : isKitchen ? 'PHIẾU BẾP' : 'HÓA ĐƠN THANH TOÁN'}
              </div>
              {isKitchen ? (
                <div className="mt-1.5 inline-block border-2 border-slate-900 px-3 py-0.5 text-base font-black">
                  {data.tableName || 'Mang đi'}
                </div>
              ) : (
                <div className="text-[11px] text-slate-600 mt-0.5">
                  Bàn: <b>{data.tableName || 'Mang đi'}</b>
                </div>
              )}
              <div className="text-[10px] text-slate-500 mt-0.5">
                {data.titleCode} • {formatDateTime(data.createdAt || new Date().toISOString())}
              </div>
            </div>

            <div className="space-y-1.5">
              {data.items.map((it, idx) => (
                <div key={idx} className="border-b border-dotted border-slate-200 pb-1 last:border-b-0">
                  <div className="flex justify-between gap-2">
                    <span className={isKitchen ? 'font-extrabold text-sm' : 'font-semibold'}>
                      {it.quantity}x {it.name}
                    </span>
                    {!isKitchen && (
                      <span className="font-bold whitespace-nowrap">
                        {formatVnd(Number(it.unitPrice || 0) * Number(it.quantity || 1))}
                      </span>
                    )}
                  </div>
                  {it.selectedOptions && it.selectedOptions.length > 0 && (
                    <div className="text-[10px] text-slate-600 pl-3">+ {it.selectedOptions.join(', ')}</div>
                  )}
                  {it.note && (
                    <div className="text-[10px] font-bold text-amber-800 pl-3">⚠ {it.note}</div>
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-dashed border-slate-300 pt-2 space-y-1">
              <div className="flex justify-between text-[11px]">
                <span>Tổng số lượng</span>
                <b>{totalQty} món</b>
              </div>
              {!isKitchen && (
                <>
                  {discount > 0 && (
                    <div className="flex justify-between text-[11px] text-rose-700">
                      <span>Giảm giá</span>
                      <span>-{formatVnd(discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-black pt-1 border-t border-slate-900">
                    <span>TỔNG CỘNG</span>
                    <span>{formatVnd(total)}</span>
                  </div>
                  {data.vietQrUrl && (
                    <div className="pt-2 text-center">
                      <img src={data.vietQrUrl} alt="VietQR" className="mx-auto h-24 w-24 object-contain" />
                      <div className="text-[10px] text-slate-500">Quét VietQR để thanh toán</div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Sticky footer: Digital e-Receipt first, paper print ready whenever needed */}
        <div className="shrink-0 space-y-2 px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] border-t border-slate-100 bg-slate-50/70">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={exportingImg}
              onClick={() => void handleSaveReceiptImage()}
              className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60 transition cursor-pointer"
            >
              <Download className="h-4 w-4" /> {exportingImg ? 'Đang tạo...' : 'Lưu ảnh hóa đơn'}
            </button>
            <button
              type="button"
              disabled={exportingImg}
              onClick={() => void handleShareReceipt()}
              className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer"
            >
              <Share2 className="h-4 w-4" /> Gửi cho khách
            </button>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="h-9 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {copiedText ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedText ? 'Đã chép' : 'Sao chép'}
            </button>
            <button
              type="button"
              onClick={() => void handlePrint()}
              className="h-9 flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-[11px] font-bold text-white hover:bg-amber-600 transition cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" /> In giấy ({paperSize})
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
