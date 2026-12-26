import React, { useState } from 'react';
import { Printer, Receipt, UtensilsCrossed, X } from 'lucide-react';
import {
  getSavedPaperSize,
  printReceipt,
  setSavedPaperSize,
  type PrintDocType,
  type PrintPaperSize,
  type PrintReceiptPayload,
} from '../utils/printReceipt';
import { formatDateTime, formatVnd } from '../utils/format';

interface PrintBillModalProps {
  open: boolean;
  onClose: () => void;
  defaultDocType?: PrintDocType;
  data: Omit<PrintReceiptPayload, 'docType' | 'paperSize'> | null;
}

const PAPER_OPTIONS: { id: PrintPaperSize; label: string; desc: string }[] = [
  { id: '80mm', label: '80mm', desc: 'Nhiệt lớn' },
  { id: '58mm', label: '58mm', desc: 'Nhiệt nhỏ' },
  { id: 'A5', label: 'A5', desc: 'Giấy thường' },
  { id: 'A4', label: 'A4', desc: 'Giấy lớn' },
];

export const PrintBillModal: React.FC<PrintBillModalProps> = ({
  open,
  onClose,
  defaultDocType = 'invoice',
  data,
}) => {
  const [docType, setDocType] = useState<PrintDocType>(defaultDocType);
  const [paperSize, setPaperSize] = useState<PrintPaperSize>(getSavedPaperSize);

  React.useEffect(() => {
    if (open) setDocType(defaultDocType);
  }, [open, defaultDocType]);

  if (!open || !data) return null;

  const isKitchen = docType === 'kitchen';
  const totalQty = data.items.reduce((s, it) => s + Number(it.quantity || 1), 0);
  const subtotal =
    data.subtotal !== undefined
      ? data.subtotal
      : data.items.reduce((s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1), 0);
  const discount = Number(data.discount || 0);
  const total = data.total !== undefined ? data.total : Math.max(0, subtotal - discount);

  const handlePrint = () => {
    setSavedPaperSize(paperSize);
    printReceipt({
      ...data,
      docType,
      paperSize,
      subtotal,
      discount,
      total,
    });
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
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">In phiếu / Hóa đơn</h3>
              <p className="text-[11px] text-slate-500">Chọn khổ giấy → bấm In → chọn bất kỳ máy in nào</p>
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
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDocType('invoice')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold cursor-pointer transition ${
                docType === 'invoice'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Receipt className="h-4 w-4" /> Hóa đơn khách
            </button>
            <button
              type="button"
              onClick={() => setDocType('kitchen')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold cursor-pointer transition ${
                docType === 'kitchen'
                  ? 'border-amber-500 bg-amber-500 text-slate-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <UtensilsCrossed className="h-4 w-4" /> Phiếu bếp
            </button>
          </div>

          {/* Paper size selector */}
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">Khổ giấy máy in</div>
            <div className="grid grid-cols-4 gap-1.5">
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

          {/* Live Preview */}
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-xs text-slate-900 space-y-2 font-sans">
            <div className="text-center border-b border-dashed border-slate-300 pb-2">
              <div className="font-extrabold text-sm">{data.storeName || 'OrderQR'}</div>
              <div className="font-bold text-[11px] uppercase tracking-wide text-slate-600 mt-0.5">
                {isKitchen ? 'PHIẾU BẾP' : 'HÓA ĐƠN THANH TOÁN'}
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

        {/* Sticky footer */}
        <div className="shrink-0 flex gap-2 px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] border-t border-slate-100 bg-slate-50/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-amber-600 transition cursor-pointer"
          >
            <Printer className="h-4 w-4" /> In {isKitchen ? 'phiếu bếp' : 'hóa đơn'} ({paperSize})
          </button>
        </div>
      </div>
    </div>
  );
};
