import type { OrderItem } from '../types';
import { formatDateTime, formatVnd } from './format';

export type PrintPaperSize = '80mm' | '58mm' | 'A5' | 'A4';
export type PrintDocType = 'invoice' | 'kitchen';

export interface PrintReceiptPayload {
  docType: PrintDocType;
  paperSize: PrintPaperSize;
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
    if (v === '80mm' || v === '58mm' || v === 'A5' || v === 'A4') return v;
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
  const totalQty = data.items.reduce((s, it) => s + Number(it.quantity || 1), 0);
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
  <div class="center">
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

  ${data.printedBy ? `<div class="footer muted">In bởi: ${esc(data.printedBy)}</div>` : ''}
</body>
</html>`;
}

/**
 * In hóa đơn / phiếu bếp qua iframe ẩn — tương thích MỌI máy in (USB, LAN, Wi-Fi, AirPrint, 58mm/80mm/A4/A5)
 * và không làm vỡ giao diện app.
 */
export function printReceipt(data: PrintReceiptPayload): void {
  const html = buildReceiptHtml(data);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    const w = window.open('', '_blank', 'width=420,height=680');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.focus();
      setTimeout(() => w.print(), 300);
    }
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const trigger = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };

  // Chờ ảnh VietQR (nếu có) tải xong trước khi mở hộp thoại in
  const imgs = doc.querySelectorAll('img');
  if (imgs.length === 0) {
    setTimeout(trigger, 150);
  } else {
    let left = imgs.length;
    const done = () => {
      left -= 1;
      if (left <= 0) setTimeout(trigger, 100);
    };
    imgs.forEach((img) => {
      if (img.complete) done();
      else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
    setTimeout(trigger, 1500);
  }
}
