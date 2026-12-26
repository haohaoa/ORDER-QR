import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import {
  ROLE_PRESETS,
  type RolePreset,
  type StoreSettings,
  type TelegramSubscriber,
  type User,
  type UserPermissions,
  type Workflow,
} from '../../types';
import { getActiveWorkflowSteps } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';

interface AccountsTabProps {
  currentUser: User;
  users: User[];
  workflows: Workflow[];
  subscribers: TelegramSubscriber[];
  settings: StoreSettings | null;
  onRefresh: () => void;
}

interface ScannedTelegramProfile {
  chatId: string;
  username: string;
  firstName: string;
  lastName: string;
  at?: string;
}

interface UserFormState {
  id?: string;
  updatedAt?: string;
  fullName: string;
  department: string;
  email: string;
  password: string;
  status: 'active' | 'locked' | 'pending';
  rolePreset: RolePreset;
  permissions: UserPermissions;
}

export const AccountsTab: React.FC<AccountsTabProps> = ({
  currentUser,
  users,
  workflows,
  subscribers,
  settings,
  onRefresh,
}) => {
  const { confirm, toast } = useDialog();
  const [form, setForm] = useState<UserFormState | null>(null);
  const [showPass, setShowPass] = useState(false);

  // State cho popup "Tạo TK bằng mã QR Telegram"
  const [qrOpen, setQrOpen] = useState(false);
  const [bindCode, setBindCode] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [scanned, setScanned] = useState<ScannedTelegramProfile | null>(null);
  const [scanError, setScanError] = useState('');
  const [tgName, setTgName] = useState('');
  const [tgEmail, setTgEmail] = useState('');
  const [tgDept, setTgDept] = useState('');
  const [tgPreset, setTgPreset] = useState<'kitchen' | 'waiter' | 'cashier' | 'manager' | 'custom'>('kitchen');
  const [tgSteps, setTgSteps] = useState<string[]>([]);
  const [tgManageGeneral, setTgManageGeneral] = useState(false);
  const [tgAdminAccounts, setTgAdminAccounts] = useState(false);
  const [tgNotifyReports, setTgNotifyReports] = useState(false);
  const [tgSendLink, setTgSendLink] = useState(true);
  const [tgCreating, setTgCreating] = useState(false);

  const botUsername = String(settings?.telegramBotUsername || '').trim().replace(/^@/, '');
  const deepLinkUrl = bindCode && botUsername ? `https://t.me/${botUsername}?start=${bindCode}` : '';

  const subByUserId = useMemo(() => {
    const map = new Map<string, TelegramSubscriber>();
    (subscribers || []).forEach((s) => {
      if (s.linkedUserId) map.set(s.linkedUserId, s);
    });
    return map;
  }, [subscribers]);

  // Chỉ hiển thị đúng các quyền bước ĐANG BẬT trong quy trình hiện tại
  const stepOptions = useMemo(() => {
    return getActiveWorkflowSteps(workflows).map((s) => ({ id: s.id, label: s.name }));
  }, [workflows]);

  const activeStepIdSet = useMemo(() => new Set(stepOptions.map((s) => s.id)), [stepOptions]);

  // Chỉ hiện các vai trò nhanh phù hợp với quy trình đang bật (Quản lý luôn giữ)
  const availablePresets = useMemo(() => {
    return (Object.keys(ROLE_PRESETS) as Exclude<RolePreset, 'custom'>[]).filter((preset) => {
      if (preset === 'manager') return true;
      return ROLE_PRESETS[preset].permissions.steps.some((st) => activeStepIdSet.has(st));
    });
  }, [activeStepIdSet]);

  const filterStepsToActive = (steps: string[]) => steps.filter((st) => activeStepIdSet.has(st));

  const openQrTelegramModal = () => {
    if (!botUsername) {
      toast('Chưa có Username Bot Telegram. Vui lòng vào tab Telegram → Lưu & Kiểm tra Bot trước!', 'warning');
      return;
    }
    const code = `bind_${Math.random().toString(36).slice(2, 10)}`;
    setBindCode(code);
    setScanned(null);
    setScanError('');
    setQrDataUrl('');
    setQrOpen(true);

    const isLean = stepOptions.length > 0 && !stepOptions.some((s) => s.id === 'receive') && stepOptions.some((s) => s.id === 'kitchen');
    if (isLean) {
      setTgPreset('kitchen');
      setTgDept('Bếp / Pha chế');
      setTgSteps(['kitchen']);
    } else {
      setTgPreset('waiter');
      setTgDept('Phục vụ');
      const defaults = ['receive', 'payment'].filter((id) => activeStepIdSet.has(id));
      setTgSteps(defaults.length > 0 ? defaults : stepOptions.slice(0, 1).map((s) => s.id));
    }
    setTgManageGeneral(false);
    setTgAdminAccounts(false);
    setTgNotifyReports(false);
    setTgSendLink(true);
  };

  // Sinh ảnh mã QR cho Deep-link Telegram
  useEffect(() => {
    if (!qrOpen || !deepLinkUrl) return;
    let alive = true;
    QRCode.toDataURL(deepLinkUrl, { width: 260, margin: 2 })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {
        if (alive) setScanError('Không tạo được ảnh mã QR.');
      });
    return () => {
      alive = false;
    };
  }, [qrOpen, deepLinkUrl]);

  // Tự động kiểm tra khi nhân viên quét mã QR & bấm Start trên Telegram
  useEffect(() => {
    if (!qrOpen || !bindCode || scanned) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      const res = await apiRequest<{ found?: boolean; profile?: ScannedTelegramProfile }>('checkTelegramBindStatus', {
        bindCode,
      });
      if (cancelled) return;
      if (!res.ok) {
        setScanError(res.error || '');
        return;
      }
      setScanError('');
      if (res.found && res.profile) {
        setScanned(res.profile);
        const full =
          `${res.profile.firstName || ''} ${res.profile.lastName || ''}`.trim() ||
          res.profile.username ||
          'Nhân viên';
        setTgName(full);
        setTgEmail(`tg_${res.profile.chatId}@orderqr.local`);
        toast(`Đã nhận thông tin Telegram của "${full}"! Vui lòng xác nhận tạo tài khoản.`, 'success');
      }
    };
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrOpen, bindCode, scanned]);

  const handleConfirmCreateFromQr = async () => {
    if (!scanned) return;
    if (!tgName.trim()) {
      toast('Vui lòng nhập họ tên nhân viên', 'warning');
      return;
    }
    if (tgSteps.length === 0 && !tgManageGeneral && !tgAdminAccounts) {
      toast('Vui lòng chọn ít nhất 1 quyền cho tài khoản', 'warning');
      return;
    }
    setTgCreating(true);
    const res = await apiRequest<{ sent?: boolean; sendError?: string }>('createStaffFromTelegram', {
      chatId: scanned.chatId,
      fullName: tgName.trim(),
      email: tgEmail.trim(),
      department: tgDept.trim() || 'Nhân viên',
      rolePreset: tgPreset,
      permissions: { steps: tgSteps, manageGeneral: tgManageGeneral, adminAccounts: tgAdminAccounts },
      notifyNewOrder: tgSteps.includes('receive') || tgManageGeneral || (tgSteps.includes('kitchen') && stepOptions.length === 1),
      notifyStep: tgSteps.includes('kitchen') || tgManageGeneral,
      notifyIssue: true,
      notifyReport: tgNotifyReports || tgManageGeneral,
      sendLink: tgSendLink,
    });
    setTgCreating(false);
    if (!res.ok) {
      toast(res.error || 'Không tạo được tài khoản nhân viên', 'error');
      return;
    }
    setQrOpen(false);
    if (res.sent) {
      toast(`Đã tạo TK "${tgName.trim()}" kèm ID Telegram & gửi link đăng nhập!`, 'success');
    } else if (tgSendLink && res.sendError) {
      toast(`Đã tạo TK thành công nhưng gửi Telegram lỗi: ${res.sendError}`, 'warning');
    } else {
      toast(`Đã tạo TK nhân viên "${tgName.trim()}" thành công!`, 'success');
    }
    onRefresh();
  };

  const handleSendLoginLinkFromCard = async (sub: TelegramSubscriber) => {
    const res = await apiRequest('sendTelegramLoginLink', {
      chatId: sub.chatId,
      userId: sub.linkedUserId,
      rotate: false,
    });
    if (res.ok) toast(`Đã gửi lại link đăng nhập tới @${sub.username || sub.chatId}!`, 'success');
    else toast(res.error || 'Không gửi được link đăng nhập', 'error');
  };

  const openCreate = () => {
    setShowPass(false);
    const defaultSteps = stepOptions.length > 0 ? [stepOptions[0].id] : [];
    const defaultPreset: RolePreset =
      availablePresets.includes('waiter')
        ? 'waiter'
        : availablePresets.includes('kitchen')
        ? 'kitchen'
        : 'custom';
    setForm({
      fullName: '',
      department: stepOptions.length === 1 ? stepOptions[0].label : 'Nhân viên - Ca sáng',
      email: '',
      password: '',
      status: 'active',
      rolePreset: defaultPreset,
      permissions: { steps: defaultSteps, manageGeneral: false, adminAccounts: false },
    });
  };

  const openEdit = (u: User) => {
    setShowPass(false);
    setForm({
      id: u.id,
      updatedAt: u.updatedAt,
      fullName: u.fullName,
      department: u.department,
      email: u.email,
      password: '',
      status: u.status,
      rolePreset: u.rolePreset,
      permissions: {
        steps: [...(u.permissions.steps || [])],
        manageGeneral: !!u.permissions.manageGeneral,
        adminAccounts: !!u.permissions.adminAccounts,
      },
    });
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;

    if (!form.id) {
      if (form.password.length < 6) {
        toast('Mật khẩu tối thiểu 6 ký tự.', 'warning');
        return;
      }
      const res = await apiRequest('createUser', {
        fullName: form.fullName.trim(),
        department: form.department.trim(),
        email: form.email.trim(),
        password: form.password,
        status: form.status,
        rolePreset: form.rolePreset,
        permissions: form.permissions,
      });
      if (!res.ok) {
        toast(res.error || 'Không thể tạo tài khoản', 'error');
        return;
      }
      toast(`Đã tạo tài khoản nhân viên "${form.fullName}"!`, 'success');
      setForm(null);
      onRefresh();
    } else {
      const res = await apiRequest('updateUserAccess', {
        id: form.id,
        updatedAt: form.updatedAt,
        fullName: form.fullName.trim(),
        department: form.department.trim(),
        newPassword: form.password.trim() || undefined,
        status: form.status,
        rolePreset: form.rolePreset,
        permissions: form.permissions,
      });
      if (!res.ok) {
        toast(res.error || 'Không thể cập nhật tài khoản', 'error');
        return;
      }
      toast(`Đã cập nhật tài khoản "${form.fullName}"!`, 'success');
      setForm(null);
      onRefresh();
    }
  };

  const updateUserQuick = async (target: User, patch: Partial<User>) => {
    const res = await apiRequest('updateUserAccess', {
      id: target.id,
      updatedAt: target.updatedAt,
      status: patch.status ?? target.status,
      rolePreset: patch.rolePreset ?? target.rolePreset,
      permissions: patch.permissions ?? target.permissions,
    });
    if (!res.ok) {
      toast(res.error || 'Không thể cập nhật quyền', 'error');
      return;
    }
    toast(`Đã cập nhật ${target.email}`, 'success');
    onRefresh();
  };

  const handleDelete = async (u: User) => {
    if (u.id === currentUser.id) {
      toast('Không thể tự xóa tài khoản đang đăng nhập.', 'warning');
      return;
    }
    const ok = await confirm(
      'Xóa tài khoản nhân viên',
      `Xóa vĩnh viễn tài khoản "${u.fullName}" (${u.email})? Nhân viên này sẽ bị đăng xuất ngay lập tức.`,
      { danger: true, confirmText: 'Xóa tài khoản' }
    );
    if (!ok) return;
    const res = await apiRequest('deleteUser', { id: u.id });
    if (!res.ok) {
      toast(res.error || 'Không thể xóa tài khoản', 'error');
      return;
    }
    toast(`Đã xóa tài khoản ${u.email}`, 'success');
    onRefresh();
  };

  const applyPresetToCard = (target: User, preset: Exclude<RolePreset, 'custom'>) => {
    void updateUserQuick(target, {
      status: 'active',
      rolePreset: preset,
      permissions: {
        ...ROLE_PRESETS[preset].permissions,
        steps: filterStepsToActive(ROLE_PRESETS[preset].permissions.steps),
      },
    });
  };

  const toggleStepCard = (target: User, stepId: string) => {
    const steps = target.permissions.steps || [];
    const next = steps.includes(stepId) ? steps.filter((s) => s !== stepId) : [...steps, stepId];
    void updateUserQuick(target, {
      rolePreset: 'custom',
      permissions: { ...target.permissions, steps: next },
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">
            Chỉ <b>Chủ quán</b> mới được <b>thêm, sửa, xóa &amp; phân quyền</b> tài khoản nhân viên.
          </p>
          <p className="text-xs text-amber-800 mt-1">
            Quyền đang đồng bộ theo quy trình hiện tại ({stepOptions.length} bước):{' '}
            <b>{stepOptions.map((s) => s.label).join(' → ')}</b>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={openQrTelegramModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-sky-700 transition cursor-pointer shadow-xs"
          >
            <QrCode className="h-4 w-4" /> Tạo TK bằng mã QR Telegram
          </button>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-600 transition cursor-pointer shadow-xs"
          >
            <UserPlus className="h-4 w-4" /> Tạo tài khoản nhân viên
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {users.map((u) => {
          const isSelf = u.id === currentUser.id;
          const hasValidActiveStep =
            u.permissions.manageGeneral ||
            u.permissions.adminAccounts ||
            stepOptions.some((st) => (u.permissions.steps || []).includes(st.id));
          return (
            <div
              key={u.id}
              className={`rounded-2xl border bg-white p-5 shadow-xs space-y-4 ${
                !hasValidActiveStep && u.status === 'active'
                  ? 'border-rose-300 ring-1 ring-rose-100'
                  : 'border-slate-200'
              }`}
            >
              {!hasValidActiveStep && u.status === 'active' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-900">
                  <span>
                    <b>Lệch quy trình:</b> Nhân viên này <b>không còn nhận thông báo</b> vì chưa có quyền bước đang bật ({stepOptions.map((s) => s.label).join(', ')}).
                  </span>
                  {stepOptions[0] && (
                    <button
                      onClick={() =>
                        updateUserQuick(u, {
                          rolePreset: stepOptions[0].id === 'kitchen' ? 'kitchen' : 'custom',
                          permissions: { ...u.permissions, steps: [stepOptions[0].id] },
                        })
                      }
                      className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      Chuyển sang {stepOptions[0].label}
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">{u.fullName}</h3>
                    {subByUserId.get(u.id) && (
                      <button
                        type="button"
                        onClick={() => void handleSendLoginLinkFromCard(subByUserId.get(u.id)!)}
                        className="inline-flex items-center gap-1 rounded-full bg-sky-50 border border-sky-200 px-2.5 py-0.5 text-[10px] font-bold text-sky-700 hover:bg-sky-100 cursor-pointer"
                        title="Bấm để gửi lại link đăng nhập qua Telegram"
                      >
                        <KeyRound className="h-2.5 w-2.5" />
                        TG: @{subByUserId.get(u.id)!.username || subByUserId.get(u.id)!.chatId}
                      </button>
                    )}
                    {isSelf && (
                      <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                        Bạn
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        u.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : u.status === 'pending'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {u.status === 'active' ? 'Đang hoạt động' : u.status === 'pending' ? 'Chờ duyệt' : 'Đã khóa'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {u.email} • {u.department}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => openEdit(u)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Sửa / Đổi MK
                  </button>
                  {u.status !== 'active' ? (
                    <button
                      onClick={() => updateUserQuick(u, { status: 'active' })}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Kích hoạt
                    </button>
                  ) : (
                    !isSelf && (
                      <button
                        onClick={() => updateUserQuick(u, { status: 'locked' })}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                      >
                        <Lock className="h-3.5 w-3.5" /> Khóa
                      </button>
                    )
                  )}
                  {!isSelf && (
                    <button
                      onClick={() => handleDelete(u)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      title="Xóa tài khoản"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Presets (đồng bộ theo quy trình đang bật) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-400 mr-1">Vai trò nhanh:</span>
                {availablePresets.map((preset) => (
                  <button
                    key={preset}
                    onClick={() => applyPresetToCard(u, preset)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      u.rolePreset === preset
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {ROLE_PRESETS[preset].label}
                  </button>
                ))}
              </div>

              {/* Granular Permissions (chỉ hiện các bước ĐANG BẬT) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-100 text-xs">
                {stepOptions.map((st) => (
                  <label key={st.id} className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={(u.permissions.steps || []).includes(st.id)}
                      onChange={() => toggleStepCard(u, st.id)}
                    />
                    {st.label}
                  </label>
                ))}
                <label className="flex items-center gap-1.5 font-semibold text-amber-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!u.permissions.manageGeneral}
                    onChange={(e) =>
                      updateUserQuick(u, {
                        rolePreset: 'custom',
                        permissions: { ...u.permissions, manageGeneral: e.target.checked },
                      })
                    }
                  />
                  Quản lý chung
                </label>
                <label className="flex items-center gap-1.5 font-semibold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!u.permissions.adminAccounts}
                    onChange={(e) =>
                      updateUserQuick(u, {
                        rolePreset: 'custom',
                        permissions: { ...u.permissions, adminAccounts: e.target.checked },
                      })
                    }
                  />
                  <ShieldCheck className="h-3.5 w-3.5" /> Chủ quán (TK)
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Staff Account Modal */}
      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveForm}
            className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto thin-scroll"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                {form.id ? 'Chỉnh sửa tài khoản nhân viên' : 'Tạo tài khoản nhân viên mới'}
              </h3>
              <button type="button" onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên *</label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Nguyễn Văn A"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bộ phận / Ca</label>
                <input
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="Phục vụ - Ca sáng"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email đăng nhập *</label>
              <input
                type="email"
                required
                disabled={!!form.id}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="nhanvien@quancuaban.com"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {form.id ? 'Đặt lại mật khẩu mới (bỏ trống nếu giữ nguyên)' : 'Mật khẩu * (tối thiểu 6 ký tự)'}
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required={!form.id}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 px-3 pr-10 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Role preset (đồng bộ theo quy trình) */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Chọn nhanh vai trò</label>
              <div className="flex flex-wrap gap-1.5">
                {availablePresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        rolePreset: preset,
                        permissions: {
                          steps: filterStepsToActive(ROLE_PRESETS[preset].permissions.steps),
                          manageGeneral: ROLE_PRESETS[preset].permissions.manageGeneral,
                          adminAccounts: ROLE_PRESETS[preset].permissions.adminAccounts,
                        },
                      })
                    }
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      form.rolePreset === preset
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {ROLE_PRESETS[preset].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Permission checkboxes (chỉ hiện quyền bước ĐANG BẬT) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-2 gap-2 text-xs">
              {stepOptions.map((st) => (
                <label key={st.id} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={(form.permissions.steps || []).includes(st.id)}
                    onChange={() => {
                      const cur = form.permissions.steps || [];
                      const next = cur.includes(st.id) ? cur.filter((x) => x !== st.id) : [...cur, st.id];
                      setForm({ ...form, rolePreset: 'custom', permissions: { ...form.permissions, steps: next } });
                    }}
                  />
                  {st.label}
                </label>
              ))}
              <label className="flex items-center gap-2 font-semibold text-amber-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!form.permissions.manageGeneral}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rolePreset: 'custom',
                      permissions: { ...form.permissions, manageGeneral: e.target.checked },
                    })
                  }
                />
                Quản lý chung
              </label>
              <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!form.permissions.adminAccounts}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rolePreset: 'custom',
                      permissions: { ...form.permissions, adminAccounts: e.target.checked },
                    })
                  }
                />
                Chủ quán (Quản lý TK)
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setForm(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-amber-600 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> {form.id ? 'Lưu thay đổi' : 'Tạo tài khoản'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Popup Tạo tài khoản nhân viên bằng mã QR Telegram */}
      {qrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                  <QrCode className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-base font-extrabold text-slate-900">Tạo TK bằng mã QR Telegram</h4>
                  <p className="text-[11px] text-slate-500">Quét mã → Hiện thông tin → Chủ xác nhận</p>
                </div>
              </div>
              <button
                onClick={() => setQrOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!scanned ? (
              <div className="p-5 flex flex-col items-center text-center space-y-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="QR Telegram" className="h-56 w-56 object-contain" />
                  ) : (
                    <div className="h-56 w-56 flex items-center justify-center text-xs text-slate-400">
                      Đang tạo mã QR...
                    </div>
                  )}
                </div>
                <div className="inline-flex items-center gap-2 rounded-full bg-sky-50 border border-sky-200 px-3 py-1 text-xs font-bold text-sky-800">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Đang chờ nhân viên quét mã &amp; bấm Start...
                </div>
                <p className="text-xs text-slate-600 max-w-xs">
                  Nhân viên mở Camera điện thoại hoặc Telegram, quét mã này rồi bấm <b>Start</b>. Thông tin tài khoản Telegram sẽ <b>tự hiện lên đây</b> để bạn xác nhận!
                </p>
                {scanError && (
                  <div className="w-full rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                    {scanError}
                  </div>
                )}
                {deepLinkUrl && (
                  <a
                    href={deepLinkUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-sky-700 underline"
                  >
                    Hoặc mở trực tiếp @{botUsername}
                  </a>
                )}
              </div>
            ) : (
              <div className="p-5 space-y-3.5 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  <div>
                    <div className="font-extrabold text-emerald-900">Đã nhận thông tin Telegram!</div>
                    <div className="text-emerald-800">
                      @{scanned.username || 'khong-co-username'} • <b>ID: {scanned.chatId}</b>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Họ tên nhân viên</label>
                  <input
                    value={tgName}
                    onChange={(e) => setTgName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Email định danh</label>
                    <input
                      value={tgEmail}
                      onChange={(e) => setTgEmail(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Bộ phận / Ca</label>
                    <input
                      value={tgDept}
                      onChange={(e) => setTgDept(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">Chọn nhanh vai trò</label>
                  <div className="flex flex-wrap gap-1.5">
                    {availablePresets.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setTgPreset(p);
                          setTgSteps(filterStepsToActive(ROLE_PRESETS[p].permissions.steps));
                          setTgManageGeneral(!!ROLE_PRESETS[p].permissions.manageGeneral);
                          setTgAdminAccounts(!!ROLE_PRESETS[p].permissions.adminAccounts);
                          setTgNotifyReports(!!ROLE_PRESETS[p].permissions.manageGeneral);
                          setTgDept(ROLE_PRESETS[p].label);
                        }}
                        className={`rounded-lg px-3 py-1.5 font-bold border cursor-pointer ${
                          tgPreset === p
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {ROLE_PRESETS[p].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">Quyền duyệt &amp; xử lý đơn</label>
                  <div className="flex flex-wrap gap-2">
                    {stepOptions.map((st) => {
                      const checked = tgSteps.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 cursor-pointer font-semibold ${
                            checked
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setTgPreset('custom');
                              setTgSteps((prev) =>
                                prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id]
                              );
                            }}
                          />
                          {st.label}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="font-bold text-slate-700">Quyền quản lý mở rộng (tùy chọn cho Chủ quán)</div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tgManageGeneral}
                      onChange={(e) => {
                        setTgPreset('custom');
                        setTgManageGeneral(e.target.checked);
                      }}
                    />
                    <span><b>Quản lý món, bàn &amp; cài đặt quán</b></span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tgAdminAccounts}
                      onChange={(e) => {
                        setTgPreset('custom');
                        setTgAdminAccounts(e.target.checked);
                      }}
                    />
                    <span><b>Tạo &amp; phân quyền tài khoản nhân viên</b></span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tgNotifyReports}
                      onChange={(e) => setTgNotifyReports(e.target.checked)}
                    />
                    <span><b>Nhận báo cáo thống kê / chốt ca qua Telegram</b></span>
                  </label>
                </div>

                <label className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tgSendLink}
                    onChange={(e) => setTgSendLink(e.target.checked)}
                  />
                  <span className="text-sky-900 font-semibold">
                    Gửi ngay nút <b>Mở hệ thống làm việc</b> qua Telegram cho nhân viên
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setQrOpen(false)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={tgCreating}
                    onClick={() => void handleConfirmCreateFromQr()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {tgCreating ? 'Đang tạo...' : 'Xác nhận tạo tài khoản'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
