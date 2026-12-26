import type { AuditLog, Order, Workflow } from '../types';
import { formatDateTime } from './format';

type ExcelJSModule = typeof import('exceljs');
let excelJsPromise: Promise<ExcelJSModule> | null = null;

/**
 * Tải ExcelJS động từ CDN CHỈ KHI người dùng bấm Xuất/Nhập Excel
 * -> Giúp giảm ~900 KB dung lượng file Index.html cho toàn bộ khách hàng & nhân viên!
 */
async function loadExcelJS(): Promise<ExcelJSModule> {
  const win = window as unknown as { ExcelJS?: ExcelJSModule };
  if (win.ExcelJS) return win.ExcelJS;
  if (!excelJsPromise) {
    excelJsPromise = new Promise<ExcelJSModule>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      script.async = true;
      script.onload = () => {
        if (win.ExcelJS) resolve(win.ExcelJS);
        else reject(new Error('Không khởi tạo được thư viện ExcelJS.'));
      };
      script.onerror = () => {
        excelJsPromise = null;
        reject(new Error('Không tải được thư viện xuất Excel từ Internet.'));
      };
      document.head.appendChild(script);
    });
  }
  return excelJsPromise;
}

async function downloadWorkbook(wb: import('exceljs').Workbook, fileName: string) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function styleHeaderRow(row: import('exceljs').Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
}

export async function exportOrdersReportExcel(orders: Order[]) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Báo cáo đơn hàng');
  ws.columns = [
    { header: 'Mã đơn', key: 'orderCode', width: 18 },
    { header: 'Bàn / Loại', key: 'tableName', width: 18 },
    { header: 'Khách hàng', key: 'guestName', width: 18 },
    { header: 'Số món', key: 'itemCount', width: 10 },
    { header: 'Tạm tính (₫)', key: 'subtotal', width: 15 },
    { header: 'Giảm giá (₫)', key: 'discount', width: 14 },
    { header: 'Tổng tiền (₫)', key: 'total', width: 16 },
    { header: 'Trạng thái đơn', key: 'status', width: 16 },
    { header: 'Thanh toán', key: 'paymentStatus', width: 14 },
    { header: 'Phương thức', key: 'paymentMethod', width: 14 },
    { header: 'Người tạo', key: 'createdBy', width: 22 },
    { header: 'Thời gian tạo', key: 'createdAt', width: 20 },
  ];
  styleHeaderRow(ws.getRow(1));

  orders.forEach((o) => {
    ws.addRow({
      orderCode: o.orderCode,
      tableName: o.tableName,
      guestName: o.guestName,
      itemCount: (o.items || []).reduce((s, it) => s + Number(it.quantity || 1), 0),
      subtotal: o.subtotal,
      discount: o.discount,
      total: o.total,
      status: o.status === 'completed' ? 'Hoàn tất' : o.status === 'cancelled' ? 'Đã hủy' : 'Đang xử lý',
      paymentStatus: o.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán',
      paymentMethod: o.paymentMethod || '—',
      createdBy: o.createdBy,
      createdAt: formatDateTime(o.createdAt),
    });
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  await downloadWorkbook(wb, `OrderQR_BaoCaoDoanhThu_${dateTag}.xlsx`);
}

export async function exportAuditLogsExcel(logs: AuditLog[]) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Nhật ký hệ thống');
  ws.columns = [
    { header: 'Thời gian', key: 'timestamp', width: 20 },
    { header: 'Người thực hiện', key: 'actorName', width: 22 },
    { header: 'Email', key: 'actorEmail', width: 26 },
    { header: 'Loại sự kiện', key: 'eventType', width: 20 },
    { header: 'Đối tượng', key: 'targetType', width: 14 },
    { header: 'Mã đối tượng', key: 'targetId', width: 16 },
    { header: 'Nội dung', key: 'summary', width: 46 },
  ];
  styleHeaderRow(ws.getRow(1));
  logs.forEach((l) => {
    ws.addRow({
      timestamp: formatDateTime(l.timestamp),
      actorName: l.actorName,
      actorEmail: l.actorEmail,
      eventType: l.eventType,
      targetType: l.targetType,
      targetId: l.targetId,
      summary: l.summary,
    });
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  await downloadWorkbook(wb, `OrderQR_NhatKy_${dateTag}.xlsx`);
}

export async function exportWorkflowsExcel(workflows: Workflow[]) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();

  const wsWf = wb.addWorksheet('Workflows');
  wsWf.columns = [
    { header: 'id', key: 'id', width: 20 },
    { header: 'name', key: 'name', width: 30 },
    { header: 'orderType', key: 'orderType', width: 14 },
    { header: 'active', key: 'active', width: 10 },
    { header: 'isDefault', key: 'isDefault', width: 12 },
  ];
  styleHeaderRow(wsWf.getRow(1));

  const wsSteps = wb.addWorksheet('WorkflowSteps');
  wsSteps.columns = [
    { header: 'workflowId', key: 'workflowId', width: 20 },
    { header: 'stepId', key: 'stepId', width: 18 },
    { header: 'name', key: 'name', width: 28 },
    { header: 'stepOrder', key: 'stepOrder', width: 12 },
    { header: 'enabled', key: 'enabled', width: 10 },
    { header: 'slaMinutes', key: 'slaMinutes', width: 12 },
  ];
  styleHeaderRow(wsSteps.getRow(1));

  const wsChecks = wb.addWorksheet('WorkflowStepChecklists');
  wsChecks.columns = [
    { header: 'workflowId', key: 'workflowId', width: 20 },
    { header: 'stepId', key: 'stepId', width: 18 },
    { header: 'label', key: 'label', width: 42 },
    { header: 'sortOrder', key: 'sortOrder', width: 12 },
  ];
  styleHeaderRow(wsChecks.getRow(1));

  workflows.forEach((w) => {
    wsWf.addRow({
      id: w.id,
      name: w.name,
      orderType: w.orderType,
      active: w.active ? 'true' : 'false',
      isDefault: w.isDefault ? 'true' : 'false',
    });
    (w.steps || []).forEach((s, idx) => {
      wsSteps.addRow({
        workflowId: w.id,
        stepId: s.id,
        name: s.name,
        stepOrder: s.order || idx + 1,
        enabled: s.enabled ? 'true' : 'false',
        slaMinutes: s.slaMinutes,
      });
      (s.checklist || []).forEach((label, cIdx) => {
        wsChecks.addRow({
          workflowId: w.id,
          stepId: s.id,
          label,
          sortOrder: cIdx + 1,
        });
      });
    });
  });

  await downloadWorkbook(wb, `OrderQR_CauHinhQuyTrinh.xlsx`);
}

export async function importWorkflowsExcel(file: File): Promise<Workflow[]> {
  const ExcelJS = await loadExcelJS();
  const buf = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);

  const wsWf = wb.getWorksheet('Workflows') || wb.worksheets[0];
  if (!wsWf) throw new Error('File Excel không có sheet Workflows.');

  const wsSteps = wb.getWorksheet('WorkflowSteps');
  const wsChecks = wb.getWorksheet('WorkflowStepChecklists');

  const checkMap: Record<string, string[]> = {};
  if (wsChecks) {
    wsChecks.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const wfId = String(row.getCell(1).value || '').trim();
      const stepId = String(row.getCell(2).value || '').trim();
      const label = String(row.getCell(3).value || '').trim();
      if (!wfId || !stepId || !label) return;
      const key = `${wfId}::${stepId}`;
      if (!checkMap[key]) checkMap[key] = [];
      checkMap[key].push(label);
    });
  }

  const stepMap: Record<string, Workflow['steps']> = {};
  if (wsSteps) {
    wsSteps.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const wfId = String(row.getCell(1).value || '').trim();
      const stepId = String(row.getCell(2).value || '').trim();
      const name = String(row.getCell(3).value || '').trim();
      if (!wfId || !name) return;
      if (!stepMap[wfId]) stepMap[wfId] = [];
      stepMap[wfId].push({
        id: stepId || `step_${rowNumber}`,
        name,
        order: Number(row.getCell(4).value || rowNumber - 1),
        enabled: String(row.getCell(5).value ?? 'true').toLowerCase() !== 'false',
        slaMinutes: Number(row.getCell(6).value || 10),
        checklist: checkMap[`${wfId}::${stepId}`] || [],
      });
    });
  }

  const result: Workflow[] = [];
  wsWf.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const id = String(row.getCell(1).value || '').trim() || `wf_${Date.now()}_${rowNumber}`;
    const name = String(row.getCell(2).value || '').trim();
    if (!name) return;
    const orderType = (String(row.getCell(3).value || 'dine_in').trim() === 'takeaway'
      ? 'takeaway'
      : 'dine_in') as 'dine_in' | 'takeaway';
    const active = String(row.getCell(4).value ?? 'true').toLowerCase() !== 'false';
    const isDefault = String(row.getCell(5).value ?? 'false').toLowerCase() === 'true';
    result.push({
      id,
      name,
      orderType,
      active,
      isDefault,
      steps: (stepMap[id] || []).sort((a, b) => a.order - b.order),
      updatedAt: new Date().toISOString(),
    });
  });
  return result;
}

export async function exportFullBackupExcel(backupData: Record<string, Record<string, unknown>[]>) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  Object.entries(backupData).forEach(([sheetName, rows]) => {
    const safeName = sheetName.slice(0, 31);
    const ws = wb.addWorksheet(safeName);
    if (!rows || rows.length === 0) {
      ws.addRow(['empty']);
      return;
    }
    const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    ws.columns = headers.map((h) => ({ header: h, key: h, width: Math.min(40, Math.max(14, h.length + 4)) }));
    styleHeaderRow(ws.getRow(1));
    rows.forEach((r) => {
      const normalized: Record<string, unknown> = {};
      headers.forEach((h) => {
        const val = r[h];
        normalized[h] = typeof val === 'object' && val !== null ? JSON.stringify(val) : val ?? '';
      });
      ws.addRow(normalized);
    });
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  await downloadWorkbook(wb, `OrderQR_FullBackup_${dateTag}.xlsx`);
}

export async function importFullBackupExcel(file: File): Promise<Record<string, Record<string, unknown>[]>> {
  const ExcelJS = await loadExcelJS();
  const buf = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const out: Record<string, Record<string, unknown>[]> = {};

  wb.worksheets.forEach((ws) => {
    const rows: Record<string, unknown>[] = [];
    const headerRow = ws.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell((cell, col) => {
      headers[col] = String(cell.value || '').trim();
    });
    if (headers.filter(Boolean).length === 0 || headers[1] === 'empty') {
      out[ws.name] = [];
      return;
    }
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj: Record<string, unknown> = {};
      headers.forEach((h, col) => {
        if (!h) return;
        const val = row.getCell(col).value;
        obj[h] = val === null || val === undefined ? '' : val;
      });
      rows.push(obj);
    });
    out[ws.name] = rows;
  });
  return out;
}
