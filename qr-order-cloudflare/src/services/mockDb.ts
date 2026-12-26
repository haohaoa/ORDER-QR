import type {
  Announcement,
  AuditLog,
  DocumentItem,
  MenuCategory,
  MenuItem,
  Order,
  StoreSettings,
  TableItem,
  TelegramSubscriber,
  User,
  Workflow,
} from '../types';

const STORAGE_KEY = 'orderqr_gas_mock_db_v3';

interface MockUserRecord extends User {
  password: string;
}

interface MockOtpRecord {
  email: string;
  code: string;
  expiresAt: string;
  verified: boolean;
}

interface MockDbState {
  users: MockUserRecord[];
  otps: MockOtpRecord[];
  sessions: { token: string; userId: string }[];
  tables: TableItem[];
  categories: MenuCategory[];
  menu: MenuItem[];
  workflows: Workflow[];
  orders: Order[];
  documents: DocumentItem[];
  announcements: Announcement[];
  auditLogs: AuditLog[];
  subscribers: TelegramSubscriber[];
  settings: StoreSettings;
  hasTelegramToken: boolean;
}

function nowIso(offsetMin = 0): string {
  return new Date(Date.now() + offsetMin * 60000).toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function seedState(): MockDbState {
  const wfDineIn: Workflow = {
    id: 'wf_dine_in',
    name: 'Quy trình Ăn tại bàn',
    orderType: 'dine_in',
    active: true,
    isDefault: true,
    steps: [
      { id: 'receive', name: 'Tiếp nhận đơn', order: 1, enabled: true, slaMinutes: 3, checklist: ['Xác nhận bàn/số khách', 'Kiểm tra ghi chú món'] },
      { id: 'kitchen', name: 'Bếp / Pha chế', order: 2, enabled: true, slaMinutes: 15, checklist: ['Chế biến đúng định lượng', 'Gắn topping đầy đủ', 'Kiểm tra trình bày'] },
      { id: 'serve', name: 'Phục vụ / Giao món', order: 3, enabled: true, slaMinutes: 5, checklist: ['Mang đúng bàn', 'Đủ dụng cụ ăn uống'] },
      { id: 'payment', name: 'Thanh toán / Thu ngân', order: 4, enabled: true, slaMinutes: 10, checklist: ['Đối chiếu hóa đơn', 'Thu tiền / xác nhận CK', 'Đóng bàn'] },
    ],
    updatedAt: nowIso(-120),
  };

  const wfTakeaway: Workflow = {
    id: 'wf_takeaway',
    name: 'Quy trình Mang đi / Giao hàng',
    orderType: 'takeaway',
    active: true,
    isDefault: false,
    steps: [
      { id: 'receive', name: 'Tiếp nhận đơn', order: 1, enabled: true, slaMinutes: 2, checklist: ['Xác nhận SĐT/mã đơn'] },
      { id: 'kitchen', name: 'Bếp / Pha chế', order: 2, enabled: true, slaMinutes: 12, checklist: ['Đóng gói giữ nhiệt', 'Kèm tương/đũa'] },
      { id: 'payment', name: 'Thu tiền & Bàn giao', order: 3, enabled: true, slaMinutes: 5, checklist: ['Giao đúng túi đơn', 'Xác nhận thanh toán'] },
    ],
    updatedAt: nowIso(-120),
  };

  const tables: TableItem[] = [
    { id: 'tbl_1', code: 'B01', name: 'Bàn 01', area: 'Tầng 1 - Trong nhà', capacity: 4, status: 'occupied', activeOrderId: 'ord_demo1', updatedAt: nowIso(-20) },
    { id: 'tbl_2', code: 'B02', name: 'Bàn 02', area: 'Tầng 1 - Trong nhà', capacity: 4, status: 'available', updatedAt: nowIso(-60) },
    { id: 'tbl_3', code: 'B03', name: 'Bàn 03', area: 'Tầng 1 - Trong nhà', capacity: 6, status: 'waiting_payment', activeOrderId: 'ord_demo2', updatedAt: nowIso(-8) },
    { id: 'tbl_4', code: 'S01', name: 'Sân vườn 01', area: 'Ngoài trời', capacity: 4, status: 'available', updatedAt: nowIso(-90) },
    { id: 'tbl_5', code: 'S02', name: 'Sân vườn 02', area: 'Ngoài trời', capacity: 2, status: 'available', updatedAt: nowIso(-90) },
    { id: 'tbl_6', code: 'VIP1', name: 'Phòng VIP 1', area: 'Tầng 2', capacity: 10, status: 'available', updatedAt: nowIso(-90) },
  ];

  const categories: MenuCategory[] = [
    { id: 'cat_main', name: 'Món chính', sortOrder: 1, description: 'Cơm, phở, bún nóng hổi', updatedAt: nowIso(-180) },
    { id: 'cat_drink', name: 'Đồ uống', sortOrder: 2, description: 'Trà, cà phê & nước ép', updatedAt: nowIso(-180) },
    { id: 'cat_starter', name: 'Khai vị', sortOrder: 3, description: 'Món nhẹ đầu bữa', updatedAt: nowIso(-180) },
    { id: 'cat_dessert', name: 'Tráng miệng', sortOrder: 4, description: 'Món ngọt sau bữa ăn', updatedAt: nowIso(-180) },
  ];

  const menu: MenuItem[] = [
    {
      id: 'm_1',
      name: 'Phở Bò Tái Nạm Đặc Biệt',
      category: 'Món chính',
      price: 68000,
      description: 'Nước dùng hầm xương 12 giờ, thịt bò tái mềm & nạm gầu béo thơm.',
      imageUrl: 'https://images.unsplash.com/photo-1582878826629-29b7ad1cdc43?w=600&q=80',
      images: [
        'https://images.unsplash.com/photo-1582878826629-29b7ad1cdc43?w=600&q=80',
        'https://images.unsplash.com/photo-1555126634-323283e090fa?w=600&q=80',
        'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=600&q=80',
      ],
      options: [
        { name: 'Kích cỡ', type: 'single', choices: [{ label: 'Thường', extraPrice: 0 }, { label: 'Tô lớn', extraPrice: 15000 }] },
        { name: 'Topping thêm', type: 'multi', choices: [{ label: 'Trứng chần', extraPrice: 8000 }, { label: 'Quẩy giòn', extraPrice: 10000 }, { label: 'Thêm thịt bò', extraPrice: 20000 }] },
      ],
      available: true,
      featured: true,
      updatedAt: nowIso(-180),
    },
    {
      id: 'm_2',
      name: 'Cơm Tấm Sườn Bì Chả',
      category: 'Món chính',
      price: 58000,
      description: 'Sườn nướng than hoa mật ong, bì thính, chả trứng hấp & mỡ hành.',
      imageUrl: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?w=600&q=80',
      options: [
        { name: 'Topping thêm', type: 'multi', choices: [{ label: 'Ốp la', extraPrice: 8000 }, { label: 'Thêm sườn', extraPrice: 25000 }] },
      ],
      available: true,
      featured: true,
      updatedAt: nowIso(-180),
    },
    {
      id: 'm_3',
      name: 'Bún Chả Hà Nội',
      category: 'Món chính',
      price: 62000,
      description: 'Chả miếng và chả viên nướng than, nước mắm chua ngọt đu đủ xanh.',
      imageUrl: 'https://images.unsplash.com/photo-1555126634-323283e090fa?w=600&q=80',
      options: [
        { name: 'Topping thêm', type: 'multi', choices: [{ label: 'Nem cua bể', extraPrice: 22000 }] },
      ],
      available: true,
      featured: false,
      updatedAt: nowIso(-180),
    },
    {
      id: 'm_4',
      name: 'Trà Đào Cam Sả',
      category: 'Đồ uống',
      price: 39000,
      description: 'Trà ô long thanh mát kết hợp đào ngâm giòn, cam vàng và sả tươi.',
      imageUrl: 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?w=600&q=80',
      images: [
        'https://images.unsplash.com/photo-1556679343-c7306c1976bc?w=600&q=80',
        'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=600&q=80',
      ],
      options: [
        { name: 'Mức đường', type: 'single', choices: [{ label: '100% đường', extraPrice: 0 }, { label: '70% đường', extraPrice: 0 }, { label: '50% đường', extraPrice: 0 }] },
        { name: 'Size', type: 'single', choices: [{ label: 'Size M', extraPrice: 0 }, { label: 'Size L', extraPrice: 10000 }] },
      ],
      available: true,
      featured: true,
      updatedAt: nowIso(-180),
    },
    {
      id: 'm_5',
      name: 'Cà Phê Muối Huế',
      category: 'Đồ uống',
      price: 35000,
      description: 'Robusta rang đậm kết hợp lớp kem muối béo mặn hài hòa.',
      imageUrl: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=600&q=80',
      options: [
        { name: 'Đá / Nóng', type: 'single', choices: [{ label: 'Uống đá', extraPrice: 0 }, { label: 'Uống nóng', extraPrice: 0 }] },
      ],
      available: true,
      featured: false,
      updatedAt: nowIso(-180),
    },
    {
      id: 'm_6',
      name: 'Gỏi Cuốn Tôm Thịt (3 cuốn)',
      category: 'Khai vị',
      price: 42000,
      description: 'Tôm sú tươi, thịt ba chỉ luộc, rau sống cuốn chặt kèm tương đậu.',
      imageUrl: 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=600&q=80',
      options: [],
      available: true,
      featured: false,
      updatedAt: nowIso(-180),
    },
    {
      id: 'm_7',
      name: 'Bánh Flan Caramel',
      category: 'Tráng miệng',
      price: 25000,
      description: 'Mềm mịn béo thơm vị sữa tươi và lớp caramel đắng nhẹ.',
      imageUrl: 'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=600&q=80',
      options: [],
      available: false,
      featured: false,
      updatedAt: nowIso(-30),
    },
  ];

  const orders: Order[] = [
    {
      id: 'ord_demo1',
      orderCode: 'ORD-1220-1042',
      tableId: 'tbl_1',
      tableName: 'Bàn 01',
      orderType: 'dine_in',
      guestName: 'Anh Minh',
      note: 'Ít hành, 1 ly không đá',
      items: [
        { menuItemId: 'm_1', name: 'Phở Bò Tái Nạm Đặc Biệt', unitPrice: 76000, quantity: 2, selectedOptions: ['Thường', 'Trứng chần'] },
        { menuItemId: 'm_4', name: 'Trà Đào Cam Sả', unitPrice: 49000, quantity: 2, selectedOptions: ['70% đường', 'Size L'] },
      ],
      subtotal: 250000,
      discount: 0,
      total: 250000,
      status: 'processing',
      paymentStatus: 'unpaid',
      paymentMethod: '',
      currentStepId: 'kitchen',
      stepHistory: [
        { stepId: 'receive', action: 'created', by: 'Khách QR', at: nowIso(-21), note: 'Ít hành, 1 ly không đá' },
        { stepId: 'receive', nextStepId: 'kitchen', action: 'advanced', by: 'Phục vụ Lan', at: nowIso(-19), note: 'Đã xác nhận bàn' },
      ],
      checklist: { 'receive:0': true, 'receive:1': true, 'kitchen:0': true },
      issues: [],
      workflowId: 'wf_dine_in',
      createdBy: 'guest_qr',
      createdAt: nowIso(-21),
      updatedAt: nowIso(-19),
    },
    {
      id: 'ord_demo2',
      orderCode: 'ORD-1220-1038',
      tableId: 'tbl_3',
      tableName: 'Bàn 03',
      orderType: 'dine_in',
      guestName: 'Chị Thảo',
      note: 'Xuất hóa đơn VAT giúp quán',
      items: [
        { menuItemId: 'm_2', name: 'Cơm Tấm Sườn Bì Chả', unitPrice: 66000, quantity: 2, selectedOptions: ['Ốp la'] },
        { menuItemId: 'm_6', name: 'Gỏi Cuốn Tôm Thịt (3 cuốn)', unitPrice: 42000, quantity: 1 },
        { menuItemId: 'm_5', name: 'Cà Phê Muối Huế', unitPrice: 35000, quantity: 2 },
      ],
      subtotal: 244000,
      discount: 0,
      total: 244000,
      status: 'processing',
      paymentStatus: 'unpaid',
      paymentMethod: '',
      currentStepId: 'payment',
      stepHistory: [
        { stepId: 'receive', action: 'created', by: 'Khách QR', at: nowIso(-45) },
        { stepId: 'receive', nextStepId: 'kitchen', action: 'advanced', by: 'Phục vụ Lan', at: nowIso(-43) },
        { stepId: 'kitchen', nextStepId: 'serve', action: 'advanced', by: 'Bếp trưởng Hùng', at: nowIso(-28) },
        { stepId: 'serve', nextStepId: 'payment', action: 'advanced', by: 'Phục vụ Lan', at: nowIso(-8) },
      ],
      checklist: { 'receive:0': true, 'kitchen:0': true, 'kitchen:1': true, 'serve:0': true },
      issues: [],
      workflowId: 'wf_dine_in',
      createdBy: 'guest_qr',
      createdAt: nowIso(-45),
      updatedAt: nowIso(-8),
    },
    {
      id: 'ord_demo3',
      orderCode: 'ORD-1220-1015',
      tableId: '',
      tableName: 'Mang đi',
      orderType: 'takeaway',
      guestName: 'Khách Grab #491',
      note: 'Đóng gói riêng nước dùng',
      items: [
        { menuItemId: 'm_3', name: 'Bún Chả Hà Nội', unitPrice: 62000, quantity: 3 },
        { menuItemId: 'm_4', name: 'Trà Đào Cam Sả', unitPrice: 39000, quantity: 3 },
      ],
      subtotal: 303000,
      discount: 15000,
      total: 288000,
      status: 'completed',
      paymentStatus: 'paid',
      paymentMethod: 'transfer',
      currentStepId: 'completed',
      stepHistory: [
        { stepId: 'receive', action: 'created', by: 'Thu ngân Vy', at: nowIso(-95) },
        { stepId: 'receive', nextStepId: 'kitchen', action: 'advanced', by: 'Thu ngân Vy', at: nowIso(-94) },
        { stepId: 'kitchen', nextStepId: 'payment', action: 'advanced', by: 'Bếp trưởng Hùng', at: nowIso(-80) },
        { stepId: 'payment', nextStepId: 'completed', action: 'completed', by: 'Thu ngân Vy', at: nowIso(-75) },
      ],
      checklist: {},
      issues: [],
      workflowId: 'wf_takeaway',
      createdBy: 'cashier@orderqr.local',
      createdAt: nowIso(-95),
      updatedAt: nowIso(-75),
    },
  ];

  const users: MockUserRecord[] = [
    {
      id: 'usr_admin',
      email: 'admin@orderqr.local',
      fullName: 'Quản trị viên Hệ thống',
      department: 'Ban Quản lý',
      password: 'Admin@123',
      status: 'active',
      rolePreset: 'manager',
      permissions: { steps: ['receive', 'kitchen', 'serve', 'payment'], manageGeneral: true, adminAccounts: true },
      createdAt: nowIso(-5000),
      updatedAt: nowIso(-500),
    },
    {
      id: 'usr_kitchen',
      email: 'bep@orderqr.local',
      fullName: 'Bếp trưởng Hùng',
      department: 'Bếp nóng - Ca sáng',
      password: 'Admin@123',
      status: 'active',
      rolePreset: 'kitchen',
      permissions: { steps: ['kitchen'], manageGeneral: false, adminAccounts: false },
      createdAt: nowIso(-4000),
      updatedAt: nowIso(-300),
    },
    {
      id: 'usr_cashier',
      email: 'thungan@orderqr.local',
      fullName: 'Thu ngân Vy',
      department: 'Quầy thu ngân',
      password: 'Admin@123',
      status: 'active',
      rolePreset: 'cashier',
      permissions: { steps: ['receive', 'payment'], manageGeneral: false, adminAccounts: false },
      createdAt: nowIso(-3500),
      updatedAt: nowIso(-300),
    },
    {
      id: 'usr_pending',
      email: 'nhanvienmoi@orderqr.local',
      fullName: 'Nguyễn Minh An',
      department: 'Phục vụ - Ca tối',
      password: 'Admin@123',
      status: 'pending',
      rolePreset: 'custom',
      permissions: { steps: [], manageGeneral: false, adminAccounts: false },
      createdAt: nowIso(-40),
      updatedAt: nowIso(-40),
    },
  ];

  return {
    users,
    otps: [],
    sessions: [],
    tables,
    categories,
    menu,
    workflows: [wfDineIn, wfTakeaway],
    orders,
    documents: [
      {
        id: 'doc_1',
        title: 'Quy chuẩn vệ sinh an toàn thực phẩm 2026',
        category: 'Chính sách',
        url: 'https://drive.google.com',
        description: 'Hướng dẫn kiểm tra nhiệt độ tủ đông, quy trình sơ chế và bảo quản thực phẩm trong ca.',
        uploadedBy: 'Quản trị viên Hệ thống',
        createdAt: nowIso(-2000),
        updatedAt: nowIso(-2000),
      },
      {
        id: 'doc_2',
        title: 'Công thức định lượng đồ uống quầy Bar',
        category: 'SOP Pha chế',
        url: 'https://drive.google.com',
        description: 'Tỉ lệ trà, đường, đá và cách đánh kem muối tiêu chuẩn cho từng size ly M/L.',
        uploadedBy: 'Quản trị viên Hệ thống',
        createdAt: nowIso(-1500),
        updatedAt: nowIso(-1500),
      },
    ],
    announcements: [
      {
        id: 'ann_1',
        title: 'Tạm hết Bánh Flan Caramel trong ca tối',
        content: 'Nhờ các bạn phục vụ tư vấn khách chuyển sang các món đồ uống hoặc gọi thêm Gỏi cuốn. Bếp sẽ bổ sung vào 10:00 sáng mai.',
        level: 'warning',
        pinned: true,
        authorName: 'Bếp trưởng Hùng',
        createdAt: nowIso(-35),
        updatedAt: nowIso(-35),
      },
      {
        id: 'ann_2',
        title: 'Ưu đãi combo trưa 11h00 - 13h30',
        content: 'Giảm 15.000₫ cho khách gọi 1 món chính + 1 đồ uống bất kỳ trong khung giờ trưa từ Thứ 2 đến Thứ 6.',
        level: 'promo',
        pinned: false,
        authorName: 'Quản trị viên Hệ thống',
        createdAt: nowIso(-300),
        updatedAt: nowIso(-300),
      },
    ],
    auditLogs: [
      {
        id: 'log_1',
        timestamp: nowIso(-21),
        actorEmail: 'guest_qr',
        actorName: 'Khách QR',
        eventType: 'ORDER_CREATE',
        targetType: 'order',
        targetId: 'ord_demo1',
        summary: 'Tạo đơn ORD-1220-1042 (Bàn 01)',
        detailJson: '{}',
      },
      {
        id: 'log_2',
        timestamp: nowIso(-19),
        actorEmail: 'admin@orderqr.local',
        actorName: 'Phục vụ Lan',
        eventType: 'ORDER_STEP_ADVANCE',
        targetType: 'order',
        targetId: 'ord_demo1',
        summary: 'Chuyển bước đơn ORD-1220-1042 → kitchen',
        detailJson: '{}',
      },
      {
        id: 'log_3',
        timestamp: nowIso(-8),
        actorEmail: 'admin@orderqr.local',
        actorName: 'Phục vụ Lan',
        eventType: 'ORDER_STEP_ADVANCE',
        targetType: 'order',
        targetId: 'ord_demo2',
        summary: 'Chuyển bước đơn ORD-1220-1038 → payment',
        detailJson: '{}',
      },
    ],
    subscribers: [
      {
        chatId: '100293847',
        username: 'orderqr_manager',
        firstName: 'Quản lý',
        lastName: 'Ca sáng',
        status: 'approved',
        notifyNewOrder: true,
        notifyStep: true,
        notifyIssue: true,
        notifyReport: true,
        createdAt: nowIso(-800),
        updatedAt: nowIso(-800),
      },
      {
        chatId: '200918273',
        username: 'minh_bep',
        firstName: 'Minh',
        lastName: 'Phụ bếp',
        status: 'pending',
        notifyNewOrder: true,
        notifyStep: false,
        notifyIssue: true,
        notifyReport: false,
        createdAt: nowIso(-12),
        updatedAt: nowIso(-12),
      },
    ],
    settings: {
      storeName: 'OrderQR Bistro',
      tagline: 'Gọi món nhanh bằng mã QR — Vận hành mượt trên Google Sheets',
      currency: 'VND',
      holidays: [],
      dailyReportHour: 22,
      slaCheckMinutes: 15,
      telegramBotUsername: 'OrderQR_DemoBot',
      skipEmptyReports: true,
      bankCode: 'MB',
      bankAccountNo: '0987654321',
      bankAccountName: 'NGUYEN VAN A',
    },
    hasTelegramToken: false,
  };
}

function loadDb(): MockDbState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const initial = seedState();
  saveDb(initial);
  return initial;
}

function saveDb(db: MockDbState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function sanitizeUser(u: MockUserRecord): User {
  const { password: _p, ...rest } = u;
  return rest;
}

function addAudit(db: MockDbState, actor: { email: string; fullName: string }, eventType: string, targetType: string, targetId: string, summary: string, detail: unknown = {}) {
  db.auditLogs.push({
    id: makeId('log'),
    timestamp: nowIso(),
    actorEmail: actor.email,
    actorName: actor.fullName,
    eventType,
    targetType,
    targetId,
    summary,
    detailJson: JSON.stringify(detail),
  });
}

export async function mockApiCall(action: string, payload: Record<string, any> = {}, token = ''): Promise<any> {
  // Small delay for realistic sync indicator
  await new Promise((r) => setTimeout(r, 120));
  const db = loadDb();
  const sess = token ? db.sessions.find((s) => s.token === token) : undefined;
  const userRec = sess ? db.users.find((u) => u.id === sess.userId) : undefined;

  switch (action) {
    case 'ping':
      return { ok: true, serverTime: nowIso(), mode: 'local' };

    case 'checkOrdersVersion': {
      const latest = [...db.orders].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0];
      const version = `${db.orders.length}_${latest?.updatedAt || ''}`;
      return {
        ok: true,
        version,
        eventType: latest ? 'update' : 'init',
        message: latest ? `Cập nhật đơn ${latest.orderCode} (${latest.tableName})` : '',
      };
    }

    case 'getPublicData': {
      return {
        ok: true,
        categories: db.categories,
        menu: db.menu,
        tables: db.tables,
        settings: db.settings,
        announcements: db.announcements.filter((a) => a.pinned),
      };
    }

    case 'getTableOrders': {
      const code = String(payload.tableCode || '').trim();
      const codeLower = code.toLowerCase();
      const matchedTable = code
        ? db.tables.find(
            (t) =>
              t.code.trim().toLowerCase() === codeLower ||
              t.id.trim().toLowerCase() === codeLower ||
              t.name.trim().toLowerCase() === codeLower
          )
        : undefined;
      // Bàn đang ở trạng thái TRỐNG -> khách mới không thấy bất kỳ lịch sử nào của khách cũ
      if (matchedTable && matchedTable.status === 'available') {
        return { ok: true, tableOrders: [], workflows: db.workflows };
      }
      const tableOrders = code
        ? db.orders
            .filter((o) => {
              if (o.status === 'cancelled') return false;
              if (o.status === 'completed' && o.paymentStatus === 'paid') return false;
              const oTid = String(o.tableId || '').trim().toLowerCase();
              const oTname = String(o.tableName || '').trim().toLowerCase();
              if (oTid === codeLower || oTname === codeLower || oTname === `bàn ${codeLower}`) return true;
              if (matchedTable) {
                if (oTid === matchedTable.id.trim().toLowerCase()) return true;
                if (oTname === matchedTable.name.trim().toLowerCase()) return true;
              }
              return false;
            })
            .slice(-15)
            .reverse()
        : [];
      return {
        ok: true,
        tableOrders,
        workflows: db.workflows,
      };
    }

    case 'authSendOtp': {
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) return { ok: false, error: 'Email không hợp lệ.' };
      const code = String(Math.floor(100000 + Math.random() * 900000));
      db.otps.push({ email, code, expiresAt: nowIso(10), verified: false });
      saveDb(db);
      return { ok: true, message: `Đã gửi mã OTP tới ${email} (Local dev OTP: ${code})`, devOtp: code };
    }

    case 'authRegister':
      return { ok: false, error: 'Tài khoản nhân viên chỉ do Chủ quán tạo trong trang Quản lý tài khoản.' };

    case 'authLogin': {
      const email = String(payload.email || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const found = db.users.find((u) => u.email.toLowerCase() === email);
      if (!found || found.password !== password) return { ok: false, error: 'Email hoặc mật khẩu không chính xác.' };
      if (found.status === 'pending') return { ok: false, error: 'Tài khoản đang chờ Admin kích hoạt.' };
      if (found.status === 'locked') return { ok: false, error: 'Tài khoản đã bị khóa.' };
      const newToken = makeId('tok') + makeId('x');
      db.sessions.push({ token: newToken, userId: found.id });
      addAudit(db, found, 'USER_LOGIN', 'user', found.id, 'Đăng nhập hệ thống');
      saveDb(db);
      return { ok: true, token: newToken, user: sanitizeUser(found) };
    }

    case 'authLoginByTelegramToken': {
      const tgTok = String(payload.tgLogin || '').trim();
      const userId = localStorage.getItem(`orderqr_tg_login_${tgTok}`);
      const found = db.users.find((u) => u.id === userId);
      if (!found) return { ok: false, error: 'Link đăng nhập không hợp lệ hoặc đã đổi link mới.' };
      if (found.status !== 'active') return { ok: false, error: 'Tài khoản đã bị khóa hoặc chưa duyệt.' };
      const newToken = makeId('tok') + makeId('x');
      db.sessions.push({ token: newToken, userId: found.id });
      saveDb(db);
      return { ok: true, token: newToken, user: sanitizeUser(found) };
    }

    case 'authLogout':
      db.sessions = db.sessions.filter((s) => s.token !== token);
      saveDb(db);
      return { ok: true };

    case 'authMe':
      if (!userRec) return { ok: false, error: 'Phiên đăng nhập đã hết hạn.', code: 'UNAUTHORIZED' };
      return { ok: true, user: sanitizeUser(userRec) };

    case 'createGuestOrder':
    case 'createOrder': {
      const isGuest = action === 'createGuestOrder';
      if (!isGuest && !userRec) return { ok: false, error: 'Vui lòng đăng nhập.' };
      const orderType = payload.orderType || 'dine_in';
      const wf = db.workflows.find((w) => w.orderType === orderType && w.active) || db.workflows[0];
      const enabledSteps = (wf?.steps || []).filter((s) => s.enabled).sort((a, b) => a.order - b.order);
      const firstStepId = enabledSteps[0]?.id || 'receive';
      const items = payload.items || [];
      if (!items.length) return { ok: false, error: 'Giỏ hàng đang trống.' };
      const subtotal = items.reduce((s: number, it: any) => s + Number(it.unitPrice || it.price || 0) * Number(it.quantity || 1), 0);
      const discount = Number(payload.discount || 0);
      const total = Math.max(0, subtotal - discount);
      const now = nowIso();
      const order: Order = {
        id: makeId('ord'),
        orderCode: `ORD-${new Date().toISOString().slice(5, 10).replace('-', '')}-${Math.floor(1000 + Math.random() * 9000)}`,
        tableId: payload.tableId || '',
        tableName: payload.tableName || (orderType === 'takeaway' ? 'Mang đi' : 'Tại bàn'),
        orderType,
        guestName: payload.guestName || (isGuest ? 'Khách QR' : userRec?.fullName || 'Khách'),
        note: payload.note || '',
        items,
        subtotal,
        discount,
        total,
        status: 'processing',
        paymentStatus: 'unpaid',
        paymentMethod: '',
        currentStepId: firstStepId,
        stepHistory: [{ stepId: firstStepId, action: 'created', by: isGuest ? 'Khách QR' : userRec?.fullName || 'System', at: now, note: payload.note || '' }],
        checklist: {},
        issues: [],
        workflowId: wf?.id || '',
        createdBy: isGuest ? 'guest_qr' : userRec?.email || 'system',
        createdAt: now,
        updatedAt: now,
      };
      db.orders.push(order);
      if (order.tableId) {
        const tbl = db.tables.find((t) => t.id === order.tableId);
        if (tbl) {
          tbl.status = 'occupied';
          tbl.activeOrderId = order.id;
          tbl.updatedAt = now;
        }
      }
      addAudit(db, userRec || { email: 'guest_qr', fullName: order.guestName }, 'ORDER_CREATE', 'order', order.id, `Tạo đơn ${order.orderCode} (${order.tableName})`, { total });
      saveDb(db);
      return { ok: true, order };
    }
  }

  if (!userRec) return { ok: false, error: 'Vui lòng đăng nhập.', code: 'UNAUTHORIZED' };
  const perms = userRec.permissions;
  const hasStep = (stepId: string) => perms.manageGeneral || perms.steps.includes(stepId);
  const requireGeneral = () => {
    if (!perms.manageGeneral) return { ok: false, error: 'Bạn không có quyền Quản lý chung.' };
    return null;
  };

  switch (action) {
    case 'loadInitialData':
      return {
        ok: true,
        user: sanitizeUser(userRec),
        settings: db.settings,
        tables: db.tables,
        categories: db.categories,
        menu: db.menu,
        workflows: db.workflows,
        orders: db.orders,
        announcements: db.announcements,
        syncedAt: nowIso(),
      };

    case 'loadTabData': {
      const tab = payload.tab || 'dashboard';
      return {
        ok: true,
        tab,
        syncedAt: nowIso(),
        orders: db.orders,
        tables: db.tables,
        categories: db.categories,
        menu: db.menu,
        workflows: db.workflows,
        documents: db.documents,
        announcements: db.announcements,
        auditLogs: [...db.auditLogs].reverse(),
        users: perms.adminAccounts ? db.users.map(sanitizeUser) : [],
        subscribers: perms.manageGeneral ? db.subscribers : [],
        settings: db.settings,
        hasToken: db.hasTelegramToken,
      };
    }

    case 'approveAllPendingOrders': {
      const activeWfs = db.workflows.filter((w) => w.active);
      const primary = activeWfs.find((w) => w.isDefault) || activeWfs[0];
      const enabled = (primary?.steps || []).filter((s) => s.enabled);
      const leanMode = !enabled.some((s) => s.id === 'receive') && enabled.some((s) => s.id === 'kitchen');
      const targetStep = leanMode ? 'kitchen' : 'receive';
      if (!hasStep(targetStep)) return { ok: false, error: 'Bạn không có quyền duyệt đơn hàng.' };

      const tableId = String(payload.tableId || '').trim();
      const tbl = tableId ? db.tables.find((t) => t.id === tableId) : undefined;
      const now = nowIso();
      let count = 0;
      db.orders.forEach((o) => {
        if (o.status !== 'processing' || o.currentStepId !== targetStep) return;
        if (tableId && o.tableId !== tableId && !(tbl && o.tableName.toLowerCase() === tbl.name.toLowerCase())) return;
        const wf = db.workflows.find((w) => w.id === o.workflowId) || db.workflows[0];
        const steps = (wf?.steps || []).filter((s) => s.enabled).sort((a, b) => a.order - b.order);
        const idx = steps.findIndex((s) => s.id === o.currentStepId);
        const isLast = idx === -1 || idx >= steps.length - 1;
        const nextStepId = isLast ? 'completed' : steps[idx + 1].id;
        o.stepHistory.push({ stepId: o.currentStepId, nextStepId, action: isLast ? 'completed' : 'advanced', by: userRec.fullName, at: now, note: leanMode ? 'Bếp xác nhận hàng loạt' : 'Duyệt hàng loạt' });
        o.currentStepId = nextStepId;
        o.status = isLast ? 'completed' : 'processing';
        o.updatedAt = now;
        count++;
      });
      if (count > 0) {
        addAudit(db, userRec, 'ORDER_BULK_APPROVE', 'order', tableId || 'ALL', `Duyệt hàng loạt ${count} đơn`);
        saveDb(db);
      }
      return { ok: true, approvedCount: count };
    }

    case 'advanceOrderStep': {
      const ord = db.orders.find((o) => o.id === payload.orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      if (payload.updatedAt && ord.updatedAt !== payload.updatedAt) return { ok: false, error: 'Đơn hàng đã được cập nhật bởi người khác.', code: 'CONFLICT' };
      if (!hasStep(ord.currentStepId)) return { ok: false, error: `Bạn không có quyền xử lý bước "${ord.currentStepId}".` };
      const wf = db.workflows.find((w) => w.id === ord.workflowId);
      const steps = (wf?.steps || []).filter((s) => s.enabled).sort((a, b) => a.order - b.order);
      const idx = steps.findIndex((s) => s.id === ord.currentStepId);
      const isLast = idx === -1 || idx >= steps.length - 1;
      const nextStepId = isLast ? 'completed' : steps[idx + 1].id;
      const now = nowIso();
      ord.stepHistory.push({ stepId: ord.currentStepId, nextStepId, action: isLast ? 'completed' : 'advanced', by: userRec.fullName, at: now, note: payload.note || '' });
      ord.currentStepId = nextStepId;
      ord.status = isLast ? 'completed' : 'processing';
      ord.updatedAt = now;
      if (ord.tableId) {
        const tbl = db.tables.find((t) => t.id === ord.tableId);
        if (tbl) {
          if (isLast) { tbl.status = 'available'; tbl.activeOrderId = ''; }
          else if (nextStepId === 'payment') { tbl.status = 'waiting_payment'; }
          tbl.updatedAt = now;
        }
      }
      addAudit(db, userRec, 'ORDER_STEP_ADVANCE', 'order', ord.id, `${isLast ? 'Hoàn tất' : 'Chuyển bước'} đơn ${ord.orderCode} → ${nextStepId}`);
      saveDb(db);
      return { ok: true, order: ord };
    }

    case 'returnOrderStep': {
      const reason = String(payload.reason || '').trim();
      if (!reason) return { ok: false, error: 'Bắt buộc nhập lý do trả lại bước trước.' };
      const ord = db.orders.find((o) => o.id === payload.orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      if (!hasStep(ord.currentStepId)) return { ok: false, error: 'Bạn không có quyền trả lại bước này.' };
      const wf = db.workflows.find((w) => w.id === ord.workflowId);
      const steps = (wf?.steps || []).filter((s) => s.enabled).sort((a, b) => a.order - b.order);
      const idx = steps.findIndex((s) => s.id === ord.currentStepId);
      if (idx <= 0) return { ok: false, error: 'Đang ở bước đầu tiên.' };
      const prevStepId = steps[idx - 1].id;
      const now = nowIso();
      ord.stepHistory.push({ stepId: ord.currentStepId, nextStepId: prevStepId, action: 'returned', by: userRec.fullName, at: now, note: reason });
      ord.currentStepId = prevStepId;
      ord.status = 'processing';
      ord.updatedAt = now;
      addAudit(db, userRec, 'ORDER_STEP_RETURN', 'order', ord.id, `Trả lại đơn ${ord.orderCode} về bước ${prevStepId}: ${reason}`);
      saveDb(db);
      return { ok: true, order: ord };
    }

    case 'reportOrderIssue': {
      const ord = db.orders.find((o) => o.id === payload.orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      const now = nowIso();
      const issue = { id: makeId('iss'), stepId: ord.currentStepId, type: payload.type || 'out_of_stock', message: String(payload.message || ''), by: userRec.fullName, at: now };
      ord.issues.push(issue);
      ord.updatedAt = now;
      addAudit(db, userRec, 'ORDER_ISSUE', 'order', ord.id, `Báo cáo sự cố đơn ${ord.orderCode}: ${issue.message}`);
      saveDb(db);
      return { ok: true, order: ord };
    }

    case 'updateOrderChecklist': {
      const ord = db.orders.find((o) => o.id === payload.orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      ord.checklist[payload.key] = !!payload.checked;
      ord.updatedAt = nowIso();
      saveDb(db);
      return { ok: true, order: ord };
    }

    case 'guestCallStaff': {
      const type = String(payload.type || 'support') === 'bill' ? 'bill' : 'support';
      const tableName = String(payload.tableName || 'Khách QR');
      const key = `orderqr_call_cd_${String(payload.tableId || tableName)}_${type}`;
      const last = Number(localStorage.getItem(key) || '0');
      const elapsed = Math.floor((Date.now() - last) / 1000);
      if (last && elapsed < 60) {
        return {
          ok: false,
          cooldownLeft: 60 - elapsed,
          error: `Vui lòng đợi ${60 - elapsed} giây nữa để gửi lại yêu cầu.`,
        };
      }
      localStorage.setItem(key, String(Date.now()));
      return { ok: true, cooldownLeft: 60, sent: 1 };
    }

    case 'cancelGuestOrderItem': {
      const orderId = String(payload.orderId || '');
      const itemIndex = Number(payload.itemIndex);
      const ord = db.orders.find((o) => o.id === orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      if (ord.status !== 'processing') return { ok: false, error: 'Đơn hàng này không thể hủy món nữa.' };
      const wf =
        db.workflows.find((w) => w.id === ord.workflowId) ||
        db.workflows.find((w) => w.active && w.orderType === ord.orderType) ||
        db.workflows.find((w) => w.active);
      const enabledSteps = wf
        ? [...wf.steps].filter((s) => s.enabled).sort((a, b) => a.order - b.order)
        : [];
      const approvalStepId = enabledSteps[0]?.id || 'receive';
      if (ord.currentStepId !== approvalStepId) {
        return { ok: false, error: 'Món này đã được duyệt, không thể tự hủy. Vui lòng gọi nhân viên hỗ trợ.' };
      }
      if (isNaN(itemIndex) || itemIndex < 0 || itemIndex >= ord.items.length) {
        return { ok: false, error: 'Không tìm thấy món trong đơn hàng.' };
      }
      const removed = ord.items[itemIndex];
      const remaining = ord.items.filter((_, idx) => idx !== itemIndex);
      const now = nowIso();
      if (remaining.length === 0) {
        ord.status = 'cancelled';
        ord.currentStepId = 'cancelled';
        ord.subtotal = 0;
        ord.total = 0;
        ord.items = [];
        ord.updatedAt = now;
        ord.issues.push({
          id: makeId('iss'),
          stepId: approvalStepId,
          type: 'other',
          message: `Khách tự hủy món cuối cùng (chưa duyệt): ${removed.name}`,
          by: ord.guestName || 'Khách QR',
          at: now,
        });
        if (ord.tableId) {
          const hasOther = db.orders.some(
            (o) => o.tableId === ord.tableId && o.id !== ord.id && o.status === 'processing'
          );
          if (!hasOther) {
            const tbl = db.tables.find((t) => t.id === ord.tableId);
            if (tbl) { tbl.status = 'available'; tbl.activeOrderId = ''; tbl.updatedAt = now; }
          }
        }
        saveDb(db);
        return { ok: true, cancelled: true, orderId: ord.id };
      }
      ord.items = remaining;
      ord.subtotal = remaining.reduce((s, it) => s + Number(it.unitPrice || 0) * Number(it.quantity || 1), 0);
      ord.total = Math.max(0, ord.subtotal - Number(ord.discount || 0));
      ord.updatedAt = now;
      saveDb(db);
      return {
        ok: true,
        cancelled: false,
        orderId: ord.id,
        subtotal: ord.subtotal,
        total: ord.total,
        items: ord.items,
        updatedAt: now,
      };
    }

    case 'updateOrderItems': {
      if (!hasStep('receive') && !hasStep('kitchen') && !hasStep('payment')) return { ok: false, error: 'Bạn không có quyền sửa/hủy món.' };
      const ord = db.orders.find((o) => o.id === payload.orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      const items = payload.items || [];
      const subtotal = items.reduce((s: number, it: any) => s + Number(it.unitPrice || it.price || 0) * Number(it.quantity || 1), 0);
      const discount = payload.discount !== undefined ? Number(payload.discount || 0) : ord.discount;
      ord.items = items;
      ord.subtotal = subtotal;
      ord.discount = discount;
      ord.total = Math.max(0, subtotal - discount);
      if (payload.note !== undefined) ord.note = String(payload.note);
      ord.updatedAt = nowIso();
      addAudit(db, userRec, 'ORDER_ITEMS_UPDATE', 'order', ord.id, `Chỉnh sửa / hủy món đơn ${ord.orderCode} (Tổng: ${ord.total}₫)`);
      saveDb(db);
      return { ok: true, order: ord };
    }

    case 'cancelOrder': {
      if (!hasStep('receive') && !hasStep('kitchen') && !hasStep('payment')) return { ok: false, error: 'Bạn không có quyền hủy đơn.' };
      const reason = String(payload.reason || '').trim();
      if (!reason) return { ok: false, error: 'Bắt buộc nhập lý do hủy đơn.' };
      const ord = db.orders.find((o) => o.id === payload.orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      const now = nowIso();
      ord.issues.push({ id: makeId('iss'), stepId: ord.currentStepId, type: 'other', message: `Hủy đơn: ${reason}`, by: userRec.fullName, at: now });
      ord.status = 'cancelled';
      ord.currentStepId = 'cancelled';
      ord.updatedAt = now;
      if (ord.tableId) {
        const tbl = db.tables.find((t) => t.id === ord.tableId);
        if (tbl) { tbl.status = 'available'; tbl.activeOrderId = ''; tbl.updatedAt = now; }
      }
      addAudit(db, userRec, 'ORDER_CANCEL', 'order', ord.id, `Hủy đơn ${ord.orderCode}: ${reason}`);
      saveDb(db);
      return { ok: true, order: ord };
    }

    case 'updateOrderPayment': {
      if (!hasStep('payment')) return { ok: false, error: 'Bạn không có quyền Thu ngân/Thanh toán.' };
      const ord = db.orders.find((o) => o.id === payload.orderId);
      if (!ord) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
      ord.paymentStatus = payload.paymentStatus || 'paid';
      ord.paymentMethod = payload.paymentMethod || 'cash';
      ord.updatedAt = nowIso();
      addAudit(db, userRec, 'PAYMENT_UPDATE', 'order', ord.id, `Thanh toán đơn ${ord.orderCode}: ${ord.paymentStatus} (${ord.paymentMethod})`);
      saveDb(db);
      return { ok: true, order: ord };
    }

    case 'settleTable': {
      const activeWfs = db.workflows.filter((w) => w.active);
      const primary = activeWfs.find((w) => w.isDefault) || activeWfs[0];
      const enabled = (primary?.steps || []).filter((s) => s.enabled);
      const leanMode = !enabled.some((s) => s.id === 'receive') && enabled.some((s) => s.id === 'kitchen');
      if (!hasStep('payment') && !hasStep('receive') && !(leanMode && hasStep('kitchen'))) {
        return { ok: false, error: 'Bạn không có quyền thanh toán / đóng bàn.' };
      }
      const tbl = db.tables.find((t) => t.id === payload.tableId);
      if (!tbl) return { ok: false, error: 'Không tìm thấy bàn.' };
      const method = payload.paymentMethod || 'cash';
      const now = nowIso();
      let settledCount = 0;
      let totalAmount = 0;
      db.orders.forEach((o) => {
        const sameTable = o.tableId === tbl.id || o.tableName.toLowerCase() === tbl.name.toLowerCase();
        const isActive = o.status !== 'cancelled' && (o.status !== 'completed' || o.paymentStatus !== 'paid');
        if (sameTable && isActive) {
          o.status = 'completed';
          o.currentStepId = 'completed';
          o.paymentStatus = 'paid';
          o.paymentMethod = method;
          o.updatedAt = now;
          o.stepHistory.push({ stepId: 'payment', nextStepId: 'completed', action: 'completed', by: userRec.fullName, at: now, note: `Thanh toán & đóng bàn (${method})` });
          settledCount++;
          totalAmount += o.total;
        }
      });
      tbl.status = 'available';
      tbl.activeOrderId = '';
      tbl.updatedAt = now;
      addAudit(db, userRec, 'TABLE_SETTLE', 'table', tbl.id, `Thanh toán & đóng ${tbl.name} (${settledCount} đơn, ${totalAmount}₫)`);
      saveDb(db);
      return { ok: true, settledCount, totalAmount };
    }

    case 'saveTable': {
      const deny = requireGeneral(); if (deny) return deny;
      const now = nowIso();
      if (payload.id) {
        const idx = db.tables.findIndex((t) => t.id === payload.id);
        if (idx === -1) return { ok: false, error: 'Không tìm thấy bàn.' };
        db.tables[idx] = { ...db.tables[idx], ...payload, updatedAt: now };
      } else {
        const codeSet = new Set(db.tables.map((t) => String(t.code || '').trim().toUpperCase()));
        let maxNum = 0;
        db.tables.forEach((t) => {
          const m = String(t.code || '').trim().toUpperCase().match(/^B(\d+)$/);
          if (m && Number(m[1]) > maxNum) maxNum = Number(m[1]);
        });
        let wanted = String(payload.code || '').trim().toUpperCase();
        if (!wanted || codeSet.has(wanted)) {
          do {
            maxNum++;
            wanted = `B${String(maxNum).padStart(2, '0')}`;
          } while (codeSet.has(wanted));
        }
        db.tables.push({ ...(payload as unknown as TableItem), code: wanted, id: makeId('tbl'), status: payload.status || 'available', updatedAt: now });
      }
      addAudit(db, userRec, 'TABLE_UPDATE', 'table', payload.code || '', `Lưu bàn ${payload.name}`);
      saveDb(db);
      return { ok: true };
    }

    case 'deleteTable': {
      const deny = requireGeneral(); if (deny) return deny;
      db.tables = db.tables.filter((t) => t.id !== payload.id);
      addAudit(db, userRec, 'TABLE_DELETE', 'table', payload.id, 'Xóa bàn');
      saveDb(db);
      return { ok: true };
    }

    case 'saveMenuCategory': {
      const deny = requireGeneral(); if (deny) return deny;
      const now = nowIso();
      const name = String(payload.name || '').trim();
      if (!name) return { ok: false, error: 'Tên loại không được để trống.' };
      if (payload.id) {
        const idx = db.categories.findIndex((c) => c.id === payload.id);
        if (idx !== -1) db.categories[idx] = { ...db.categories[idx], name, description: payload.description || '', sortOrder: Number(payload.sortOrder || db.categories[idx].sortOrder), updatedAt: now };
      } else {
        db.categories.push({ id: makeId('cat'), name, description: payload.description || '', sortOrder: Number(payload.sortOrder || db.categories.length + 1), updatedAt: now });
      }
      addAudit(db, userRec, 'CATEGORY_UPDATE', 'category', name, `Lưu loại thực đơn: ${name}`);
      saveDb(db);
      return { ok: true, categories: db.categories };
    }

    case 'deleteMenuCategory': {
      const deny = requireGeneral(); if (deny) return deny;
      db.categories = db.categories.filter((c) => c.id !== payload.id);
      addAudit(db, userRec, 'CATEGORY_DELETE', 'category', payload.id, 'Xóa loại thực đơn');
      saveDb(db);
      return { ok: true };
    }

    case 'saveMenuItem': {
      const deny = requireGeneral(); if (deny) return deny;
      const now = nowIso();
      if (payload.id) {
        const idx = db.menu.findIndex((m) => m.id === payload.id);
        if (idx === -1) return { ok: false, error: 'Không tìm thấy món.' };
        db.menu[idx] = { ...db.menu[idx], ...payload, updatedAt: now };
      } else {
        db.menu.push({ ...(payload as unknown as MenuItem), id: makeId('m'), updatedAt: now });
      }
      addAudit(db, userRec, 'MENU_UPDATE', 'menu', payload.name || '', `Lưu món ăn: ${payload.name} (${payload.price}₫)`);
      saveDb(db);
      return { ok: true };
    }

    case 'deleteMenuItem': {
      const deny = requireGeneral(); if (deny) return deny;
      db.menu = db.menu.filter((m) => m.id !== payload.id);
      addAudit(db, userRec, 'MENU_DELETE', 'menu', payload.id, 'Xóa món ăn');
      saveDb(db);
      return { ok: true };
    }

    case 'saveWorkflow': {
      const deny = requireGeneral(); if (deny) return deny;
      const now = nowIso();
      if (payload.id) {
        const idx = db.workflows.findIndex((w) => w.id === payload.id);
        if (idx !== -1) db.workflows[idx] = { ...db.workflows[idx], ...payload, updatedAt: now };
        else db.workflows.push({ ...(payload as unknown as Workflow), updatedAt: now });
      } else {
        db.workflows.push({ ...(payload as unknown as Workflow), id: makeId('wf'), updatedAt: now });
      }
      addAudit(db, userRec, 'WORKFLOW_UPDATE', 'workflow', payload.name || '', `Lưu quy trình: ${payload.name}`);
      saveDb(db);
      return { ok: true };
    }

    case 'deleteWorkflow': {
      const deny = requireGeneral(); if (deny) return deny;
      db.workflows = db.workflows.filter((w) => w.id !== payload.id);
      addAudit(db, userRec, 'WORKFLOW_DELETE', 'workflow', payload.id, 'Xóa quy trình');
      saveDb(db);
      return { ok: true };
    }

    case 'saveDocument': {
      const deny = requireGeneral(); if (deny) return deny;
      const now = nowIso();
      if (payload.id) {
        const idx = db.documents.findIndex((d) => d.id === payload.id);
        if (idx !== -1) db.documents[idx] = { ...db.documents[idx], ...payload, updatedAt: now };
      } else {
        db.documents.push({ ...(payload as unknown as DocumentItem), id: makeId('doc'), uploadedBy: userRec.fullName, createdAt: now, updatedAt: now });
      }
      addAudit(db, userRec, 'DOCUMENT_UPDATE', 'document', payload.title || '', `Lưu tài liệu: ${payload.title}`);
      saveDb(db);
      return { ok: true };
    }

    case 'deleteDocument': {
      const deny = requireGeneral(); if (deny) return deny;
      db.documents = db.documents.filter((d) => d.id !== payload.id);
      addAudit(db, userRec, 'DOCUMENT_DELETE', 'document', payload.id, 'Xóa tài liệu');
      saveDb(db);
      return { ok: true };
    }

    case 'saveAnnouncement': {
      const deny = requireGeneral(); if (deny) return deny;
      const now = nowIso();
      if (payload.id) {
        const idx = db.announcements.findIndex((a) => a.id === payload.id);
        if (idx !== -1) db.announcements[idx] = { ...db.announcements[idx], ...payload, updatedAt: now };
      } else {
        db.announcements.unshift({ ...(payload as unknown as Announcement), id: makeId('ann'), authorName: userRec.fullName, createdAt: now, updatedAt: now });
      }
      addAudit(db, userRec, 'ANNOUNCEMENT_UPDATE', 'announcement', payload.title || '', `Đăng thông báo: ${payload.title}`);
      saveDb(db);
      return { ok: true };
    }

    case 'deleteAnnouncement': {
      const deny = requireGeneral(); if (deny) return deny;
      db.announcements = db.announcements.filter((a) => a.id !== payload.id);
      saveDb(db);
      return { ok: true };
    }

    case 'saveSettings': {
      const deny = requireGeneral(); if (deny) return deny;
      db.settings = { ...db.settings, ...(payload.value || {}) };
      addAudit(db, userRec, 'SETTINGS_UPDATE', 'settings', 'storeConfig', 'Cập nhật cấu hình cửa hàng');
      saveDb(db);
      return { ok: true };
    }

    case 'uploadFile': {
      // Local dev: return base64 directly as preview URL
      return { ok: true, fileId: makeId('drv'), url: payload.base64Data, fileName: payload.fileName };
    }

    case 'listUsers':
      if (!perms.adminAccounts) return { ok: false, error: 'Bạn không có quyền Admin Tài khoản.' };
      return { ok: true, users: db.users.map(sanitizeUser) };

    case 'createUser': {
      if (!perms.adminAccounts) return { ok: false, error: 'Chỉ Chủ quán / Admin mới được tạo tài khoản nhân viên.' };
      const email = String(payload.email || '').trim().toLowerCase();
      const fullName = String(payload.fullName || '').trim();
      const password = String(payload.password || '');
      if (!email || !email.includes('@')) return { ok: false, error: 'Email không hợp lệ.' };
      if (!fullName) return { ok: false, error: 'Vui lòng nhập họ tên.' };
      if (password.length < 6) return { ok: false, error: 'Mật khẩu tối thiểu 6 ký tự.' };
      if (db.users.some((u) => u.email.toLowerCase() === email)) return { ok: false, error: 'Email đã tồn tại.' };
      const now = nowIso();
      const newUser: MockUserRecord = {
        id: makeId('usr'),
        email,
        fullName,
        department: String(payload.department || 'Nhân viên').trim(),
        password,
        status: payload.status || 'active',
        rolePreset: payload.rolePreset || 'custom',
        permissions: payload.permissions || { steps: ['receive'], manageGeneral: false, adminAccounts: false },
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(newUser);
      addAudit(db, userRec, 'USER_CREATE', 'user', newUser.id, `Tạo tài khoản nhân viên ${email}`);
      saveDb(db);
      return { ok: true, user: sanitizeUser(newUser) };
    }

    case 'updateUserAccess': {
      if (!perms.adminAccounts) return { ok: false, error: 'Bạn không có quyền Admin Tài khoản.' };
      const target = db.users.find((u) => u.id === payload.id);
      if (!target) return { ok: false, error: 'Không tìm thấy tài khoản.' };
      if (payload.fullName !== undefined) target.fullName = String(payload.fullName).trim();
      if (payload.department !== undefined) target.department = String(payload.department).trim();
      if (payload.newPassword && String(payload.newPassword).length >= 6) target.password = String(payload.newPassword);
      target.status = payload.status || target.status;
      target.rolePreset = payload.rolePreset || target.rolePreset;
      target.permissions = payload.permissions || target.permissions;
      target.updatedAt = nowIso();
      addAudit(db, userRec, 'USER_PERMISSION', 'user', target.id, `Cập nhật tài khoản ${target.email} → ${target.status}`);
      saveDb(db);
      return { ok: true, user: sanitizeUser(target) };
    }

    case 'deleteUser': {
      if (!perms.adminAccounts) return { ok: false, error: 'Bạn không có quyền xóa tài khoản.' };
      if (payload.id === userRec.id) return { ok: false, error: 'Không thể tự xóa tài khoản đang đăng nhập.' };
      const target = db.users.find((u) => u.id === payload.id);
      if (!target) return { ok: false, error: 'Không tìm thấy tài khoản.' };
      db.users = db.users.filter((u) => u.id !== payload.id);
      addAudit(db, userRec, 'USER_DELETE', 'user', payload.id, `Xóa tài khoản ${target.email}`);
      saveDb(db);
      return { ok: true };
    }

    case 'syncTelegram': {
      const deny = requireGeneral(); if (deny) return deny;
      return { ok: true, added: 0, subscribers: db.subscribers, note: 'Local dev: mô phỏng đồng bộ Telegram thành công.' };
    }

    case 'updateTelegramSubscriber': {
      const deny = requireGeneral(); if (deny) return deny;
      const sub = db.subscribers.find((s) => s.chatId === String(payload.chatId));
      if (!sub) return { ok: false, error: 'Không tìm thấy người nhận.' };
      Object.assign(sub, payload, { updatedAt: nowIso() });
      addAudit(db, userRec, 'TELEGRAM_SUBSCRIBER', 'telegram', sub.chatId, `Cập nhật Telegram ${sub.username} → ${sub.status}`);
      saveDb(db);
      return { ok: true, subscribers: db.subscribers };
    }

    case 'addTelegramSubscriber': {
      const deny = requireGeneral(); if (deny) return deny;
      const chatId = String(payload.chatId || '').trim();
      if (!chatId) return { ok: false, error: 'Vui lòng nhập Chat ID.' };
      if (db.subscribers.some((s) => s.chatId === chatId)) {
        return { ok: false, error: 'Chat ID này đã tồn tại.' };
      }
      const now = nowIso();
      db.subscribers.push({
        chatId,
        username: String(payload.username || '').trim().replace(/^@/, ''),
        firstName: String(payload.firstName || 'Nhân viên').trim(),
        lastName: String(payload.lastName || '').trim(),
        status: (payload.status as 'approved' | 'pending' | 'rejected') || 'approved',
        notifyNewOrder: payload.notifyNewOrder !== false,
        notifyStep: payload.notifyStep !== false,
        notifyIssue: payload.notifyIssue !== false,
        notifyReport: payload.notifyReport !== false,
        linkedUserId: String(payload.linkedUserId || ''),
        createdAt: now,
        updatedAt: now,
      });
      saveDb(db);
      return { ok: true, subscribers: db.subscribers };
    }

    case 'deleteTelegramSubscriber': {
      const deny = requireGeneral(); if (deny) return deny;
      db.subscribers = db.subscribers.filter((s) => s.chatId !== String(payload.chatId));
      saveDb(db);
      return { ok: true, subscribers: db.subscribers };
    }

    case 'linkTelegramUser': {
      const deny = requireGeneral(); if (deny) return deny;
      const sub = db.subscribers.find((s) => s.chatId === String(payload.chatId));
      if (!sub) return { ok: false, error: 'Không tìm thấy người nhận.' };
      sub.linkedUserId = String(payload.userId || '');
      sub.updatedAt = nowIso();
      saveDb(db);
      return { ok: true, subscribers: db.subscribers };
    }

    case 'createStaffFromTelegram': {
      const deny = requireGeneral(); if (deny) return deny;
      const chatId = String(payload.chatId || '').trim();
      const sub = db.subscribers.find((s) => s.chatId === chatId);
      if (!sub) return { ok: false, error: 'Không tìm thấy người dùng Telegram.' };
      const email = String(payload.email || `tg_${chatId}@orderqr.local`).trim().toLowerCase();
      if (db.users.some((u) => u.email.toLowerCase() === email)) {
        return { ok: false, error: `Email "${email}" đã tồn tại.` };
      }
      const now = nowIso();
      const id = makeId('usr');
      const perms = (payload.permissions as { steps?: string[]; manageGeneral?: boolean; adminAccounts?: boolean }) || {};
      const newUser = {
        id,
        email,
        password: makeId('pwd'),
        fullName: String(payload.fullName || sub.firstName || 'Nhân viên').trim(),
        department: String(payload.department || 'Nhân viên').trim(),
        status: 'active' as const,
        rolePreset: (payload.rolePreset as 'kitchen' | 'cashier' | 'waiter' | 'manager' | 'custom') || 'kitchen',
        permissions: {
          steps: perms.steps || [],
          manageGeneral: !!perms.manageGeneral,
          adminAccounts: !!perms.adminAccounts,
        },
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(newUser);
      sub.status = 'approved';
      sub.linkedUserId = id;
      sub.updatedAt = now;
      const tgTok = makeId('tgl');
      localStorage.setItem(`orderqr_tg_login_${tgTok}`, id);
      localStorage.setItem(`orderqr_tg_user_${id}`, tgTok);
      const loginUrl = `${window.location.origin}/?tgLogin=${tgTok}`;
      saveDb(db);
      return {
        ok: true,
        user: sanitizeUser(newUser),
        users: db.users.map(sanitizeUser),
        subscribers: db.subscribers,
        loginUrl,
        sent: true,
      };
    }

    case 'sendTelegramLoginLink': {
      const deny = requireGeneral(); if (deny) return deny;
      const chatId = String(payload.chatId || '').trim();
      const sub = db.subscribers.find((s) => s.chatId === chatId);
      const userId = String(payload.userId || sub?.linkedUserId || '');
      if (!userId) return { ok: false, error: 'Chưa liên kết tài khoản nhân viên.' };
      let tgTok = payload.rotate ? '' : localStorage.getItem(`orderqr_tg_user_${userId}`) || '';
      if (!tgTok) {
        tgTok = makeId('tgl');
        localStorage.setItem(`orderqr_tg_login_${tgTok}`, userId);
        localStorage.setItem(`orderqr_tg_user_${userId}`, tgTok);
      }
      const loginUrl = `${window.location.origin}/?tgLogin=${tgTok}`;
      return { ok: true, loginUrl, rotated: !!payload.rotate };
    }

    case 'checkTelegramBotStatus': {
      const deny = requireGeneral(); if (deny) return deny;
      if (!db.hasTelegramToken) {
        return {
          ok: true,
          configured: false,
          alive: false,
          savedUsername: db.settings.telegramBotUsername || '',
          checkedAt: nowIso(),
          error: 'Chưa cấu hình Bot Token (chế độ Local Dev).',
        };
      }
      const uname = db.settings.telegramBotUsername || 'OrderQR_DemoBot';
      return {
        ok: true,
        configured: true,
        alive: true,
        savedUsername: uname,
        bot: { id: 123456789, firstName: 'OrderQR Bot (Local)', username: uname, canJoinGroups: true },
        webhook: { url: '', pendingUpdateCount: 0, lastErrorMessage: '' },
        checkedAt: nowIso(),
      };
    }

    case 'checkTelegramBindStatus': {
      return { ok: true, found: false };
    }

    case 'setTelegramWebhook': {
      const deny = requireGeneral(); if (deny) return deny;
      return {
        ok: true,
        webhook: { url: 'https://script.google.com/macros/s/LOCAL_DEMO/exec', pendingUpdateCount: 0, lastErrorMessage: '' },
      };
    }

    case 'deleteTelegramWebhook': {
      const deny = requireGeneral(); if (deny) return deny;
      return {
        ok: true,
        webhook: { url: '', pendingUpdateCount: 0, lastErrorMessage: '' },
      };
    }

    case 'updateTelegramBotProfile': {
      const deny = requireGeneral(); if (deny) return deny;
      const uname = db.settings.telegramBotUsername || 'OrderQR_DemoBot';
      return {
        ok: true,
        configured: true,
        alive: true,
        savedUsername: uname,
        bot: {
          id: 123456789,
          firstName: String(payload.name || 'OrderQR Bot (Local)'),
          username: uname,
          shortDescription: String(payload.shortDescription || ''),
          description: String(payload.description || ''),
          avatarUrl: '',
          canJoinGroups: true,
        },
        webhook: { url: '', pendingUpdateCount: 0, lastErrorMessage: '' },
        checkedAt: nowIso(),
      };
    }

    case 'deleteTelegramConfig': {
      const deny = requireGeneral(); if (deny) return deny;
      db.hasTelegramToken = false;
      db.settings.telegramBotUsername = '';
      saveDb(db);
      return {
        ok: true,
        configured: false,
        alive: false,
        savedUsername: '',
        checkedAt: nowIso(),
        error: 'Đã xóa cấu hình Bot Token.',
      };
    }

    case 'saveTelegramToken': {
      const deny = requireGeneral(); if (deny) return deny;
      const rawToken = String(payload.botToken || '').trim();
      const rawUsername = String(payload.botUsername || '').trim().replace(/^@/, '');
      if (!rawToken && !db.hasTelegramToken) {
        return { ok: false, error: 'Vui lòng nhập Bot Token lấy từ @BotFather.' };
      }
      db.hasTelegramToken = true;
      const finalUsername = rawUsername || db.settings.telegramBotUsername || 'OrderQR_DemoBot';
      db.settings.telegramBotUsername = finalUsername;
      saveDb(db);
      return {
        ok: true,
        configured: true,
        alive: true,
        savedUsername: finalUsername,
        bot: { id: 123456789, firstName: 'OrderQR Bot (Local)', username: finalUsername, canJoinGroups: true },
        webhook: { url: '', pendingUpdateCount: 0, lastErrorMessage: '' },
        checkedAt: nowIso(),
      };
    }

    case 'sendTelegramCard':
      return { ok: true, sent: db.subscribers.filter((s) => s.status === 'approved').length, mode: 'local-preview' };

    case 'exportBackupJson': {
      const deny = requireGeneral(); if (deny) return deny;
      return {
        ok: true,
        data: {
          Users: db.users.map(sanitizeUser),
          Tables: db.tables,
          MenuItems: db.menu,
          Workflows: db.workflows,
          Orders: db.orders,
          Documents: db.documents,
          Announcements: db.announcements,
          AuditLogs: db.auditLogs,
          TelegramSubscribers: db.subscribers,
          Settings: [{ key: 'storeConfig', valueJson: JSON.stringify(db.settings) }],
        },
      };
    }

    case 'importBackupJson': {
      const deny = requireGeneral(); if (deny) return deny;
      const data = payload.data || {};
      if (Array.isArray(data.Tables)) db.tables = data.Tables;
      if (Array.isArray(data.MenuItems)) db.menu = data.MenuItems;
      if (Array.isArray(data.Workflows)) db.workflows = data.Workflows;
      if (Array.isArray(data.Orders)) db.orders = data.Orders;
      if (Array.isArray(data.Documents)) db.documents = data.Documents;
      if (Array.isArray(data.Announcements)) db.announcements = data.Announcements;
      addAudit(db, userRec, 'SYSTEM_RESTORE', 'system', 'backup', 'Khôi phục dữ liệu từ file Excel');
      saveDb(db);
      return { ok: true };
    }

    default:
      return { ok: false, error: `Action không được hỗ trợ: ${action}` };
  }
}
