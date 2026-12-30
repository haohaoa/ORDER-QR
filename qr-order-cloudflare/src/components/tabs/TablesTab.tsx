import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  Lock,
  Minus,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { MenuItem, Order, OrderItem, StoreSettings, TableItem, User, Workflow } from '../../types';
import { buildVietQrUrl, canPerformStep, elapsedMinutes, formatDateTime, formatVnd, getActiveWorkflowSteps, isLeanWorkflow, VN_BANKS } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';
import { PrintBillModal } from '../PrintBillModal';
import type { PrintDocType, PrintReceiptPayload } from '../../utils/printReceipt';

interface TablesTabProps {
  user: User;
  tables: TableItem[];
  orders: Order[];
  menu: MenuItem[];
  workflows: Workflow[];
  settings: StoreSettings | null;
  appUrl?: string;
  onRefresh: () => void;
  onOrderUpdated?: (order: Order) => void;
  onOrdersBulkUpdate?: (updater: (prev: Order[]) => Order[]) => void;
  onTablePatched?: (tableId: string, patch: Partial<TableItem>) => void;
  onTableUpsert?: (table: TableItem, tempId?: string) => void;
  onTableRemoved?: (tableId: string) => void;
}

type ModalView = 'detail' | 'invoice' | 'method' | 'vietqr';

export const TablesTab: React.FC<TablesTabProps> = ({
  user,
  tables,
  orders,
  menu,
  workflows,
  settings,
  appUrl,
  onRefresh,
  onOrderUpdated,
  onOrdersBulkUpdate,
  onTablePatched,
  onTableUpsert,
  onTableRemoved,
}) => {
  const { confirm, toast } = useDialog();
  const activeSteps = useMemo(() => getActiveWorkflowSteps(workflows), [workflows]);
  const activeStepIds = useMemo(() => new Set(activeSteps.map((s) => s.id)), [activeSteps]);
  const leanMode = useMemo(() => isLeanWorkflow(workflows), [workflows]);
  // Bước duyệt luôn khớp với bước đầu tiên thực tế của quy trình quán (handleCreateOrder)
  const approvalStepId = activeSteps[0]?.id || (leanMode ? 'kitchen' : 'receive');

  const canManage = user.permissions.manageGeneral;
  const canApprove = canManage || canPerformStep(user.permissions, approvalStepId);
  const canKitchenAct = canManage || canPerformStep(user.permissions, 'kitchen');
  const canServeAct = canManage || canPerformStep(user.permissions, 'serve');
  const canSettle =
    canManage ||
    canPerformStep(user.permissions, 'payment') ||
    canPerformStep(user.permissions, 'receive') ||
    (leanMode && canPerformStep(user.permissions, 'kitchen'));

  const [qrModal, setQrModal] = useState<{ table: TableItem; url: string; dataUrl: string } | null>(null);
  const [bulkQrOpen, setBulkQrOpen] = useState(false);
  const [bulkQrItems, setBulkQrItems] = useState<{ table: TableItem; url: string; dataUrl: string }[]>([]);
  const [bulkQrSelected, setBulkQrSelected] = useState<Record<string, boolean>>({});
  const [bulkQrCols, setBulkQrCols] = useState<2 | 3>(2);
  const [bulkQrLoading, setBulkQrLoading] = useState(false);
  const [selectedTable, setSelectedTable] = useState<TableItem | null>(null);
  const [modalView, setModalView] = useState<ModalView>('detail');
  const [printState, setPrintState] = useState<{
    docType: PrintDocType;
    data: Omit<PrintReceiptPayload, 'docType' | 'paperSize'>;
  } | null>(null);
  const [editing, setEditing] = useState<Partial<TableItem> | null>(null);

  // Trả lại món ngay trên Hóa đơn điện tử (key = `${orderId}::${itemIdx}`) — tự trừ theo đúng đơn giá menu
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>({});
  // Trả LẺ theo đơn vị nhỏ (VD: 1 thùng bia 24 lon -> trả lại 5 lon, tự tính giá 1 lon = giá thùng / 24)
  const [partialReturnMap, setPartialReturnMap] = useState<
    Record<string, { unitsPerCase: number; returnUnits: number }>
  >({});
  const [openPartialKey, setOpenPartialKey] = useState<string | null>(null);
  const [returnNote, setReturnNote] = useState<string>('');
  // Đếm ngược 2 phút (120s) trên màn hình hóa đơn + QR thanh toán & khóa thoát nhầm
  const [payCountdown, setPayCountdown] = useState(120);
  const [exitPayPrompt, setExitPayPrompt] = useState(false);
  const autoSettlingRef = React.useRef(false);
  const settleFnRef = React.useRef<() => void>(() => {});

  // Modal chỉnh sửa Option (Size / Topping) & Ghi chú cho món CHƯA DUYỆT
  const [optionEdit, setOptionEdit] = useState<{
    order: Order;
    itemIdx: number;
    menuItem: MenuItem | null;
    chosen: Record<string, string[]>;
    note: string;
  } | null>(null);

  const openOptionEdit = (order: Order, itemIdx: number) => {
    const it = order.items[itemIdx];
    if (!it) return;
    const menuItem = menu.find((m) => m.id === it.menuItemId) || menu.find((m) => m.name === it.name) || null;
    const chosen: Record<string, string[]> = {};
    const existingOpts = it.selectedOptions || [];
    (menuItem?.options || []).forEach((g) => {
      chosen[g.name] = g.choices.filter((c) => existingOpts.includes(c.label)).map((c) => c.label);
      if (g.type === 'single' && chosen[g.name].length === 0 && g.choices.length > 0) {
        chosen[g.name] = [g.choices[0].label];
      }
    });
    setOptionEdit({ order, itemIdx, menuItem, chosen, note: it.note || '' });
  };

  const toggleEditOpt = (groupName: string, label: string, type: 'single' | 'multi') => {
    setOptionEdit((prev) => {
      if (!prev) return prev;
      const cur = prev.chosen[groupName] || [];
      const nextList = type === 'single' ? [label] : cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label];
      return { ...prev, chosen: { ...prev.chosen, [groupName]: nextList } };
    });
  };

  const optionEditUnitPrice = useMemo(() => {
    if (!optionEdit) return 0;
    const it = optionEdit.order.items[optionEdit.itemIdx];
    if (!optionEdit.menuItem) return Number(it?.unitPrice || 0);
    let extra = 0;
    (optionEdit.menuItem.options || []).forEach((g) => {
      const picked = optionEdit.chosen[g.name] || [];
      g.choices.forEach((c) => {
        if (picked.includes(c.label)) extra += Number(c.extraPrice || 0);
      });
    });
    return Number(optionEdit.menuItem.price || 0) + extra;
  }, [optionEdit]);

  const saveOptionEdit = async () => {
    if (!optionEdit) return;
    const { order, itemIdx, menuItem, chosen, note } = optionEdit;
    const items = (order.items || []).map((it) => ({ ...it }));
    const target = items[itemIdx];
    if (!target) return;

    const selectedOptions = menuItem ? Object.values(chosen).flat() : target.selectedOptions || [];
    items[itemIdx] = {
      ...target,
      unitPrice: menuItem ? optionEditUnitPrice : target.unitPrice,
      selectedOptions,
      note: note.trim(),
    };

    const res = await apiRequest<{ order?: Order }>('updateOrderItems', { orderId: order.id, items });
    if (!res.ok) {
      toast(res.error || 'Không thể cập nhật option món', 'error');
      return;
    }
    if (res.order && onOrderUpdated) onOrderUpdated(res.order);
    toast(`Đã cập nhật option cho "${target.name}"!`, 'success');
    setOptionEdit(null);
    void onRefresh();
  };

  const getActiveOrdersForTable = (table: TableItem): Order[] => {
    const tId = String(table.id || '').toLowerCase();
    const tName = String(table.name || '').trim().toLowerCase();
    const tCode = String(table.code || '').trim().toLowerCase();
    return orders.filter((o) => {
      if (String(o.status || '').toLowerCase() === 'cancelled') return false;
      const isOpen = String(o.status || '') !== 'completed' || String(o.paymentStatus || '') !== 'paid';
      if (!isOpen) return false;
      const oTid = String(o.tableId ?? '').trim().toLowerCase();
      const oTname = String(o.tableName ?? '').trim().toLowerCase();
      return oTid === tId || oTname === tName || (tCode && (oTid === tCode || oTname === `bàn ${tCode}`));
    });
  };

  const getPendingOrdersForTable = (activeOrders: Order[]) =>
    activeOrders.filter(
      (o) =>
        o.status === 'processing' &&
        (o.currentStepId === approvalStepId || !activeStepIds.has(o.currentStepId))
    );

  const isTableWaitingPayment = (activeOrders: Order[]) => {
    if (activeOrders.length === 0) return false;
    return activeOrders.every(
      (o) =>
        o.paymentStatus !== 'paid' &&
        (o.status === 'completed' || o.currentStepId === 'completed' || o.currentStepId === 'payment')
    );
  };

  const getOldestWaitMinutes = (activeOrders: Order[]) => {
    if (activeOrders.length === 0) return 0;
    return Math.max(...activeOrders.map((o) => elapsedMinutes(o.updatedAt || o.createdAt)));
  };

  const summary = useMemo(() => {
    let available = 0;
    let occupied = 0;
    let needApprove = 0;
    let waitingPay = 0;
    let totalPendingOrders = 0;
    tables.forEach((t) => {
      const active = getActiveOrdersForTable(t);
      const pending = getPendingOrdersForTable(active);
      if (pending.length > 0) {
        needApprove++;
        totalPendingOrders += pending.length;
      } else if (isTableWaitingPayment(active)) {
        waitingPay++;
      }
      if (active.length > 0 || t.status === 'occupied' || t.status === 'waiting_payment') occupied++;
      else available++;
    });
    return { available, occupied, needApprove, waitingPay, totalPendingOrders };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, orders]);

  const handleApproveAll = async (table?: TableItem, count?: number) => {
    const label = table ? `${formatTableTitle(table.name)}` : 'TOÀN BỘ CÁC BÀN';
    const ok = await confirm(
      `Duyệt tất cả ${count || ''} đơn đang chờ?`,
      `Chuyển đồng loạt toàn bộ đơn CHƯA DUYỆT của ${label} xuống Bếp / Pha chế.\n\nSau khi duyệt, các món sẽ được khóa để tránh sửa nhầm.`,
      { confirmText: 'Duyệt tất cả ngay', cancelText: 'Xem lại' }
    );
    if (!ok) return;
    const res = await apiRequest<{ approvedCount: number }>('approveAllPendingOrders', {
      tableId: table?.id || '',
    });
    if (!res.ok) {
      toast(res.error || 'Không thể duyệt hàng loạt', 'error');
      return;
    }
    // Cập nhật tức thì UI (tắt cảnh báo nhấp nháy ngay không cần chờ reload)
    if (onOrdersBulkUpdate) {
      const nextStepId = leanMode ? 'completed' : 'kitchen';
      const nextStatus = leanMode ? 'completed' : 'processing';
      onOrdersBulkUpdate((prev) =>
        prev.map((o) => {
          if (o.status !== 'processing' || o.currentStepId !== approvalStepId) return o;
          if (table && o.tableId !== table.id && o.tableName.toLowerCase() !== table.name.toLowerCase()) return o;
          return { ...o, currentStepId: nextStepId, status: nextStatus, updatedAt: new Date().toISOString() };
        })
      );
    }
    toast(`Đã duyệt nhanh ${res.approvedCount || 0} đơn xuống Bếp!`, 'success');
    void onRefresh();
  };

  const formatTableTitle = (raw: unknown) => {
    const s = String(raw ?? '').trim();
    if (!s) return 'Bàn';
    return /^\d+$/.test(s) ? `Bàn ${s}` : s;
  };

  const openTableModal = (table: TableItem) => {
    setSelectedTable(table);
    setModalView('detail');
    setReturnQtyMap({});
    setPartialReturnMap({});
    setOpenPartialKey(null);
    setReturnNote('');
    setExitPayPrompt(false);
  };

  const openQr = async (table: TableItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const rawBase = String(appUrl || window.__GAS_APP_URL__ || window.location.href).split('?')[0];
    const storeSlug = settings?.storeSlug && settings.storeSlug !== 'default' ? `store=${encodeURIComponent(settings.storeSlug)}&` : '';
    const url = `${rawBase}?${storeSlug}table=${encodeURIComponent(String(table.code ?? ''))}`;
    const dataUrl = await QRCode.toDataURL(url, { width: 320, margin: 2 });
    setQrModal({ table, url, dataUrl });
  };

  const openBulkQr = async () => {
    if (tables.length === 0) {
      toast('Chưa có bàn nào để in mã QR.', 'warning');
      return;
    }
    setBulkQrOpen(true);
    setBulkQrLoading(true);
    const rawBase = String(appUrl || window.__GAS_APP_URL__ || window.location.href).split('?')[0];
    const sorted = [...tables].sort((a, b) =>
      String(a.code || a.name).localeCompare(String(b.code || b.name), 'vi', { numeric: true })
    );
    const generated = await Promise.all(
      sorted.map(async (table) => {
        const storeSlug = settings?.storeSlug && settings.storeSlug !== 'default' ? `store=${encodeURIComponent(settings.storeSlug)}&` : '';
        const url = `${rawBase}?${storeSlug}table=${encodeURIComponent(String(table.code ?? ''))}`;
        const dataUrl = await QRCode.toDataURL(url, { width: 360, margin: 1 });
        return { table, url, dataUrl };
      })
    );
    const initialSel: Record<string, boolean> = {};
    generated.forEach((g) => { initialSel[g.table.id] = true; });
    setBulkQrItems(generated);
    setBulkQrSelected(initialSel);
    setBulkQrLoading(false);
  };

  const handlePrintBulkQr = () => {
    const selectedList = bulkQrItems.filter((g) => bulkQrSelected[g.table.id]);
    if (selectedList.length === 0) {
      toast('Vui lòng chọn ít nhất 1 bàn để in.', 'warning');
      return;
    }
    const storeTitle = settings?.storeName || 'OrderQR';
    const printWin = window.open('', '_blank', 'width=900,height=700');
    if (!printWin) {
      window.print();
      return;
    }
    const colsCss = bulkQrCols === 3 ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)';
    const cardsHtml = selectedList
      .map(
        ({ table, dataUrl }) => `
        <div class="card">
          <div class="brand">${storeTitle.replace(/[<>&]/g, '')}</div>
          <div class="sub">QUÉT MÃ GỌI MÓN</div>
          <img src="${dataUrl}" alt="${String(table.code || '')}" />
          <div class="name">${formatTableTitle(table.name).replace(/[<>&]/g, '')}</div>
          <div class="meta">${String(table.area || '').replace(/[<>&]/g, '')} • Mã: ${String(table.code || '').replace(/[<>&]/g, '')}</div>
        </div>`
      )
      .join('');
    printWin.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>In mã QR hàng loạt — ${storeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 14px; background: #fff; color: #0f172a; }
    .grid { display: grid; grid-template-columns: ${colsCss}; gap: 14px; }
    .card {
      border: 2px dashed #cbd5e1;
      border-radius: 16px;
      padding: 16px 12px;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .brand { font-size: 13px; font-weight: 800; color: #0f172a; }
    .sub { font-size: 10px; font-weight: 700; letter-spacing: 1.5px; color: #d97706; margin-top: 2px; }
    .card img { width: ${bulkQrCols === 3 ? '160px' : '210px'}; height: ${bulkQrCols === 3 ? '160px' : '210px'}; margin: 10px auto; display: block; border: 1px solid #e2e8f0; border-radius: 12px; padding: 6px; }
    .name { font-size: ${bulkQrCols === 3 ? '18px' : '22px'}; font-weight: 900; color: #0f172a; }
    .meta { font-size: 11px; color: #64748b; margin-top: 3px; }
    @media print {
      @page { size: A4 portrait; margin: 10mm; }
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="grid">${cardsHtml}</div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`);
    printWin.document.close();
  };

  const generateNextTableCode = () => {
    const codeSet = new Set(tables.map((t) => String(t.code || '').trim().toUpperCase()));
    let maxNum = 0;
    tables.forEach((t) => {
      const m = String(t.code || '').trim().toUpperCase().match(/^B(\d+)$/);
      if (m && Number(m[1]) > maxNum) maxNum = Number(m[1]);
    });
    let next = maxNum;
    let code = '';
    do {
      next++;
      code = `B${String(next).padStart(2, '0')}`;
    } while (codeSet.has(code));
    return { code, suggestedName: `Bàn ${String(next).padStart(2, '0')}` };
  };

  const openAddTable = () => {
    const { code, suggestedName } = generateNextTableCode();
    setEditing({ code, name: suggestedName, area: 'Tầng 1', capacity: 4, status: 'available' });
  };

  const saveTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.code || !editing?.name) return;
    const draft = { ...editing };
    const isNew = !draft.id;
    const tempId = draft.id || `temp_tbl_${Date.now()}`;
    const optimistic: TableItem = {
      id: tempId,
      code: String(draft.code).trim().toUpperCase(),
      name: String(draft.name).trim(),
      area: String(draft.area || 'Tầng 1'),
      capacity: Number(draft.capacity || 4),
      status: (draft.status as TableItem['status']) || 'available',
      activeOrderId: draft.activeOrderId || '',
      updatedAt: new Date().toISOString(),
    };
    // Hiển thị tức thì trên giao diện (0ms), sau đó đồng bộ lại dữ liệu thật từ server
    if (onTableUpsert) onTableUpsert(optimistic);
    setEditing(null);

    const res = await apiRequest<{ table?: TableItem }>('saveTable', draft);
    if (!res.ok) {
      if (isNew && onTableRemoved) onTableRemoved(tempId);
      toast(res.error || 'Không thể lưu bàn', 'error');
      void onRefresh();
      return;
    }
    if (res.table && onTableUpsert) {
      onTableUpsert(res.table, isNew ? tempId : undefined);
    }
    toast('Đã lưu thông tin bàn!', 'success');
  };

  const deleteTable = async (t: TableItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await confirm('Xóa bàn', `Xóa ${formatTableTitle(t.name)} (${t.code})?`, { danger: true });
    if (!ok) return;
    if (onTableRemoved) onTableRemoved(t.id);
    const res = await apiRequest('deleteTable', { id: t.id });
    if (res.ok) {
      toast('Đã xóa bàn', 'success');
    } else {
      toast(res.error || 'Không thể xóa bàn', 'error');
      void onRefresh();
    }
  };

  /* ---- Sửa / Xóa món khi CHƯA DUYỆT (khách gọi nhầm) ---- */
  const handleUpdateUnapprovedItem = async (order: Order, itemIdx: number, delta: number) => {
    if (order.currentStepId !== approvalStepId) {
      toast('Món đã duyệt không thể sửa trực tiếp.', 'warning');
      return;
    }
    const items: OrderItem[] = (order.items || []).map((it) => ({ ...it }));
    const target = items[itemIdx];
    if (!target) return;
    const nextQty = target.quantity + delta;
    if (nextQty <= 0) {
      const ok = await confirm('Xóa món chưa duyệt', `Xóa "${target.name}" khỏi đơn ${order.orderCode}?`, {
        danger: true,
        confirmText: 'Xóa món',
      });
      if (!ok) return;
      items.splice(itemIdx, 1);
    } else {
      items[itemIdx] = { ...target, quantity: nextQty };
    }

    if (items.length === 0) {
      const cancelOk = await confirm(
        'Đơn không còn món nào',
        `Bạn muốn hủy luôn đơn ${order.orderCode}?`,
        { danger: true, confirmText: 'Hủy đơn' }
      );
      if (!cancelOk) return;
      const res = await apiRequest('cancelOrder', { orderId: order.id, reason: 'Xóa hết món chưa duyệt' });
      if (res.ok) {
        toast('Đã hủy đơn trống.', 'warning');
        onRefresh();
      }
      return;
    }

    const res = await apiRequest<{ order?: Order }>('updateOrderItems', { orderId: order.id, items });
    if (!res.ok) {
      toast(res.error || 'Không thể sửa món', 'error');
      return;
    }
    if (res.order && onOrderUpdated) onOrderUpdated(res.order);
    toast('Đã cập nhật món chưa duyệt!', 'success');
    void onRefresh();
  };

  /* ---- Duyệt đơn chưa duyệt (Tinh gọn: Bếp xác nhận & hoàn tất pha chế | Trung: NV duyệt & chuyển Bếp) ---- */
  const handleApproveOrder = async (order: Order) => {
    const itemPreview = (order.items || []).map((it) => `• ${it.quantity}x ${it.name}`).join('\n');
    const ok = await confirm(
      leanMode ? 'Bếp xác nhận & hoàn tất món?' : 'Duyệt & chuyển xuống Bếp?',
      `Đơn: ${order.orderCode} (${formatTableTitle(order.tableName)})\n\n${itemPreview}\n\nSau khi xác nhận, món sẽ được khóa không cho sửa nhầm.`,
      { confirmText: leanMode ? 'Xác nhận xong món' : 'Xác nhận duyệt', cancelText: 'Xem lại' }
    );
    if (!ok) return;

    const res = await apiRequest<{ order?: Order }>('advanceOrderStep', {
      orderId: order.id,
      updatedAt: order.updatedAt,
    });
    if (!res.ok) {
      toast(res.error || 'Không thể duyệt đơn', 'error');
      return;
    }
    if (res.order && onOrderUpdated) onOrderUpdated(res.order);
    toast(
      leanMode
        ? `Bếp đã xác nhận xong đơn ${order.orderCode}!`
        : `Đã duyệt đơn ${order.orderCode} & chuyển Bếp!`,
      'success'
    );
    void onRefresh();
  };

  // Cập nhật bộ đếm phút mỗi 15s để cảnh báo "quá lâu chưa duyệt" tự động chuyển sang nháy đỏ
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const getOldestPendingMinutes = (pendingOrders: Order[]) => {
    if (pendingOrders.length === 0) return 0;
    return Math.max(
      ...pendingOrders.map((o) => {
        const ts = new Date(o.createdAt || o.updatedAt).getTime();
        if (!ts || Number.isNaN(ts)) return 0;
        return Math.max(0, Math.floor((nowTick - ts) / 60000));
      })
    );
  };

  // Đơn chưa duyệt & mới nhất LUÔN nằm trên cùng
  const selectedActiveOrders = useMemo(() => {
    if (!selectedTable) return [];
    const list = [...getActiveOrdersForTable(selectedTable)];
    return list.sort((a, b) => {
      const aPend = a.status === 'processing' && a.currentStepId === approvalStepId ? 1 : 0;
      const bPend = b.status === 'processing' && b.currentStepId === approvalStepId ? 1 : 0;
      if (aPend !== bPend) return bPend - aPend;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTable, orders, approvalStepId]);

  // Sắp xếp danh sách bàn: Bàn có món chưa duyệt quá lâu (>=2p) -> Chưa duyệt mới -> Chờ thu -> Có khách -> Trống
  const sortedTables = useMemo(() => {
    return [...tables].sort((a, b) => {
      const aActive = getActiveOrdersForTable(a);
      const bActive = getActiveOrdersForTable(b);
      const aPend = getPendingOrdersForTable(aActive);
      const bPend = getPendingOrdersForTable(bActive);
      const aOverdue = aPend.length > 0 && getOldestPendingMinutes(aPend) >= 2 ? 1 : 0;
      const bOverdue = bPend.length > 0 && getOldestPendingMinutes(bPend) >= 2 ? 1 : 0;
      if (aOverdue !== bOverdue) return bOverdue - aOverdue;
      if ((aPend.length > 0 ? 1 : 0) !== (bPend.length > 0 ? 1 : 0)) {
        return (bPend.length > 0 ? 1 : 0) - (aPend.length > 0 ? 1 : 0);
      }
      if (aPend.length > 0 && bPend.length > 0) {
        const aNewest = Math.max(...aPend.map((o) => new Date(o.createdAt || 0).getTime()));
        const bNewest = Math.max(...bPend.map((o) => new Date(o.createdAt || 0).getTime()));
        return bNewest - aNewest;
      }
      const aWaitPay = isTableWaitingPayment(aActive) ? 1 : 0;
      const bWaitPay = isTableWaitingPayment(bActive) ? 1 : 0;
      if (aWaitPay !== bWaitPay) return bWaitPay - aWaitPay;
      const aOcc = aActive.length > 0 || a.status === 'occupied' ? 1 : 0;
      const bOcc = bActive.length > 0 || b.status === 'occupied' ? 1 : 0;
      if (aOcc !== bOcc) return bOcc - aOcc;
      return String(a.code || a.name).localeCompare(String(b.code || b.name), 'vi', { numeric: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, orders, approvalStepId, nowTick]);

  // Tính giảm trừ trả món (nguyên thùng/món HOẶC trả lẻ lon/chai theo tỷ lệ giá menu)
  const returnDeduction = useMemo(() => {
    let sum = 0;
    const lines: { label: string; amount: number }[] = [];
    selectedActiveOrders.forEach((o) => {
      (o.items || []).forEach((it, idx) => {
        const key = `${o.id}::${idx}`;
        const partial = partialReturnMap[key];
        const retQty = Math.min(it.quantity, Math.max(0, returnQtyMap[key] || 0));
        if (partial && partial.returnUnits > 0 && partial.unitsPerCase > 0) {
          const unitVal = Number(it.unitPrice || 0) / partial.unitsPerCase;
          const amt = Math.min(
            Number(it.unitPrice || 0) * it.quantity,
            Math.round(unitVal * partial.returnUnits)
          );
          sum += amt;
          lines.push({
            label: `Trả lẻ ${partial.returnUnits}/${partial.unitsPerCase} ${it.name}`,
            amount: amt,
          });
        } else if (retQty > 0) {
          const amt = retQty * Number(it.unitPrice || 0);
          sum += amt;
          lines.push({ label: `Trả lại ${retQty}x ${it.name}`, amount: amt });
        }
      });
    });
    return { sum, lines };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedActiveOrders, returnQtyMap, partialReturnMap]);

  const rawSubtotal = selectedActiveOrders.reduce((s, o) => s + Number(o.subtotal || o.total || 0), 0);
  const existingDiscount = selectedActiveOrders.reduce((s, o) => s + Number(o.discount || 0), 0);
  const totalDiscount = existingDiscount + returnDeduction.sum;
  const finalPayable = Math.max(0, rawSubtotal - totalDiscount);

  const adjustReturnQty = (key: string, maxQty: number, delta: number) => {
    // Nếu đang bật trả lẻ cho dòng này thì tắt trả lẻ để tránh trừ 2 lần
    setPartialReturnMap((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setReturnQtyMap((prev) => {
      const next = Math.max(0, Math.min(maxQty, (prev[key] || 0) + delta));
      return { ...prev, [key]: next };
    });
  };

  const togglePartialEditor = (key: string) => {
    setOpenPartialKey((cur) => (cur === key ? null : key));
    setPartialReturnMap((prev) => {
      if (prev[key]) return prev;
      return { ...prev, [key]: { unitsPerCase: 24, returnUnits: 0 } };
    });
    setReturnQtyMap((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const updatePartial = (key: string, patch: Partial<{ unitsPerCase: number; returnUnits: number }>, maxUnits: number) => {
    setPartialReturnMap((prev) => {
      const cur = prev[key] || { unitsPerCase: 24, returnUnits: 0 };
      const unitsPerCase = Math.max(1, patch.unitsPerCase ?? cur.unitsPerCase);
      const returnUnits = Math.max(0, Math.min(maxUnits * unitsPerCase, patch.returnUnits ?? cur.returnUnits));
      return { ...prev, [key]: { unitsPerCase, returnUnits } };
    });
  };

  const handleSettleTable = async (
    table: TableItem,
    activeOrders: Order[],
    method: 'cash' | 'transfer',
    opts?: { skipConfirm?: boolean; autoReason?: string }
  ) => {
    const pendingOrders = getPendingOrdersForTable(activeOrders);
    if (pendingOrders.length > 0) {
      toast(
        `Chưa thể thanh toán: còn ${pendingOrders.length} đơn chưa duyệt! Vui lòng duyệt hoặc hủy món chưa duyệt trước.`,
        'warning'
      );
      setModalView('detail');
      return;
    }
    if (!opts?.skipConfirm) {
      const ok = await confirm(
        `Xác nhận đã thu tiền & đóng ${formatTableTitle(table.name)}?`,
        `Tổng tiền cuối cùng: ${formatVnd(finalPayable)}${returnDeduction.sum > 0
          ? `\n(Đã trừ trả món theo giá menu: -${formatVnd(returnDeduction.sum)})`
          : ''
        }\n\nKhi xác nhận:\n• Bàn chuyển về TRỐNG\n• Toàn bộ lịch sử đơn cũ lưu lại trong hệ thống.`,
        { confirmText: 'Đã thanh toán & Trả bàn', cancelText: 'Quay lại' }
      );
      if (!ok) return;
    }

    // Nếu có trả lại món -> tự trừ đúng giá menu trên đơn để lưu chính xác doanh thu thực thu
    if (returnDeduction.sum > 0 && activeOrders.length > 0) {
      const first = activeOrders[0];
      const returnSummary = [
        ...returnDeduction.lines.map((l) => `${l.label} (-${formatVnd(l.amount)})`),
        returnNote.trim() ? `Lý do: ${returnNote.trim()}` : '',
      ]
        .filter(Boolean)
        .join('; ');
      await apiRequest('updateOrderItems', {
        orderId: first.id,
        items: first.items,
        discount: Number(first.discount || 0) + returnDeduction.sum,
        note: [first.note, `[Trả món: ${returnSummary}]`].filter(Boolean).join(' '),
      });
    }

    const res = await apiRequest('settleTable', { tableId: table.id, paymentMethod: method });
    if (!res.ok) {
      toast(res.error || 'Không thể thanh toán đóng bàn', 'error');
      autoSettlingRef.current = false;
      return;
    }
    // Cập nhật tức thì: bàn chuyển TRỐNG ngay & toàn bộ đơn đang mở chuyển sang hoàn tất
    if (onTablePatched) onTablePatched(table.id, { status: 'available', activeOrderId: '' });
    if (onOrdersBulkUpdate) {
      const settledIds = new Set(activeOrders.map((o) => o.id));
      onOrdersBulkUpdate((prev) =>
        prev.map((o) =>
          settledIds.has(o.id)
            ? { ...o, status: 'completed', currentStepId: 'completed', paymentStatus: 'paid', paymentMethod: method }
            : o
        )
      );
    }
    setExitPayPrompt(false);
    autoSettlingRef.current = false;
    toast(
      opts?.autoReason
        ? `${opts.autoReason} (${formatTableTitle(table.name)} • ${formatVnd(finalPayable)})`
        : `Đã thanh toán & trả ${formatTableTitle(table.name)} (${formatVnd(finalPayable)})!`,
      opts?.autoReason ? 'info' : 'success'
    );
    setSelectedTable(null);
    void onRefresh();
  };

  const bankConfigured = Boolean(settings?.bankCode && settings?.bankAccountNo);
  const transferMemo = selectedTable
    ? `${selectedTable.code} ${selectedActiveOrders[0]?.orderCode || 'THANHTOAN'}`
    : 'THANHTOAN';
  const vietQrUrl = buildVietQrUrl({
    bankCode: settings?.bankCode,
    bankAccountNo: settings?.bankAccountNo,
    bankAccountName: settings?.bankAccountName,
    amount: finalPayable,
    memo: transferMemo,
  });

  const bankLabel = VN_BANKS.find((b) => b.code === settings?.bankCode)?.name || settings?.bankCode || '';

  settleFnRef.current = () => {
    if (!selectedTable || selectedActiveOrders.length === 0) return;
    void handleSettleTable(selectedTable, selectedActiveOrders, bankConfigured ? 'transfer' : 'cash', {
      skipConfirm: true,
      autoReason: 'Đã hết 2 phút — tự động xác nhận đã thu tiền & trả bàn',
    });
  };

  // Tự động đếm ngược 2 phút (120s) khi đang ở màn hình Hóa đơn & QR thanh toán
  React.useEffect(() => {
    if (!selectedTable || modalView !== 'vietqr' || selectedActiveOrders.length === 0) {
      autoSettlingRef.current = false;
      setExitPayPrompt(false);
      return;
    }
    setPayCountdown(120);
    autoSettlingRef.current = false;
    const interval = window.setInterval(() => {
      setPayCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          if (!autoSettlingRef.current) {
            autoSettlingRef.current = true;
            settleFnRef.current();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [selectedTable?.id, modalView, selectedActiveOrders.length]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs">
          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-bold text-emerald-700">
            Trống: {summary.available}
          </span>
          <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 font-bold text-amber-800">
            Có khách: {summary.occupied}
          </span>
          {summary.needApprove > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1 font-bold text-white animate-pulse">
              <AlertCircle className="h-3 w-3" /> Cần duyệt: {summary.needApprove} bàn ({summary.totalPendingOrders} đơn)
            </span>
          )}
          {summary.waitingPay > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-600 px-2.5 py-1 font-bold text-white animate-pulse">
              <Banknote className="h-3 w-3" /> Chưa thu tiền: {summary.waitingPay} bàn
            </span>
          )}
          {canApprove && summary.totalPendingOrders >= 2 && (
            <button
              onClick={() => handleApproveAll(undefined, summary.totalPendingOrders)}
              className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-3 py-1 font-bold text-amber-300 hover:bg-amber-600 hover:text-white cursor-pointer"
            >
              <CheckCircle2 className="h-3 w-3" /> Duyệt tất cả ({summary.totalPendingOrders})
            </button>
          )}
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void openBulkQr()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" /> In QR hàng loạt
            </button>
            <button
              onClick={openAddTable}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm bàn
            </button>
          </div>
        )}
      </div>

      {/* Table Cards (cảnh báo nổi bật: bàn chưa duyệt quá 2 phút NHÁY ĐỎ & đẩy lên đầu) */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {sortedTables.map((t) => {
          const activeOrders = getActiveOrdersForTable(t);
          const pendingOrders = getPendingOrdersForTable(activeOrders);
          const pendingItemsCount = pendingOrders.reduce(
            (s, o) => s + (o.items || []).reduce((a, it) => a + Number(it.quantity || 1), 0),
            0
          );
          const pendingWaitMins = getOldestPendingMinutes(pendingOrders);
          const isOverduePending = pendingOrders.length > 0 && pendingWaitMins >= 2;
          const totalBill = activeOrders.reduce((s, o) => s + Number(o.total || 0), 0);
          const itemCount = activeOrders.reduce(
            (s, o) => s + (o.items || []).reduce((a, it) => a + Number(it.quantity || 1), 0),
            0
          );
          const hasOrders = activeOrders.length > 0;
          const hasPending = pendingOrders.length > 0;
          const waitingPay = !hasPending && isTableWaitingPayment(activeOrders);
          const waitMins = waitingPay ? getOldestWaitMinutes(activeOrders) : 0;

          const cardTone = isOverduePending
            ? 'overdue-table-alert border-2 border-rose-600 bg-rose-50'
            : hasPending
              ? 'pending-table-alert border-2 border-amber-500 bg-amber-50/70'
              : waitingPay
                ? 'waiting-pay-alert border-2 border-sky-500 bg-sky-50/70'
                : hasOrders || t.status === 'occupied'
                  ? 'border-amber-300 bg-amber-50/30'
                  : 'border-slate-200 bg-white';

          const badgeMeta = isOverduePending
            ? { label: `QUÁ HẠN • ${pendingWaitMins}p`, cls: 'bg-rose-600 text-white animate-pulse shadow-xs' }
            : hasPending
              ? { label: `Chưa duyệt: ${pendingItemsCount} món`, cls: 'bg-rose-600 text-white animate-pulse' }
              : waitingPay
                ? { label: `Chưa thu • ${waitMins}p`, cls: 'bg-sky-600 text-white animate-pulse' }
                : hasOrders || t.status === 'occupied'
                  ? { label: 'Có khách', cls: 'bg-amber-500 text-slate-950' }
                  : { label: 'Trống', cls: 'bg-emerald-100 text-emerald-800' };

          return (
            <article
              key={t.id}
              onClick={() => openTableModal(t)}
              className={`min-h-[218px] rounded-2xl border p-3 sm:p-4 shadow-xs transition hover:shadow-md cursor-pointer flex flex-col gap-1 ${
                hasPending
                  ? 'border-2 border-rose-600 bg-rose-50'
                  : cardTone
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <b className="text-base font-extrabold text-slate-900 truncate leading-tight">
                  {formatTableTitle(t.name)}
                </b>
                <span className={`shrink-0 text-[11px] font-extrabold ${
                  hasPending
                    ? 'text-rose-700'
                    : waitingPay
                      ? 'text-sky-700'
                      : hasOrders || t.status === 'occupied'
                        ? 'text-amber-800'
                        : 'text-emerald-700'
                }`}>
                  {hasPending ? 'Quá hạn' : waitingPay ? 'Chưa thu' : hasOrders || t.status === 'occupied' ? 'Có khách' : 'Trống'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {t.code} · {t.area} · {t.capacity} chỗ
              </div>

              {hasPending ? (
                <div className="mt-1 space-y-0.5 flex-1">
                  <div className="text-[13px] font-extrabold text-rose-700">
                    {pendingItemsCount} món chờ duyệt
                  </div>
                  <div className="text-xs font-semibold text-rose-700">
                    Chờ {pendingWaitMins} phút
                  </div>
                  <div className="text-xs text-slate-500 pt-0.5">
                    {activeOrders.length} đơn · {itemCount} món
                  </div>
                  <div className="text-lg font-extrabold text-slate-900">
                    {formatVnd(totalBill)}
                  </div>
                </div>
              ) : hasOrders ? (
                <div className="mt-1 space-y-0.5 flex-1">
                  <div className="text-xs text-slate-500">
                    {activeOrders.length} đơn · {itemCount} món
                  </div>
                  <div className="text-lg font-extrabold text-amber-700">
                    {formatVnd(totalBill)}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                  Chạm để xem chi tiết
                </div>
              )}

              {hasPending ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    openTableModal(t);
                  }}
                  className="mt-auto h-11 w-full rounded-xl bg-rose-700 text-[13px] font-extrabold text-white hover:bg-rose-800 cursor-pointer"
                >
                  Duyệt món
                </button>
              ) : (
                <button
                  onClick={(e) => openQr(t, e)}
                  aria-label={`Xem mã QR ${formatTableTitle(t.name)}`}
                  className="mt-auto h-11 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-[13px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                >
                  <QrCode className="h-4 w-4" /> Mã QR
                </button>
              )}
            </article>
          );
        })}
      </div>

      {/* Modal Chi tiết Bàn (sửa/xóa món chưa duyệt, khóa món đã duyệt, nút Thanh toán góc phải) */}
      {selectedTable && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-4 pb-[max(20px,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl max-h-[92vh] flex flex-col">
            {/* Header + nút Thanh toán nằm gọn bên GÓC PHẢI */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                {modalView !== 'detail' && (
                  <button
                    onClick={() => {
                      if (modalView === 'vietqr') {
                        setExitPayPrompt(true);
                        return;
                      }
                      setModalView('detail');
                    }}
                    className="rounded-lg p-1.5 bg-slate-100 hover:bg-slate-200 cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase text-amber-600 truncate">
                    {modalView === 'detail'
                      ? 'CHI TIẾT BÀN'
                      : modalView === 'invoice'
                        ? 'HÓA ĐƠN ĐIỆN TỬ & TRẢ MÓN'
                        : 'HÓA ĐƠN & THANH TOÁN'}
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                    {formatTableTitle(selectedTable.name)} • {selectedTable.area}
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 no-print">
                {modalView === 'detail' && selectedActiveOrders.length > 0 && canSettle && (() => {
                  const unapprovedCount = getPendingOrdersForTable(selectedActiveOrders).length;
                  const blocked = unapprovedCount > 0;
                  return (
                    <button
                      onClick={() => {
                        if (blocked) {
                          toast(
                            `Chưa thể thanh toán: còn ${unapprovedCount} đơn chưa duyệt! Vui lòng duyệt hoặc hủy món trước.`,
                            'warning'
                          );
                          return;
                        }
                        setModalView('invoice');
                      }}
                      title={blocked ? 'Còn món chưa duyệt — chưa thể thanh toán' : 'Mở hóa đơn thanh toán'}
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold cursor-pointer shadow-xs transition ${
                        blocked
                          ? 'bg-slate-200 text-slate-500 hover:bg-slate-300'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700'
                      }`}
                    >
                      {blocked ? <Lock className="h-3.5 w-3.5" /> : <Receipt className="h-3.5 w-3.5" />} Thanh toán
                    </button>
                  );
                })()}
                <button
                  onClick={() => {
                    if (modalView === 'vietqr') {
                      setExitPayPrompt(true);
                      return;
                    }
                    setSelectedTable(null);
                  }}
                  className="rounded-lg p-1.5 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto py-4 space-y-3 thin-scroll">
              {selectedActiveOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-400">
                  <CheckCircle2 className="h-8 w-8 mx-auto text-emerald-400 mb-2" />
                  Bàn đang trống, chưa có đơn hàng nào đang mở.
                </div>
              ) : modalView === 'detail' ? (
                /* VIEW 1: DANH SÁCH ĐƠN — PHÂN BIỆT RÕ CHƯA DUYỆT (SỬA ĐƯỢC) VS ĐÃ DUYỆT (KHÓA) */
                <>
                  {canApprove && getPendingOrdersForTable(selectedActiveOrders).length >= 2 && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5">
                      <span className="text-xs font-bold text-amber-950">
                        Có {getPendingOrdersForTable(selectedActiveOrders).length} đơn chưa duyệt
                      </span>
                      <button
                        onClick={() =>
                          handleApproveAll(
                            selectedTable,
                            getPendingOrdersForTable(selectedActiveOrders).length
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-600 hover:text-white cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt tất cả
                      </button>
                    </div>
                  )}
                  {selectedActiveOrders.map((o) => {
                    const isUnapproved =
                      o.status === 'processing' &&
                      (o.currentStepId === approvalStepId || !activeStepIds.has(o.currentStepId));
                    const isAtKitchen = o.status === 'processing' && !isUnapproved && o.currentStepId === 'kitchen';
                    const isAtServe = o.status === 'processing' && !isUnapproved && o.currentStepId === 'serve';
                    const isReadyToPay =
                      o.paymentStatus !== 'paid' &&
                      (o.status === 'completed' || o.currentStepId === 'payment' || o.currentStepId === 'completed');
                    const curStepIdx = activeSteps.findIndex((s) => s.id === o.currentStepId);
                    const nextStepObj = curStepIdx >= 0 && curStepIdx < activeSteps.length - 1 ? activeSteps[curStepIdx + 1] : null;
                    return (
                      <div
                        key={o.id}
                        className={`rounded-2xl border p-3.5 space-y-2.5 ${
                          isUnapproved
                            ? 'border-amber-400 bg-amber-50/50'
                            : isAtKitchen
                              ? 'border-orange-300 bg-orange-50/40'
                              : isAtServe
                                ? 'border-sky-300 bg-sky-50/40'
                                : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold text-sm text-slate-900 whitespace-nowrap">{o.orderCode}</span>
                              {isUnapproved ? (
                                <span className="shrink-0 whitespace-nowrap rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  Chờ duyệt
                                </span>
                              ) : isAtKitchen ? (
                                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                                  Bếp đang làm
                                </span>
                              ) : isAtServe ? (
                                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                                  Chờ phục vụ
                                </span>
                              ) : isReadyToPay ? (
                                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  <CheckCircle2 className="h-2.5 w-2.5" /> Bếp đã xong • Chờ thu
                                </span>
                              ) : (
                                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  <Lock className="h-2.5 w-2.5" /> Đã duyệt
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {formatDateTime(o.createdAt)}
                            </div>
                          </div>
                          <span className="shrink-0 whitespace-nowrap text-sm font-extrabold text-amber-700">
                            {formatVnd(o.total)}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {(o.items || []).map((it, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between gap-2 rounded-xl bg-white/90 border border-slate-100 px-2.5 py-2 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-slate-900 truncate">
                                  {it.quantity}x {it.name}
                                </div>
                                {it.selectedOptions?.length ? (
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {it.selectedOptions.join(', ')}
                                  </div>
                                ) : null}
                              </div>

                              {isUnapproved && canApprove ? (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    onClick={() => openOptionEdit(o, idx)}
                                    className="flex h-6 w-6 items-center justify-center rounded-md border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer"
                                    title="Sửa Size / Topping / Ghi chú"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  <button
                                    onClick={() => handleUpdateUnapprovedItem(o, idx, -1)}
                                    className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white hover:bg-rose-50 cursor-pointer"
                                    title={it.quantity === 1 ? 'Xóa món' : 'Giảm số lượng'}
                                  >
                                    {it.quantity === 1 ? (
                                      <Trash2 className="h-3 w-3 text-rose-500" />
                                    ) : (
                                      <Minus className="h-3 w-3" />
                                    )}
                                  </button>
                                  <span className="w-5 text-center font-bold">{it.quantity}</span>
                                  <button
                                    onClick={() => handleUpdateUnapprovedItem(o, idx, 1)}
                                    className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 text-white cursor-pointer"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <span className="font-semibold text-slate-600 shrink-0">
                                  {formatVnd(it.unitPrice * it.quantity)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>

                        {isUnapproved && canApprove && (
                          <div className="flex justify-end pt-1">
                            <button
                              onClick={() => handleApproveOrder(o)}
                              className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 cursor-pointer shadow-xs"
                            >
                              Xác nhận
                            </button>
                          </div>
                        )}
                        {isAtKitchen && canKitchenAct && (
                          <div className="flex justify-end pt-1">
                            <button
                              onClick={async () => {
                                const res = await apiRequest<{ order?: Order }>('advanceOrderStep', {
                                  orderId: o.id,
                                  note: 'Bếp đã xác nhận & hoàn tất món',
                                });
                                if (!res.ok) {
                                  toast(res.error || 'Không thể xác nhận hoàn tất món', 'error');
                                  return;
                                }
                                if (res.order && onOrderUpdated) onOrderUpdated(res.order);
                                toast(
                                  nextStepObj
                                    ? `Bếp đã xác nhận đơn ${o.orderCode} → ${nextStepObj.name}!`
                                    : `Bếp đã hoàn tất đơn ${o.orderCode}!`,
                                  'success'
                                );
                                void onRefresh();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-orange-700 cursor-pointer shadow-xs"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {nextStepObj ? `Bếp xác nhận → ${nextStepObj.name}` : 'Bếp hoàn tất'}
                              {nextStepObj && <ArrowRight className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                        )}
                        {isAtServe && canServeAct && (
                          <div className="flex justify-end pt-1">
                            <button
                              onClick={async () => {
                                const res = await apiRequest<{ order?: Order }>('advanceOrderStep', {
                                  orderId: o.id,
                                  note: 'Đã phục vụ khách',
                                });
                                if (!res.ok) {
                                  toast(res.error || 'Không thể xác nhận đã phục vụ', 'error');
                                  return;
                                }
                                if (res.order && onOrderUpdated) onOrderUpdated(res.order);
                                toast(
                                  nextStepObj
                                    ? `Đã phục vụ đơn ${o.orderCode} → ${nextStepObj.name}!`
                                    : `Hoàn tất phục vụ đơn ${o.orderCode}!`,
                                  'success'
                                );
                                void onRefresh();
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer shadow-xs"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {nextStepObj ? `Đã phục vụ → ${nextStepObj.name}` : 'Hoàn tất phục vụ'}
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              ) : modalView === 'invoice' ? (
                /* VIEW 2: HÓA ĐƠN ĐIỆN TỬ + TRẢ LẠI MÓN / GIẢM TRỪ */
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="text-center border-b border-dashed border-slate-300 pb-3">
                    <div className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                      <Receipt className="h-4 w-4 text-amber-600" />
                      {settings?.storeName || 'OrderQR Bistro'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Hóa đơn tạm tính • {formatDateTime(new Date().toISOString())}
                    </div>
                    <div className="text-xs font-bold text-slate-800 mt-0.5">
                      {formatTableTitle(selectedTable.name)}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5 no-print">
                      <RotateCcw className="h-3 w-3 shrink-0" />
                      <span>Bấm +/- để trả nguyên món, hoặc bấm <b>Trả lẻ</b> để nhập số lượng trả lại.</span>
                    </p>
                    {selectedActiveOrders.map((o) =>
                      (o.items || []).map((it, idx) => {
                        const key = `${o.id}::${idx}`;
                        const retQty = returnQtyMap[key] || 0;
                        const partial = partialReturnMap[key];
                        const isPartialActive = Boolean(partial && partial.returnUnits > 0);
                        const isPartialOpen = openPartialKey === key;
                        const netQty = isPartialActive ? it.quantity : Math.max(0, it.quantity - retQty);
                        const lineDeduction = isPartialActive
                          ? Math.min(
                            Number(it.unitPrice || 0) * it.quantity,
                            Math.round((Number(it.unitPrice || 0) / (partial?.unitsPerCase || 24)) * (partial?.returnUnits || 0))
                          )
                          : retQty * Number(it.unitPrice || 0);
                        const lineNetTotal = Math.max(0, Number(it.unitPrice || 0) * it.quantity - lineDeduction);

                        return (
                          <div key={key} className="border-b border-slate-200/60 pb-2 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0 flex-1">
                                <span className="font-semibold text-slate-900">
                                  {netQty}x {it.name}
                                </span>
                                {isPartialActive ? (
                                  <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                    Trả lẻ {partial.returnUnits}/{partial.unitsPerCase}
                                  </span>
                                ) : retQty > 0 ? (
                                  <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                    Trả {retQty}
                                  </span>
                                ) : null}
                                <div className="text-[10px] text-slate-400">
                                  Gốc: {it.quantity} × {formatVnd(it.unitPrice)}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0 no-print">
                                {isPartialOpen || isPartialActive ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenPartialKey((cur) => (cur === key ? null : cur));
                                      setPartialReturnMap((prev) => {
                                        const next = { ...prev };
                                        delete next[key];
                                        return next;
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                    title="Đóng & hủy trả lẻ"
                                  >
                                    <X className="h-3 w-3" /> Tắt
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => togglePartialEditor(key)}
                                      className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                                    >
                                      Trả lẻ
                                    </button>
                                    <button
                                      type="button"
                                      disabled={retQty === 0}
                                      onClick={() => adjustReturnQty(key, it.quantity, -1)}
                                      className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <span className="w-5 text-center font-bold text-rose-600">{retQty}</span>
                                    <button
                                      type="button"
                                      disabled={retQty >= it.quantity}
                                      onClick={() => adjustReturnQty(key, it.quantity, 1)}
                                      className="flex h-6 w-6 items-center justify-center rounded border border-rose-300 bg-rose-50 text-rose-700 disabled:opacity-40 cursor-pointer"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                              </div>

                              <span
                                className={`font-bold w-24 text-right shrink-0 ${
                                  isPartialActive ? 'text-rose-600' : 'text-slate-900'
                                }`}
                              >
                                {isPartialActive ? `-${formatVnd(lineDeduction)}` : formatVnd(lineNetTotal)}
                              </span>
                            </div>

                            {/* Bộ nhập trả lẻ tối giản — chỉ hiện trả lẻ & giá trừ ngay bên phải */}
                            {isPartialOpen && partial && (
                              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 space-y-2 text-[11px] no-print">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-rose-900">Số lượng trong 1 đơn vị / bộ:</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={partial.unitsPerCase ? partial.unitsPerCase : ''}
                                    placeholder="VD: 24"
                                    onChange={(e) => {
                                      const clean = e.target.value.replace(/^0+(?=\d)/, '');
                                      updatePartial(
                                        key,
                                        { unitsPerCase: clean === '' ? 1 : Number(clean) },
                                        it.quantity
                                      );
                                    }}
                                    className="w-20 rounded-md border border-rose-200 bg-white px-2 py-1 text-center font-bold"
                                  />
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-rose-900">Số lượng trả lẻ:</span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updatePartial(key, { returnUnits: partial.returnUnits - 1 }, it.quantity)
                                      }
                                      className="flex h-6 w-6 items-center justify-center rounded border border-rose-300 bg-white cursor-pointer"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      max={it.quantity * partial.unitsPerCase}
                                      value={partial.returnUnits ? partial.returnUnits : ''}
                                      placeholder="0"
                                      onChange={(e) => {
                                        const clean = e.target.value.replace(/^0+(?=\d)/, '');
                                        updatePartial(
                                          key,
                                          { returnUnits: clean === '' ? 0 : Number(clean) },
                                          it.quantity
                                        );
                                      }}
                                      className="w-16 rounded-md border border-rose-300 bg-white px-1.5 py-0.5 text-center font-extrabold text-rose-700"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updatePartial(key, { returnUnits: partial.returnUnits + 1 }, it.quantity)
                                      }
                                      className="flex h-6 w-6 items-center justify-center rounded bg-rose-600 text-white cursor-pointer"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between border-t border-rose-200/80 pt-1.5 text-xs font-extrabold text-rose-700">
                                  <span>Giá trừ ra:</span>
                                  <span>-{formatVnd(lineDeduction)}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Lý do trả lại món (chỉ hiện khi có món được chọn trả lại) */}
                  {returnDeduction.sum > 0 && (
                    <div className="pt-1 no-print">
                      <label className="block text-[10px] font-bold text-rose-700 mb-0.5">
                        Lý do trả món (tùy chọn)
                      </label>
                      <input
                        value={returnNote}
                        onChange={(e) => setReturnNote(e.target.value)}
                        placeholder="VD: Khách trả lại 2 lon bia chưa khui / nước dư"
                        className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  )}

                  <div className="pt-3 border-t border-dashed border-slate-300 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Tạm tính gốc</span>
                      <span>{formatVnd(rawSubtotal)}</span>
                    </div>
                    {existingDiscount > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Giảm giá đơn</span>
                        <span>-{formatVnd(existingDiscount)}</span>
                      </div>
                    )}
                    {returnDeduction.lines.map((l, i) => (
                      <div key={i} className="flex justify-between text-rose-700 font-medium">
                        <span>{l.label}</span>
                        <span>-{formatVnd(l.amount)}</span>
                      </div>
                    ))}
                    {returnDeduction.sum > 0 && returnNote.trim() && (
                      <div className="text-[11px] text-rose-600 italic">
                        Lý do trả: {returnNote.trim()}
                      </div>
                    )}
                    <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-base font-extrabold">
                      <span className="text-slate-900">TỔNG CỘNG</span>
                      <span className="text-xl text-amber-700">{formatVnd(finalPayable)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                /* VIEW 3: TOÀN BỘ HÓA ĐƠN + MÃ QR (nếu đã cấu hình) + ĐẾM NGƯỢC 2 PHÚT (120s) */
                <div className="space-y-3">
                  {/* Thanh đếm ngược 2 phút */}
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-extrabold text-amber-950">
                      <span>Tự động xác nhận đã thu &amp; trả bàn sau</span>
                      <span className={`tabular-nums text-sm ${payCountdown <= 15 ? 'text-rose-600' : 'text-amber-700'}`}>
                        {Math.floor(payCountdown / 60)}:{String(payCountdown % 60).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-amber-200/70">
                      <div
                        className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${
                          payCountdown <= 15 ? 'bg-rose-500' : 'bg-amber-500'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, (payCountdown / 120) * 100))}%` }}
                      />
                    </div>
                  </div>

                  {/* Toàn bộ hóa đơn chi tiết để đưa khách xem trực tiếp */}
                  {(() => {
                    const mergedItems = selectedActiveOrders.flatMap((o) => o.items || []);
                    const orderCodes = selectedActiveOrders.map((o) => o.orderCode).join(', ');
                    const createdAt = selectedActiveOrders[0]?.createdAt || new Date().toISOString();
                    const sub = mergedItems.reduce(
                      (s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1),
                      0
                    );
                    const totalQty = mergedItems.reduce((s, it) => s + Number(it.quantity || 1), 0);
                    return (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-4 text-xs text-slate-900 space-y-2.5 shadow-2xs">
                        <div className="text-center border-b border-dashed border-slate-200 pb-2">
                          <div className="text-sm font-black text-slate-900">{settings?.storeName || 'OrderQR'}</div>
                          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                            Hóa đơn thanh toán • {formatTableTitle(selectedTable.name)}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                            {orderCodes} • {formatDateTime(createdAt)}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          {mergedItems.map((it, idx) => (
                            <div
                              key={idx}
                              className="border-b border-dotted border-slate-100 pb-1.5 last:border-b-0 last:pb-0"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold text-slate-900">
                                  {it.quantity}x {it.name}
                                </span>
                                <span className="font-bold text-slate-900 whitespace-nowrap tabular-nums">
                                  {formatVnd(Number(it.unitPrice || 0) * Number(it.quantity || 1))}
                                </span>
                              </div>
                              {it.selectedOptions && it.selectedOptions.length > 0 && (
                                <div className="text-[10px] text-slate-500 pl-3">
                                  + {it.selectedOptions.join(', ')}
                                </div>
                              )}
                              {it.note && (
                                <div className="text-[10px] font-semibold text-amber-800 pl-3">
                                  Ghi chú: {it.note}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="border-t border-dashed border-slate-200 pt-2 space-y-1">
                          <div className="flex justify-between text-[11px] text-slate-600">
                            <span>Tổng số lượng</span>
                            <b className="tabular-nums">{totalQty} món</b>
                          </div>
                          <div className="flex justify-between text-[11px] text-slate-600">
                            <span>Tạm tính</span>
                            <span className="tabular-nums">{formatVnd(sub)}</span>
                          </div>
                          {returnDeduction.lines.map((l, i) => (
                            <div key={i} className="flex justify-between text-[11px] text-rose-700 font-semibold">
                              <span>{l.label}</span>
                              <span className="tabular-nums">-{formatVnd(l.amount)}</span>
                            </div>
                          ))}
                          {returnDeduction.sum > 0 && returnNote.trim() && (
                            <div className="text-[10px] text-rose-600 italic">
                              Lý do trả: {returnNote.trim()}
                            </div>
                          )}
                          <div className="flex items-baseline justify-between pt-2 border-t-2 border-slate-900">
                            <span className="text-xs font-black text-slate-900">TỔNG CỘNG</span>
                            <span className="text-xl font-black text-amber-700 tabular-nums">
                              {formatVnd(finalPayable)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* CHỈ hiển thị mã QR nếu quán đã cấu hình tài khoản ngân hàng */}
                  {bankConfigured && vietQrUrl && (
                    <div className="text-center space-y-2.5 pt-1">
                      <div className="inline-block rounded-2xl border-2 border-sky-200 bg-white p-2 shadow-sm">
                        <img src={vietQrUrl} alt="Mã VietQR chuyển khoản" className="mx-auto w-56 max-w-full rounded-xl" />
                      </div>
                      <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1 text-left">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Ngân hàng</span>
                          <b className="text-slate-900">{bankLabel} ({settings?.bankCode})</b>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Số tài khoản</span>
                          <b className="font-mono text-slate-900">{settings?.bankAccountNo}</b>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Chủ tài khoản</span>
                          <b className="uppercase text-slate-900">{settings?.bankAccountName}</b>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Nội dung CK</span>
                          <b className="font-mono text-sky-700">{transferMemo}</b>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer buttons */}
            {selectedActiveOrders.length > 0 && modalView !== 'detail' && (
              <div className="pt-3 border-t border-slate-200 space-y-2 no-print">
                {modalView === 'invoice' && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        if (!selectedTable) return;
                        const mergedItems = selectedActiveOrders.flatMap((o) => o.items || []);
                        const sub = mergedItems.reduce((s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1), 0);
                        setPrintState({
                          docType: 'invoice',
                          data: {
                            storeName: settings?.storeName || 'OrderQR',
                            titleCode: selectedActiveOrders.map((o) => o.orderCode).join(', '),
                            tableName: selectedTable.name,
                            createdAt: selectedActiveOrders[0]?.createdAt,
                            items: mergedItems,
                            subtotal: sub,
                            discount: Math.max(0, sub - finalPayable),
                            total: finalPayable,
                            vietQrUrl: bankConfigured ? vietQrUrl : undefined,
                            printedBy: user.fullName,
                          },
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Printer className="h-4 w-4" /> In bill / Phiếu
                    </button>
                    <button
                      onClick={() => {
                        const unapprovedCount = getPendingOrdersForTable(selectedActiveOrders).length;
                        if (unapprovedCount > 0) {
                          toast(
                            `Chưa thể thanh toán: còn ${unapprovedCount} đơn chưa duyệt! Vui lòng duyệt hoặc hủy món trước.`,
                            'warning'
                          );
                          setModalView('detail');
                          return;
                        }
                        setModalView('vietqr');
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-3 text-xs font-bold cursor-pointer transition ${
                        getPendingOrdersForTable(selectedActiveOrders).length > 0
                          ? 'bg-slate-200 text-slate-500 hover:bg-slate-300'
                          : 'bg-slate-900 text-white hover:bg-amber-600'
                      }`}
                    >
                      {getPendingOrdersForTable(selectedActiveOrders).length > 0 ? (
                        <>
                          <Lock className="h-4 w-4" /> Còn món chưa duyệt
                        </>
                      ) : (
                        <>
                          Tiếp tục thanh toán <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                )}
                {modalView === 'vietqr' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!selectedTable) return;
                        const mergedItems = selectedActiveOrders.flatMap((o) => o.items || []);
                        const sub = mergedItems.reduce((s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1), 0);
                        setPrintState({
                          docType: 'invoice',
                          data: {
                            storeName: settings?.storeName || 'OrderQR',
                            titleCode: selectedActiveOrders.map((o) => o.orderCode).join(', '),
                            tableName: selectedTable.name,
                            createdAt: selectedActiveOrders[0]?.createdAt,
                            items: mergedItems,
                            subtotal: sub,
                            discount: Math.max(0, sub - finalPayable),
                            total: finalPayable,
                            vietQrUrl: bankConfigured ? vietQrUrl : undefined,
                            printedBy: user.fullName,
                          },
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Receipt className="h-4 w-4" /> Hóa đơn
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleSettleTable(
                          selectedTable,
                          selectedActiveOrders,
                          bankConfigured ? 'transfer' : 'cash',
                          { skipConfirm: true }
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-3.5 text-sm font-extrabold text-white hover:bg-emerald-700 cursor-pointer transition shadow-xs"
                    >
                      <CheckCircle2 className="h-4 w-4" /> Đã thanh toán ({Math.floor(payCountdown / 60)}:{String(payCountdown % 60).padStart(2, '0')})
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Hộp thoại khóa thoát khi đang ở màn hình Hóa đơn & QR thanh toán */}
          {exitPayPrompt && selectedTable && (
            <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
              <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4 text-center">
                <div className="space-y-1">
                  <h4 className="text-base font-black text-slate-900">Bàn này đã thanh toán chưa?</h4>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Chọn <b>Đã thanh toán</b> để đóng bàn &amp; lưu lịch sử, hoặc <b>Quay lại</b> để chỉnh sửa món.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExitPayPrompt(false);
                      setModalView('invoice');
                    }}
                    className="h-11 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Quay lại
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleSettleTable(
                        selectedTable,
                        selectedActiveOrders,
                        bankConfigured ? 'transfer' : 'cash',
                        { skipConfirm: true }
                      )
                    }
                    className="h-11 rounded-xl bg-emerald-600 text-xs font-extrabold text-white hover:bg-emerald-700 cursor-pointer shadow-xs"
                  >
                    Đã thanh toán
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Sửa Option (Size / Topping / Ghi chú) cho món CHƯA DUYỆT */}
      {optionEdit && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <div className="text-[10px] font-bold uppercase text-amber-600">
                  Sửa Option món chưa duyệt
                </div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {optionEdit.order.items[optionEdit.itemIdx]?.name}
                </h4>
              </div>
              <button
                onClick={() => setOptionEdit(null)}
                className="rounded-lg p-1.5 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-4 thin-scroll">
              {optionEdit.menuItem && (optionEdit.menuItem.options || []).length > 0 ? (
                (optionEdit.menuItem.options || []).map((g) => (
                  <div key={g.name}>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold uppercase text-slate-700">{g.name}</span>
                      <span className="text-[10px] font-bold text-slate-500">
                        {g.type === 'single' ? 'Chọn 1' : 'Chọn nhiều'}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {g.choices.map((c) => {
                        const checked = (optionEdit.chosen[g.name] || []).includes(c.label);
                        return (
                          <button
                            key={c.label}
                            type="button"
                            onClick={() => toggleEditOpt(g.name, c.label, g.type)}
                            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs transition cursor-pointer ${checked
                              ? 'border-amber-500 bg-amber-50 text-amber-950 font-bold'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            <span>{c.label}</span>
                            <span>{c.extraPrice > 0 ? `+${formatVnd(c.extraPrice)}` : 'Miễn phí'}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              ) : (
                <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                  Món này không có nhóm Size / Topping riêng. Bạn có thể sửa ghi chú bên dưới.
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Ghi chú món
                </label>
                <input
                  value={optionEdit.note}
                  onChange={(e) => setOptionEdit({ ...optionEdit, note: e.target.value })}
                  placeholder="VD: Ít đường, ít đá, không hành..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] text-slate-500">Đơn giá mới</div>
                <div className="text-base font-extrabold text-amber-700">
                  {formatVnd(optionEditUnitPrice)}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOptionEdit(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={saveOptionEdit}
                  className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                >
                  Lưu option
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk QR Print Modal */}
      {bulkQrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/55 backdrop-blur-[2px]">
          <div className="w-full max-w-4xl max-h-[92vh] rounded-3xl bg-white shadow-2xl flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 no-print">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  In mã QR hàng loạt ({bulkQrItems.filter((g) => bulkQrSelected[g.table.id]).length}/{bulkQrItems.length} bàn)
                </h3>
                <p className="text-xs text-slate-500">Chọn bàn &amp; bố cục trang A4, bấm In để xuất PDF hoặc in giấy.</p>
              </div>
              <button onClick={() => setBulkQrOpen(false)} className="rounded-lg p-1.5 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs no-print">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    bulkQrItems.forEach((g) => { next[g.table.id] = true; });
                    setBulkQrSelected(next);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Chọn tất cả
                </button>
                <button
                  type="button"
                  onClick={() => setBulkQrSelected({})}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Bỏ chọn
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">Bố cục A4:</span>
                <button
                  type="button"
                  onClick={() => setBulkQrCols(2)}
                  className={`rounded-lg px-2.5 py-1 font-bold cursor-pointer border ${
                    bulkQrCols === 2 ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  2 cột (To)
                </button>
                <button
                  type="button"
                  onClick={() => setBulkQrCols(3)}
                  className={`rounded-lg px-2.5 py-1 font-bold cursor-pointer border ${
                    bulkQrCols === 3 ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  3 cột (Gọn)
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 bg-slate-100/70">
              {bulkQrLoading ? (
                <div className="py-16 text-center text-sm text-slate-500">Đang tạo mã QR cho toàn bộ bàn...</div>
              ) : (
                <div className={`grid gap-3 ${bulkQrCols === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
                  {bulkQrItems.map(({ table, dataUrl }) => {
                    const checked = !!bulkQrSelected[table.id];
                    return (
                      <label
                        key={table.id}
                        className={`relative rounded-2xl border-2 border-dashed bg-white p-4 text-center cursor-pointer transition select-none ${
                          checked ? 'border-slate-900 shadow-sm' : 'border-slate-200 opacity-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setBulkQrSelected((prev) => ({ ...prev, [table.id]: e.target.checked }))
                          }
                          className="absolute right-3 top-3 h-4 w-4 accent-slate-900 cursor-pointer no-print"
                        />
                        <div className="text-[11px] font-extrabold text-slate-900">
                          {settings?.storeName || 'OrderQR'}
                        </div>
                        <div className="text-[9px] font-bold uppercase tracking-widest text-amber-600 mt-0.5">
                          Quét mã gọi món
                        </div>
                        <img
                          src={dataUrl}
                          alt={table.code}
                          className={`mx-auto my-2.5 rounded-xl border border-slate-200 p-1.5 ${
                            bulkQrCols === 3 ? 'h-36 w-36' : 'h-44 w-44'
                          }`}
                        />
                        <div className="text-base font-extrabold text-slate-900">
                          {formatTableTitle(table.name)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {table.area} • Mã: {table.code}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3.5 no-print">
              <button
                type="button"
                onClick={() => setBulkQrOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={handlePrintBulkQr}
                disabled={bulkQrLoading || bulkQrItems.filter((g) => bulkQrSelected[g.table.id]).length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                In tất cả ({bulkQrItems.filter((g) => bulkQrSelected[g.table.id]).length} bàn)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Print Modal */}
      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl">
            <div className="flex justify-end no-print">
              <button onClick={() => setQrModal(null)} className="rounded-lg p-1.5 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="text-xs font-bold uppercase tracking-widest text-amber-600">Quét mã gọi món</div>
            <h3 className="mt-1 text-2xl font-extrabold text-slate-900">
              {formatTableTitle(qrModal.table.name)}
            </h3>
            <p className="text-xs text-slate-500">{qrModal.table.area}</p>
            <img src={qrModal.dataUrl} alt="QR Code" className="mx-auto my-4 h-56 w-56 rounded-2xl border border-slate-200 p-2" />
            <div className="break-all rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
              {qrModal.url}
            </div>
            <button
              onClick={() => window.print()}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white hover:bg-amber-600 cursor-pointer no-print"
            >
              <Printer className="h-4 w-4" /> In mã QR bàn này
            </button>
          </div>
        </div>
      )}

      {/* Add Table Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <form onSubmit={saveTable} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">Thêm bàn mới</h3>
              <button type="button" onClick={() => setEditing(null)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">Mã QR bàn</label>
                  <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    Tự động
                  </span>
                </div>
                <input
                  readOnly
                  value={editing.code || ''}
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-mono font-bold text-slate-600 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sức chứa</label>
                <input
                  type="number"
                  min={1}
                  value={editing.capacity ? editing.capacity : ''}
                  placeholder="4"
                  onChange={(e) => {
                    const clean = e.target.value.replace(/^0+(?=\d)/, '');
                    setEditing({ ...editing, capacity: clean === '' ? 0 : Number(clean) });
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên bàn</label>
              <input
                required
                value={editing.name || ''}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="Bàn 04"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Khu vực</label>
              <input
                value={editing.area || ''}
                onChange={(e) => setEditing({ ...editing, area: e.target.value })}
                placeholder="Tầng 1 - Trong nhà"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm cursor-pointer">
                Hủy
              </button>
              <button type="submit" className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white cursor-pointer">
                Lưu bàn
              </button>
            </div>
          </form>
        </div>
      )}

      <PrintBillModal
        open={Boolean(printState)}
        onClose={() => setPrintState(null)}
        defaultDocType={printState?.docType || 'invoice'}
        data={printState?.data || null}
      />
    </div>
  );
};
