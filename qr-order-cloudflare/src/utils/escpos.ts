import type { PrintReceiptPayload } from './printReceipt';
import { formatDateTime, formatVnd } from './format';

/**
 * Bỏ dấu tiếng Việt để MỌI máy in nhiệt ESC/POS giá rẻ (Xprinter, RPP, MTP, Hoin...)
 * in rõ nét 100% không bị lỗi ô vuông / ký tự Trung Quốc.
 */
function toAsciiSafe(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/₫/g, 'd')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function padRight(text: string, width: number): string {
  if (text.length >= width) return text.slice(0, width);
  return text + ' '.repeat(width - text.length);
}

function rowLine(left: string, right: string, cols: number): string {
  const l = toAsciiSafe(left);
  const r = toAsciiSafe(right);
  const space = Math.max(1, cols - l.length - r.length);
  if (l.length + r.length + 1 > cols) {
    return `${l}\n${' '.repeat(Math.max(0, cols - r.length))}${r}\n`;
  }
  return `${l}${' '.repeat(space)}${r}\n`;
}

function pushBytes(out: number[], arr: number[]) {
  for (let i = 0; i < arr.length; i += 1) out.push(arr[i]);
}

function pushText(out: number[], text: string) {
  const safe = toAsciiSafe(text);
  for (let i = 0; i < safe.length; i += 1) {
    out.push(safe.charCodeAt(i) & 0x7f);
  }
}

export function buildEscPosBytes(data: PrintReceiptPayload): Uint8Array {
  const cols = data.paperSize === '58mm' || data.paperSize === '50x30' ? 32 : 42;
  const dash = '-'.repeat(cols) + '\n';
  const eq = '='.repeat(cols) + '\n';
  const isKitchen = data.docType === 'kitchen';
  const isCupLabel = data.docType === 'cup_label';
  const nowStr = formatDateTime(data.createdAt || new Date().toISOString());
  const out: number[] = [];

  const ESC = 0x1b;
  const GS = 0x1d;

  const init = () => pushBytes(out, [ESC, 0x40]); // ESC @
  const alignCenter = () => pushBytes(out, [ESC, 0x61, 0x01]);
  const alignLeft = () => pushBytes(out, [ESC, 0x61, 0x00]);
  const boldOn = () => pushBytes(out, [ESC, 0x45, 0x01]);
  const boldOff = () => pushBytes(out, [ESC, 0x45, 0x00]);
  const sizeDouble = () => pushBytes(out, [GS, 0x21, 0x11]);
  const sizeTall = () => pushBytes(out, [GS, 0x21, 0x01]);
  const sizeNormal = () => pushBytes(out, [GS, 0x21, 0x00]);
  const cutPaper = () => {
    pushText(out, '\n\n\n');
    pushBytes(out, [GS, 0x56, 0x42, 0x00]); // partial cut
  };

  init();

  if (isCupLabel) {
    const totalQty = data.items.reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)), 0);
    let idx = 0;
    for (const it of data.items) {
      const qty = Math.max(1, Number(it.quantity || 1));
      const opts = (it.selectedOptions || []).filter(Boolean).join(', ');
      for (let i = 0; i < qty; i += 1) {
        idx += 1;
        alignLeft();
        boldOn();
        pushText(out, rowLine(data.tableName || 'MANG DI', `${idx}/${totalQty}`, cols));
        pushText(out, dash);
        sizeTall();
        pushText(out, `${it.name}\n`);
        sizeNormal();
        boldOff();
        if (opts) pushText(out, `+ ${opts}\n`);
        if (it.note) {
          boldOn();
          pushText(out, `! ${it.note}\n`);
          boldOff();
        }
        pushText(out, `${data.storeName || 'OrderQR'} - ${nowStr}\n`);
        cutPaper();
      }
    }
    return new Uint8Array(out);
  }

  const copies = data.copies === 2 ? 2 : 1;
  const subtotal =
    data.subtotal !== undefined
      ? data.subtotal
      : data.items.reduce((s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1), 0);
  const discount = Number(data.discount || 0);
  const total = data.total !== undefined ? data.total : Math.max(0, subtotal - discount);
  const totalQty = data.items.reduce((s, it) => s + Number(it.quantity || 1), 0);

  for (let c = 0; c < copies; c += 1) {
    alignCenter();
    boldOn();
    sizeTall();
    pushText(out, `${data.storeName || 'OrderQR'}\n`);
    sizeNormal();
    pushText(out, isKitchen ? 'PHIEU BEP / PHA CHE\n' : 'HOA DON THANH TOAN\n');
    if (isKitchen) {
      sizeDouble();
      pushText(out, `${data.tableName || 'MANG DI'}\n`);
      sizeNormal();
    } else {
      boldOff();
      pushText(out, `Ban: ${data.tableName || 'Mang di'}\n`);
    }
    boldOff();
    pushText(out, `Ma: ${data.titleCode}\n`);
    pushText(out, `${nowStr}\n`);
    if (data.guestName) pushText(out, `Khach: ${data.guestName}\n`);

    alignLeft();
    pushText(out, dash);

    for (const it of data.items) {
      const qty = Number(it.quantity || 1);
      const lineTotal = Number(it.unitPrice || 0) * qty;
      const opts = (it.selectedOptions || []).filter(Boolean).join(', ');
      if (isKitchen) {
        boldOn();
        sizeTall();
        pushText(out, `${qty}x ${it.name}\n`);
        sizeNormal();
        boldOff();
      } else {
        pushText(out, rowLine(`${qty}x ${it.name}`, formatVnd(lineTotal), cols));
      }
      if (opts) pushText(out, `  + ${opts}\n`);
      if (it.note) {
        boldOn();
        pushText(out, `  ! ${it.note}\n`);
        boldOff();
      }
    }

    if (data.note) {
      pushText(out, dash);
      boldOn();
      pushText(out, `Ghi chu don: ${data.note}\n`);
      boldOff();
    }

    pushText(out, isKitchen ? eq : dash);
    pushText(out, rowLine('Tong so luong', `${totalQty} mon`, cols));

    if (!isKitchen) {
      pushText(out, rowLine('Tam tinh', formatVnd(subtotal), cols));
      if (discount > 0) {
        pushText(out, rowLine('Giam gia', `-${formatVnd(discount)}`, cols));
      }
      pushText(out, eq);
      boldOn();
      sizeTall();
      pushText(out, rowLine('TONG CONG', formatVnd(total), cols));
      sizeNormal();
      boldOff();
      if (c === 1) {
        alignCenter();
        pushText(out, '(Lien 2 - Luu / Quay)\n');
      }
      alignCenter();
      pushText(out, '\nCam on quy khach!\n');
    } else if (c === 1) {
      alignCenter();
      pushText(out, '(Lien 2 - Quay)\n');
    }

    if (data.printedBy) {
      alignCenter();
      pushText(out, padRight(`In boi: ${data.printedBy}`, 0) + '\n');
    }
    cutPaper();
  }

  return new Uint8Array(out);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Gửi lệnh in ESC/POS trực tiếp sang app RawBT trên Android.
 * RawBT tự kết nối Bluetooth, Wi-Fi/LAN (IP:9100) và USB OTG — in thẳng không hiện hộp thoại!
 */
export function printViaRawBt(data: PrintReceiptPayload): boolean {
  try {
    const bytes = buildEscPosBytes(data);
    const b64 = bytesToBase64(bytes);
    const url = `rawbt:base64,${b64}`;
    const a = document.createElement('a');
    a.href = url;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    return false;
  }
}

export interface BtWritableDevice {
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
}

/**
 * Gửi byte ESC/POS trực tiếp qua Bluetooth BLE GATT (chia gói 20 byte tương thích mọi máy in).
 */
export async function printViaWebBluetooth(
  data: PrintReceiptPayload,
  device: BtWritableDevice
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!device.gatt) {
      return { ok: false, error: 'Thiết bị Bluetooth không hỗ trợ GATT.' };
    }
    const server = await device.gatt.connect();
    if (!server.getPrimaryServices) {
      return { ok: false, error: 'Trình duyệt không đọc được dịch vụ GATT của máy in.' };
    }
    const services = await server.getPrimaryServices();
    let writable: {
      properties?: { write?: boolean; writeWithoutResponse?: boolean };
      writeValueWithoutResponse?: (v: BufferSource) => Promise<void>;
      writeValue?: (v: BufferSource) => Promise<void>;
    } | null = null;

    for (const svc of services) {
      if (!svc.getCharacteristics) continue;
      try {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties?.writeWithoutResponse || ch.properties?.write) {
            writable = ch;
            break;
          }
        }
      } catch {
        // skip restricted service
      }
      if (writable) break;
    }

    if (!writable) {
      return {
        ok: false,
        error: 'Không tìm thấy kênh ghi dữ liệu ESC/POS trên thiết bị Bluetooth này.',
      };
    }

    const bytes = buildEscPosBytes(data);
    const chunk = 20;
    for (let i = 0; i < bytes.length; i += chunk) {
      const part = bytes.slice(i, i + chunk);
      if (writable.properties?.writeWithoutResponse && writable.writeValueWithoutResponse) {
        await writable.writeValueWithoutResponse(part);
      } else if (writable.writeValue) {
        await writable.writeValue(part);
      }
      await new Promise((r) => setTimeout(r, 12));
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Lỗi gửi dữ liệu Bluetooth.',
    };
  }
}
