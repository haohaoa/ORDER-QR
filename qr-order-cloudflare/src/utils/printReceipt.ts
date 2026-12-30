import type { OrderItem } from '../types';
import { formatDateTime, formatVnd } from './format';

export type PrintPaperSize = '80mm' | '58mm' | '50x30' | 'A5' | 'A4';
export type PrintDocType = 'invoice' | 'kitchen' | 'cup_label';

export interface PrintReceiptPayload {
  docType: PrintDocType;
  paperSize: PrintPaperSize;
  copies?: 1 | 2;
  storeName: string;
  titleCode: string;
  tableName: string;
  guestName?: string;
  createdAt?: string;
  note?: string;
  items: OrderItem[];
  subtotal?: number;
  discount?: number;
  total?: number;
  paymentMethod?: string;
  paymentStatus?: string;
  vietQrUrl?: string;
  printedBy?: string;
}

const PAPER_STORAGE_KEY = 'orderqr_print_paper_size';

export function getSavedPaperSize(): PrintPaperSize {
  try {
    const v = localStorage.getItem(PAPER_STORAGE_KEY);
    if (v === '80mm' || v === '58mm' || v === '50x30' || v === 'A5' || v === 'A4') return v;
  } catch {
    // ignore
  }
  return '80mm';
}

export function setSavedPaperSize(size: PrintPaperSize): void {
  try {
    localStorage.setItem(PAPER_STORAGE_KEY, size);
  } catch {
    // ignore
  }
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPageCss(size: PrintPaperSize): { pageRule: string; bodyWidth: string; fontSize: string; padding: string } {
  switch (size) {
    case '50x30':
      return { pageRule: 'size: 50mm 30mm; margin: 1.5mm;', bodyWidth: '47mm', fontSize: '9.5px', padding: '1px' };
    case '58mm':
      return { pageRule: 'size: 58mm auto; margin: 2mm;', bodyWidth: '54mm', fontSize: '11px', padding: '2px' };
    case '80mm':
      return { pageRule: 'size: 80mm auto; margin: 3mm;', bodyWidth: '72mm', fontSize: '12px', padding: '4px' };
    case 'A5':
      return { pageRule: 'size: A5 portrait; margin: 10mm;', bodyWidth: '100%', fontSize: '13px', padding: '8px' };
    case 'A4':
      return { pageRule: 'size: A4 portrait; margin: 14mm;', bodyWidth: '100%', fontSize: '14px', padding: '12px' };
  }
}

export function buildReceiptHtml(data: PrintReceiptPayload): string {
  const cfg = buildPageCss(data.paperSize);
  const isKitchen = data.docType === 'kitchen';
  const isCupLabel = data.docType === 'cup_label';
  const totalQty = data.items.reduce((s, it) => s + Number(it.quantity || 1), 0);

  if (isCupLabel) {
    const labels: string[] = [];
    let cupIndex = 0;
    const nowText = data.createdAt ? formatDateTime(data.createdAt) : formatDateTime(new Date().toISOString());
    for (const it of data.items) {
      const qty = Math.max(1, Number(it.quantity || 1));
      const opts = (it.selectedOptions || []).filter(Boolean).join(', ');
      for (let i = 0; i < qty; i += 1) {
        cupIndex += 1;
        labels.push(`
          <div class="label-card">
            <div class="label-top">
              <b>${esc(data.tableName || 'MANG ĐI')}</b>
              <span>${cupIndex}/${totalQty}</span>
            </div>
            <div class="label-name">${esc(it.name)}</div>
            ${opts ? `<div class="label-opt">+ ${esc(opts)}</div>` : ''}
            ${it.note ? `<div class="label-note">⚠ ${esc(it.note)}</div>` : ''}
            ${data.note ? `<div class="label-opt">Đơn: ${esc(data.note)}</div>` : ''}
            <div class="label-foot">${esc(data.storeName || 'OrderQR')} • ${esc(nowText)}</div>
          </div>
        `);
      }
    }
    return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Tem dán ly ${esc(data.titleCode)}</title>
  <style>
    @page { ${cfg.pageRule} }
    * { box-sizing: border-box; }
    body { margin: 0 auto; padding: 0; width: ${cfg.bodyWidth}; font-family: "Be Vietnam Pro", Arial, sans-serif; font-size: ${cfg.fontSize}; color: #000; background: #fff; }
    .label-card { padding: 2mm; page-break-after: always; break-after: page; display: flex; flex-direction: column; justify-content: space-between; min-height: 26mm; border-bottom: 1px dashed #999; }
    .label-card:last-child { page-break-after: auto; break-after: auto; border-bottom: none; }
    .label-top { display: flex; justify-content: space-between; font-size: 1.05em; border-bottom: 1px solid #000; padding-bottom: 1px; margin-bottom: 2px; }
    .label-name { font-size: 1.3em; font-weight: 900; line-height: 1.15; margin: 1px 0; }
    .label-opt { font-size: 0.9em; color: #222; }
    .label-note { font-size: 0.95em; font-weight: 800; }
    .label-foot { font-size: 0.78em; color: #444; margin-top: 2px; }
  </style>
</head>
<body>${labels.join('')}</body>
</html>`;
  }
  const subtotal =
    data.subtotal !== undefined
      ? data.subtotal
      : data.items.reduce((s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1), 0);
  const discount = Number(data.discount || 0);
  const total = data.total !== undefined ? data.total : Math.max(0, subtotal - discount);

  const itemsHtml = data.items
    .map((it) => {
      const qty = Number(it.quantity || 1);
      const lineTotal = Number(it.unitPrice || 0) * qty;
      const opts = (it.selectedOptions || []).filter(Boolean).join(', ');
      if (isKitchen) {
        return `
          <div class="item k-item">
            <div class="row">
              <span class="k-name"><b>${qty}x</b> ${esc(it.name)}</span>
            </div>
            ${opts ? `<div class="opt">+ ${esc(opts)}</div>` : ''}
            ${it.note ? `<div class="note">⚠ ${esc(it.note)}</div>` : ''}
          </div>
        `;
      }
      return `
        <div class="item">
          <div class="row">
            <span class="i-name">${qty}x ${esc(it.name)}</span>
            <span class="i-price">${esc(formatVnd(lineTotal))}</span>
          </div>
          ${opts ? `<div class="opt">${esc(opts)}</div>` : ''}
          ${it.note ? `<div class="opt">Ghi chú: ${esc(it.note)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  const payLabel =
    data.paymentMethod === 'transfer' || data.paymentMethod === 'bank'
      ? 'Chuyển khoản'
      : data.paymentMethod === 'cash'
      ? 'Tiền mặt'
      : data.paymentMethod || '';

  const copies = data.copies === 2 ? 2 : 1;
  const singleBody = `<div class="center">
    <div class="store">${esc(data.storeName || 'OrderQR')}</div>
    <div class="doc-title">${isKitchen ? 'PHIẾU BẾP' : 'HÓA ĐƠN THANH TOÁN'}</div>
    ${isKitchen ? `<div class="table-big">${esc(data.tableName || 'MANG ĐI')}</div>` : `<div class="muted">Bàn: <b>${esc(data.tableName || 'Mang đi')}</b></div>`}
    <div class="muted">Mã: <b>${esc(data.titleCode)}</b></div>
    <div class="muted">${esc(data.createdAt ? formatDateTime(data.createdAt) : formatDateTime(new Date().toISOString()))}</div>
    ${data.guestName ? `<div class="muted">Khách: ${esc(data.guestName)}</div>` : ''}
  </div>

  <div class="dash"></div>
  <div>${itemsHtml}</div>

  ${
    data.note
      ? `<div class="dash"></div><div class="note" style="padding-left:0;">Ghi chú đơn: ${esc(data.note)}</div>`
      : ''
  }

  <div class="${isKitchen ? 'solid' : 'dash'}"></div>
  <div class="row">
    <span>Tổng số lượng</span>
    <span><b>${totalQty} món</b></span>
  </div>

  ${
    isKitchen
      ? ''
      : `
    <div class="row"><span>Tạm tính</span><span>${esc(formatVnd(subtotal))}</span></div>
    ${discount > 0 ? `<div class="row"><span>Giảm giá</span><span>-${esc(formatVnd(discount))}</span></div>` : ''}
    <div class="solid"></div>
    <div class="row total-row"><span>TỔNG CỘNG</span><span>${esc(formatVnd(total))}</span></div>
    ${payLabel ? `<div class="row muted" style="margin-top:4px;"><span>Thanh toán</span><span>${esc(payLabel)}${data.paymentStatus === 'paid' ? ' (Đã thu)' : ''}</span></div>` : ''}
    ${
      data.vietQrUrl
        ? `<div class="qr-wrap"><div class="muted" style="margin-bottom:4px;"><b>Quét VietQR để thanh toán</b></div><img src="${esc(data.vietQrUrl)}" alt="VietQR" /></div>`
        : ''
    }
    <div class="footer">Cảm ơn quý khách &amp; hẹn gặp lại!</div>
  `
  }

  ${data.printedBy ? `<div class="footer muted">In bởi: ${esc(data.printedBy)}</div>` : ''}`;

  const bodyContent =
    copies === 2
      ? `<div class="copy-sheet">${singleBody}</div><div class="copy-sheet">${singleBody}<div class="footer muted">(Liên 2 - Quầy / Lưu)</div></div>`
      : singleBody;

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>${esc(isKitchen ? 'Phiếu bếp' : 'Hóa đơn')} ${esc(data.titleCode)}</title>
  <style>
    @page { ${cfg.pageRule} }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto;
      padding: ${cfg.padding};
      width: ${cfg.bodyWidth};
      max-width: 100%;
      font-family: "Be Vietnam Pro", Arial, Helvetica, sans-serif;
      font-size: ${cfg.fontSize};
      line-height: 1.4;
      color: #000;
      background: #fff;
    }
    .copy-sheet { page-break-after: always; break-after: page; }
    .copy-sheet:last-child { page-break-after: auto; break-after: auto; }
    .center { text-align: center; }
    .store { font-size: 1.25em; font-weight: 800; letter-spacing: 0.2px; }
    .doc-title { font-size: 1.15em; font-weight: 800; margin-top: 4px; text-transform: uppercase; }
    .table-big { font-size: 1.7em; font-weight: 900; margin: 6px 0 2px; border: 2px solid #000; padding: 4px 6px; display: inline-block; }
    .muted { font-size: 0.9em; color: #333; }
    .dash { border-top: 1px dashed #000; margin: 8px 0; }
    .solid { border-top: 2px solid #000; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .item { padding: 4px 0; border-bottom: 1px dotted #aaa; }
    .item:last-child { border-bottom: none; }
    .k-item { padding: 6px 0; }
    .k-name { font-size: 1.25em; }
    .i-name { flex: 1; font-weight: 600; }
    .i-price { white-space: nowrap; font-weight: 700; }
    .opt { font-size: 0.88em; color: #222; padding-left: 10px; margin-top: 2px; }
    .note { font-size: 0.95em; font-weight: 800; padding-left: 10px; margin-top: 2px; }
    .total-row { font-size: 1.22em; font-weight: 900; margin-top: 4px; }
    .qr-wrap { text-align: center; margin-top: 10px; }
    .qr-wrap img { width: 150px; height: 150px; object-fit: contain; }
    .footer { text-align: center; margin-top: 12px; font-size: 0.88em; }
    @media print {
      body { width: ${cfg.bodyWidth}; padding: 0; }
    }
  </style>
</head>
<body>
  ${bodyContent}
</body>
</html>`;
}

/**
 * In hóa đơn / phiếu bếp TRỰC TIẾP trên trang qua @media print (#orderqr-print-sheet).
 * Khắc phục triệt để lỗi iframe ẩn 0×0 bị chặn hoặc "bấm không phản hồi" trên iPhone Safari / Android Chrome / PWA!
 */
const PRINT_SHEET_ID = 'orderqr-print-sheet';
const PRINTER_NAME_KEY = 'orderqr_last_printer_name';
const PRINTER_INFO_KEY = 'orderqr_last_printer_info_v1';

export type PrinterConnectionType = 'bluetooth' | 'rawbt' | 'system';

export interface SavedPrinterInfo {
  name: string;
  type: PrinterConnectionType;
  connectedAt: string;
  deviceId?: string;
  isPrinterVerified?: boolean;
  gattConnected?: boolean;
}

let activeBtDevice: {
  id?: string;
  name?: string;
  gatt?: {
    connected?: boolean;
    connect: () => Promise<{
      connected?: boolean;
      getPrimaryServices?: () => Promise<
        Array<{
          getCharacteristics?: () => Promise<
            Array<{
              properties?: { write?: boolean; writeWithoutResponse?: boolean };
              writeValueWithoutResponse?: (v: BufferSource) => Promise<void>;
              writeValue?: (v: BufferSource) => Promise<void>;
            }>
          >;
        }>
      >;
    }>;
  };
} | null = null;

export function getActiveBluetoothDevice() {
  return activeBtDevice;
}

export function clearActiveBluetoothDevice() {
  activeBtDevice = null;
}

const THERMAL_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ae00-0000-1000-8000-00805f9b34fb',
];

const PRINTER_NAME_PREFIXES = [
  'XP-',
  'Xprinter',
  'RP',
  'RPP',
  'MTP',
  'PT-',
  'POS',
  'BTP',
  'Printer',
  'Thermal',
  'Gprinter',
  'GP-',
  'Zywell',
  'Hoin',
  'Epson',
  'TM-',
  'Star',
  'Bixolon',
  'Sunmi',
  'InnerPrinter',
  'BlueTooth Printer',
];

const PRINTER_NAME_REGEX = /printer|print|xprinter|xp-|rp[p0-9]|mtp-|pt-|pos[-_ ]?\d*|btp|gprinter|gp-|zywell|hoin|epson|tm-|bixolon|sunmi|thermal|kpos|nyear|58mm|80mm|label|tem/i;

export function isLikelyThermalPrinter(name: string): boolean {
  return PRINTER_NAME_REGEX.test(String(name || '').trim());
}

export interface BluetoothScanResult {
  ok: boolean;
  cancelled?: boolean;
  unsupported?: boolean;
  info?: SavedPrinterInfo;
  error?: string;
}

interface WebBtDevice {
  id?: string;
  name?: string;
  gatt?: {
    connected?: boolean;
    connect: () => Promise<{ connected?: boolean }>;
  };
}

export async function scanBluetoothPrinter(showAllDevices = false): Promise<BluetoothScanResult> {
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (opts: {
        filters?: Array<{ services?: string[]; namePrefix?: string }>;
        acceptAllDevices?: boolean;
        optionalServices?: string[];
      }) => Promise<WebBtDevice>;
    };
  };

  if (!nav.bluetooth?.requestDevice) {
    return {
      ok: false,
      unsupported: true,
      error:
        'Trình duyệt này không hỗ trợ quét Bluetooth trên web (iPhone Safari/Chrome iOS/Firefox). Dùng Chrome trên Android/máy tính, hoặc Bluefy trên iPhone.',
    };
  }

  try {
    const dev = showAllDevices
      ? await nav.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: THERMAL_PRINTER_SERVICES,
        })
      : await nav.bluetooth.requestDevice({
          filters: [
            ...THERMAL_PRINTER_SERVICES.map((s) => ({ services: [s] })),
            ...PRINTER_NAME_PREFIXES.map((p) => ({ namePrefix: p })),
          ],
          optionalServices: THERMAL_PRINTER_SERVICES,
        });

    const name = (dev.name || '').trim() || dev.id || 'Thiết bị Bluetooth';
    const likelyPrinter = !showAllDevices || isLikelyThermalPrinter(name);

    let gattConnected = false;
    if (dev.gatt?.connect) {
      try {
        const server = await dev.gatt.connect();
        gattConnected = Boolean(server?.connected ?? dev.gatt.connected ?? true);
      } catch {
        gattConnected = false;
      }
    }

    if (likelyPrinter) {
      activeBtDevice = dev as typeof activeBtDevice;
    }

    return {
      ok: true,
      info: {
        name,
        type: 'bluetooth',
        connectedAt: new Date().toISOString(),
        deviceId: dev.id || undefined,
        isPrinterVerified: likelyPrinter,
        gattConnected,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/cancel|abort/i.test(msg)) {
      return { ok: false, cancelled: true };
    }
    return {
      ok: false,
      error: showAllDevices
        ? 'Chưa ghép nối được thiết bị Bluetooth. Hãy kiểm tra nguồn máy in và quyền Bluetooth.'
        : 'Không thấy máy in nào khớp chuẩn nhiệt xung quanh. Bạn có thể bấm "Hiện tất cả thiết bị Bluetooth" để tìm thủ công.',
    };
  }
}

function notifyPrinterChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent('orderqr-printer-changed'));
  } catch {
    // ignore
  }
}

export function getSavedPrinterInfo(): SavedPrinterInfo | null {
  try {
    const raw = localStorage.getItem(PRINTER_INFO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedPrinterInfo>;
      if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) {
        const t: PrinterConnectionType =
          parsed.type === 'bluetooth'
            ? 'bluetooth'
            : parsed.type === 'rawbt'
            ? 'rawbt'
            : 'system';
        return {
          name: parsed.name.trim(),
          type: t,
          connectedAt: parsed.connectedAt || '',
          deviceId: parsed.deviceId || undefined,
          isPrinterVerified: parsed.isPrinterVerified,
          gattConnected: parsed.gattConnected,
        };
      }
    }
    const legacy = localStorage.getItem(PRINTER_NAME_KEY) || '';
    if (legacy.trim()) {
      return {
        name: legacy.trim(),
        type: /wi-fi|usb|airprint|hệ thống/i.test(legacy) ? 'system' : 'bluetooth',
        connectedAt: '',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function setSavedPrinterInfo(info: SavedPrinterInfo): void {
  try {
    const clean: SavedPrinterInfo = {
      name: info.name.trim(),
      type: info.type,
      connectedAt: info.connectedAt || new Date().toISOString(),
      deviceId: info.deviceId || undefined,
      isPrinterVerified: info.isPrinterVerified,
      gattConnected: info.gattConnected,
    };
    if (clean.name) {
      localStorage.setItem(PRINTER_NAME_KEY, clean.name);
      localStorage.setItem(PRINTER_INFO_KEY, JSON.stringify(clean));
    } else {
      localStorage.removeItem(PRINTER_NAME_KEY);
      localStorage.removeItem(PRINTER_INFO_KEY);
    }
  } catch {
    // ignore
  }
  notifyPrinterChanged();
}

export function clearSavedPrinter(): void {
  activeBtDevice = null;
  try {
    localStorage.removeItem(PRINTER_NAME_KEY);
    localStorage.removeItem(PRINTER_INFO_KEY);
  } catch {
    // ignore
  }
  notifyPrinterChanged();
}

export function getSavedPrinterName(): string {
  return getSavedPrinterInfo()?.name || '';
}

export function setSavedPrinterName(name: string): void {
  if (name.trim()) {
    setSavedPrinterInfo({
      name: name.trim(),
      type: /wi-fi|usb|airprint|hệ thống/i.test(name) ? 'system' : 'bluetooth',
      connectedAt: new Date().toISOString(),
    });
  } else {
    clearSavedPrinter();
  }
}

export function printReceipt(data: PrintReceiptPayload): boolean {
  const html = buildReceiptHtml(data);
  const styleMatch = html.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

  let sheet = document.getElementById(PRINT_SHEET_ID);
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = PRINT_SHEET_ID;
    document.body.appendChild(sheet);
  }

  // Scope CSS gọn vào #orderqr-print-sheet + giữ nguyên @page cho đúng khổ giấy
  const rawCss = styleMatch ? styleMatch[1] : '';
  const pageRuleMatch = rawCss.match(/@page\s*\{[^}]*\}/i);
  const pageCss = pageRuleMatch ? pageRuleMatch[0] : '@page { size: auto; margin: 4mm; }';
  const bodyCssMatch = rawCss.match(/body\s*\{([^}]*)\}/i);
  const bodyCss = bodyCssMatch ? bodyCssMatch[1] : 'width:72mm;font-size:12px;color:#000;background:#fff;';
  const restCss = rawCss
    .replace(/@page\s*\{[^}]*\}/gi, '')
    .replace(/body\s*\{[^}]*\}/gi, '')
    .replace(/@media\s+print\s*\{[\s\S]*?\}\s*$/gi, '');

  sheet.innerHTML = `<style>${pageCss} #${PRINT_SHEET_ID}{${bodyCss}} ${restCss.replace(/(^|\})\s*([.#a-zA-Z])/g, `$1 #${PRINT_SHEET_ID} $2`)}</style>${bodyMatch ? bodyMatch[1] : ''}`;
  document.body.classList.add('orderqr-printing');

  const cleanup = () => {
    document.body.classList.remove('orderqr-printing');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  try {
    // Gọi ĐỒNG BỘ ngay trong thao tác bấm nút để iOS Safari & Chrome không chặn hộp thoại In!
    window.print();
    setTimeout(cleanup, 4000);
    return true;
  } catch {
    cleanup();
    // Dự phòng mở tab mới nếu trình duyệt hạn chế window.print()
    const w = window.open('', '_blank', 'width=420,height=680');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.focus();
      w.print();
      return true;
    }
    return false;
  }
}
