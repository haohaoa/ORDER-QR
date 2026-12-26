import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  RefreshCw,
  Save,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { ROLE_PRESETS, type StoreSettings, type TelegramSubscriber, type User, type Workflow } from '../../types';
import { formatTimeShort, getActiveWorkflowSteps } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';
import { useTelegramCardSender } from '../TelegramCardCapture';

interface BotStatusResponse {
  configured: boolean;
  alive: boolean;
  savedUsername?: string;
  bot?: {
    id: number;
    firstName: string;
    username: string;
    description?: string;
    shortDescription?: string;
    avatarUrl?: string;
    canJoinGroups?: boolean;
  };
  webhook?: {
    url: string;
    pendingUpdateCount: number;
    lastErrorMessage: string;
  };
  checkedAt?: string;
  error?: string;
}

interface TelegramTabProps {
  subscribers: TelegramSubscriber[];
  users: User[];
  workflows: Workflow[];
  settings: StoreSettings | null;
  onRefresh: () => void;
}

function getRoleLabel(u: User): string {
  if (u.rolePreset !== 'custom' && ROLE_PRESETS[u.rolePreset]) return ROLE_PRESETS[u.rolePreset].label;
  return u.department || 'Nhân viên';
}

export const TelegramTab: React.FC<TelegramTabProps> = ({ subscribers, users, workflows, settings, onRefresh }) => {
  const { confirm, toast } = useDialog();
  const { sendCard, HiddenCardNode } = useTelegramCardSender();

  const [localSubs, setLocalSubs] = useState<TelegramSubscriber[]>(subscribers);
  const [localUsers, setLocalUsers] = useState<User[]>(users);
  useEffect(() => {
    setLocalSubs(subscribers);
  }, [subscribers]);
  useEffect(() => {
    setLocalUsers(users);
  }, [users]);

  const activeSteps = useMemo(() => getActiveWorkflowSteps(workflows), [workflows]);
  const isLeanMode = useMemo(
    () => activeSteps.length > 0 && !activeSteps.some((s) => s.id === 'receive') && activeSteps.some((s) => s.id === 'kitchen'),
    [activeSteps]
  );

  // Modal tạo tài khoản nhân viên trực tiếp từ Telegram
  const [createForSub, setCreateForSub] = useState<TelegramSubscriber | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffDept, setStaffDept] = useState('');
  const [staffRolePreset, setStaffRolePreset] = useState<'kitchen' | 'waiter' | 'cashier' | 'custom'>('kitchen');
  const [staffSteps, setStaffSteps] = useState<string[]>([]);
  const [sendLinkNow, setSendLinkNow] = useState(true);
  const [creatingStaff, setCreatingStaff] = useState(false);

  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newChatId, setNewChatId] = useState('');
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newLinkedUserId, setNewLinkedUserId] = useState('');

  const [botToken, setBotToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [botUsername, setBotUsername] = useState(settings?.telegramBotUsername || '');
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enablingWebhook, setEnablingWebhook] = useState(false);
  const [workerUrl, setWorkerUrl] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState<BotStatusResponse | null>(null);

  // Sửa thông tin Bot (Tên, Mô tả ngắn, Mô tả đầy đủ) & Xóa kết nối Bot
  const [editBotName, setEditBotName] = useState('');
  const [editBotShortDesc, setEditBotShortDesc] = useState('');
  const [editBotDesc, setEditBotDesc] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [deletingBot, setDeletingBot] = useState(false);

  const syncProfileForm = (res: BotStatusResponse) => {
    if (res.bot) {
      setEditBotName(res.bot.firstName || '');
      setEditBotShortDesc(res.bot.shortDescription || '');
      setEditBotDesc(res.bot.description || '');
    }
  };

  const handleSync = async (silent = false) => {
    setSyncing(true);
    const res = await apiRequest<{ added?: number; note?: string; subscribers?: TelegramSubscriber[] }>('syncTelegram');
    setSyncing(false);
    if (res.ok) {
      if (res.subscribers) setLocalSubs(res.subscribers);
      if (!silent) {
        toast(res.note || `Đồng bộ xong (+${res.added || 0} người nhận mới)`, 'success');
      } else if ((res.added || 0) > 0) {
        toast(`Có +${res.added} người dùng Telegram mới đang chờ duyệt!`, 'info');
      }
      onRefresh();
    } else if (!silent) {
      toast(res.error || 'Đồng bộ thất bại', 'error');
    }
  };

  const checkBotAlive = async (silent = false) => {
    setChecking(true);
    const res = await apiRequest<BotStatusResponse>('checkTelegramBotStatus');
    setChecking(false);
    if (res.ok) {
      setStatus(res);
      syncProfileForm(res);
      if (res.bot?.username) setBotUsername(res.bot.username);
      if (!silent) {
        if (res.alive) toast(`Bot @${res.bot?.username || res.savedUsername} đang hoạt động tốt!`, 'success');
        else if (res.configured) toast(res.error || 'Bot không phản hồi', 'error');
        else toast('Chưa cấu hình Bot Token', 'info');
      }
      // Tự động kéo danh sách /start nếu Bot sống và đang dùng Long-Polling
      if (silent && res.alive && !res.webhook?.url) {
        void handleSync(true);
      }
    } else if (!silent) {
      toast(res.error || 'Không kiểm tra được trạng thái Bot', 'error');
    }
  };

  useEffect(() => {
    void checkBotAlive(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveConfig = async () => {
    setSaving(true);
    const res = await apiRequest<BotStatusResponse>('saveTelegramToken', { botToken, botUsername });
    setSaving(false);
    if (res.ok) {
      setStatus(res);
      syncProfileForm(res);
      if (res.bot?.username) setBotUsername(res.bot.username);
      setBotToken('');
      toast(`Đã lưu & xác thực Bot @${res.bot?.username || botUsername} đang sống!`, 'success');
      onRefresh();
    } else {
      toast(res.error || 'Lỗi lưu cấu hình Telegram Bot', 'error');
    }
  };

  const handleSaveBotProfile = async () => {
    if (!editBotName.trim()) {
      toast('Tên hiển thị Bot không được để trống', 'warning');
      return;
    }
    setSavingProfile(true);
    const res = await apiRequest<BotStatusResponse>('updateTelegramBotProfile', {
      name: editBotName.trim(),
      shortDescription: editBotShortDesc.trim(),
      description: editBotDesc.trim(),
    });
    setSavingProfile(false);
    if (res.ok) {
      setStatus(res);
      syncProfileForm(res);
      toast('Đã cập nhật Tên & Mô tả Bot trực tiếp lên Telegram!', 'success');
    } else {
      toast(res.error || 'Không cập nhật được thông tin Bot', 'error');
    }
  };

  const handleDeleteBotConfig = async () => {
    const ok = await confirm(
      'Xóa cấu hình / ngắt kết nối Bot?',
      'Bot Token hiện tại sẽ bị xóa khỏi hệ thống (Webhook cũng được gỡ). Bạn có thể dán Token Bot mới bất cứ lúc nào.',
      { danger: true, confirmText: 'Xóa cấu hình Bot' }
    );
    if (!ok) return;
    setDeletingBot(true);
    const res = await apiRequest<BotStatusResponse>('deleteTelegramConfig');
    setDeletingBot(false);
    if (res.ok) {
      setStatus(res);
      setBotToken('');
      setBotUsername('');
      setEditBotName('');
      setEditBotShortDesc('');
      setEditBotDesc('');
      toast('Đã xóa cấu hình & ngắt kết nối Telegram Bot.', 'success');
      onRefresh();
    } else {
      toast(res.error || 'Không xóa được cấu hình Bot', 'error');
    }
  };

  const handleEnableWorkerWebhook = async () => {
    const clean = workerUrl.trim();
    if (!clean || !clean.startsWith('https://')) {
      toast('Vui lòng dán URL Cloudflare Worker bắt đầu bằng https://', 'warning');
      return;
    }
    if (clean.includes('script.google.com')) {
      toast('Không dán link /exec của GAS trực tiếp (sẽ bị lỗi 302). Hãy dán link Cloudflare Worker (.workers.dev).', 'error');
      return;
    }
    setEnablingWebhook(true);
    const res = await apiRequest<{ webhook?: BotStatusResponse['webhook'] }>('setTelegramWebhook', {
      webhookUrl: clean,
    });
    setEnablingWebhook(false);
    if (res.ok) {
      setStatus((prev) => (prev ? { ...prev, webhook: res.webhook } : prev));
      toast('Đã kích hoạt chế độ SIÊU TỐC 1–2s qua Cloudflare Worker!', 'success');
    } else {
      toast(res.error || 'Không kích hoạt được Webhook', 'error');
    }
  };

  const handleDisableWebhook = async () => {
    setEnablingWebhook(true);
    const res = await apiRequest<{ webhook?: BotStatusResponse['webhook'] }>('deleteTelegramWebhook');
    setEnablingWebhook(false);
    if (res.ok) {
      setStatus((prev) => (prev ? { ...prev, webhook: res.webhook } : prev));
      toast('Đã tắt Webhook! Đang đồng bộ người dùng Telegram...', 'success');
      void handleSync(false);
    } else {
      toast(res.error || 'Không tắt được Webhook', 'error');
    }
  };

  const updateSub = async (sub: TelegramSubscriber, patch: Partial<TelegramSubscriber>) => {
    const res = await apiRequest<{ subscribers?: TelegramSubscriber[] }>('updateTelegramSubscriber', { ...sub, ...patch });
    if (res.ok) {
      if (res.subscribers) setLocalSubs(res.subscribers);
      else setLocalSubs((prev) => prev.map((x) => (x.chatId === sub.chatId ? { ...x, ...patch } : x)));
      toast(`Đã cập nhật ${sub.username ? `@${sub.username}` : sub.chatId}`, 'success');
    } else {
      toast(res.error || 'Không cập nhật được người nhận', 'error');
    }
  };

  const handleLinkUser = async (sub: TelegramSubscriber, userId: string) => {
    const res = await apiRequest<{ subscribers?: TelegramSubscriber[] }>('linkTelegramUser', {
      chatId: sub.chatId,
      userId,
    });
    if (res.ok) {
      if (res.subscribers) setLocalSubs(res.subscribers);
      else setLocalSubs((prev) => prev.map((x) => (x.chatId === sub.chatId ? { ...x, linkedUserId: userId } : x)));
      toast(userId ? 'Đã liên kết Telegram với tài khoản nhân viên!' : 'Đã bỏ liên kết tài khoản.', 'success');
    } else {
      toast(res.error || 'Không liên kết được tài khoản', 'error');
    }
  };

  const handleDeleteSub = async (sub: TelegramSubscriber) => {
    const ok = await confirm(
      'Xóa người dùng Telegram?',
      `Xóa "${sub.firstName || sub.username || sub.chatId}" (${sub.chatId}) khỏi danh sách nhận thông báo?`,
      { danger: true, confirmText: 'Xóa' }
    );
    if (!ok) return;
    const res = await apiRequest<{ subscribers?: TelegramSubscriber[] }>('deleteTelegramSubscriber', {
      chatId: sub.chatId,
    });
    if (res.ok) {
      if (res.subscribers) setLocalSubs(res.subscribers);
      else setLocalSubs((prev) => prev.filter((x) => x.chatId !== sub.chatId));
      toast('Đã xóa người nhận Telegram.', 'success');
    } else {
      toast(res.error || 'Không xóa được người nhận', 'error');
    }
  };

  const openCreateStaffModal = (sub: TelegramSubscriber) => {
    setCreateForSub(sub);
    const full = `${sub.firstName || ''} ${sub.lastName || ''}`.trim() || sub.username || 'Nhân viên';
    setStaffName(full);
    setStaffEmail(`tg_${sub.chatId}@orderqr.local`);
    if (isLeanMode) {
      setStaffRolePreset('kitchen');
      setStaffDept('Bếp / Pha chế');
      setStaffSteps(['kitchen']);
    } else {
      setStaffRolePreset('waiter');
      setStaffDept('Phục vụ');
      const allowed = activeSteps.map((s) => s.id);
      const defaults = ['receive', 'payment'].filter((id) => allowed.includes(id));
      setStaffSteps(defaults.length > 0 ? defaults : allowed.slice(0, 1));
    }
    setSendLinkNow(true);
  };

  const applyStaffPreset = (preset: 'kitchen' | 'waiter' | 'cashier') => {
    setStaffRolePreset(preset);
    const allowedIds = new Set(activeSteps.map((s) => s.id));
    const filtered = ROLE_PRESETS[preset].permissions.steps.filter((id) => allowedIds.has(id));
    setStaffSteps(filtered.length > 0 ? filtered : Array.from(allowedIds).slice(0, 1));
    setStaffDept(ROLE_PRESETS[preset].label);
  };

  const toggleStaffStep = (stepId: string) => {
    setStaffRolePreset('custom');
    setStaffSteps((prev) => (prev.includes(stepId) ? prev.filter((x) => x !== stepId) : [...prev, stepId]));
  };

  const handleCreateStaffSubmit = async () => {
    if (!createForSub) return;
    if (!staffName.trim()) {
      toast('Vui lòng nhập họ tên nhân viên', 'error');
      return;
    }
    if (staffSteps.length === 0) {
      toast('Vui lòng chọn ít nhất 1 quyền bước cho nhân viên', 'error');
      return;
    }
    setCreatingStaff(true);
    const res = await apiRequest<{
      users?: User[];
      subscribers?: TelegramSubscriber[];
      loginUrl?: string;
      sent?: boolean;
      sendError?: string;
    }>('createStaffFromTelegram', {
      chatId: createForSub.chatId,
      fullName: staffName.trim(),
      email: staffEmail.trim(),
      department: staffDept.trim() || 'Nhân viên',
      rolePreset: staffRolePreset,
      permissions: { steps: staffSteps, manageGeneral: false, adminAccounts: false },
      sendLink: sendLinkNow,
    });
    setCreatingStaff(false);

    if (!res.ok) {
      toast(res.error || 'Không tạo được tài khoản nhân viên', 'error');
      return;
    }
    if (res.users) setLocalUsers(res.users);
    if (res.subscribers) setLocalSubs(res.subscribers);
    setCreateForSub(null);
    if (res.sent) {
      toast(`Đã tạo TK "${staffName.trim()}" & gửi link đăng nhập qua Telegram!`, 'success');
    } else if (sendLinkNow && res.sendError) {
      toast(`Đã tạo TK thành công nhưng gửi Telegram lỗi: ${res.sendError}`, 'warning');
    } else {
      toast(`Đã tạo TK nhân viên "${staffName.trim()}"!`, 'success');
    }
    onRefresh();
  };

  const handleSendLoginLink = async (sub: TelegramSubscriber, rotate = false) => {
    if (rotate) {
      const ok = await confirm(
        'Đổi link đăng nhập mới?',
        'Link cũ nhân viên đang giữ sẽ hết hiệu lực ngay lập tức. Bot sẽ gửi link mới qua Telegram.',
        { confirmText: 'Đổi & Gửi link mới', danger: true }
      );
      if (!ok) return;
    }
    const res = await apiRequest<{ loginUrl?: string; rotated?: boolean }>('sendTelegramLoginLink', {
      chatId: sub.chatId,
      userId: sub.linkedUserId,
      rotate,
    });
    if (res.ok) {
      toast(rotate ? 'Đã đổi & gửi link đăng nhập mới qua Telegram!' : 'Đã gửi link đăng nhập qua Telegram!', 'success');
    } else {
      toast(res.error || 'Không gửi được link đăng nhập', 'error');
    }
  };

  const handleAddManual = async () => {
    if (!newChatId.trim()) {
      toast('Vui lòng nhập Chat ID Telegram', 'error');
      return;
    }
    const res = await apiRequest<{ subscribers?: TelegramSubscriber[] }>('addTelegramSubscriber', {
      chatId: newChatId.trim(),
      firstName: newName.trim() || 'Nhân viên',
      username: newUsername.trim().replace(/^@/, ''),
      status: 'approved',
      linkedUserId: newLinkedUserId,
    });
    if (res.ok) {
      if (res.subscribers) setLocalSubs(res.subscribers);
      setNewChatId('');
      setNewName('');
      setNewUsername('');
      setNewLinkedUserId('');
      setShowAddForm(false);
      toast('Đã thêm & duyệt người nhận Telegram!', 'success');
    } else {
      toast(res.error || 'Không thêm được Chat ID', 'error');
    }
  };

  const testCard = async () => {
    const res = await sendCard({
      eventType: 'report',
      badge: 'KIỂM TRA THÔNG BÁO',
      title: 'OrderQR Bot Connected',
      subtitle: 'Chụp ảnh HTML → PNG gửi Telegram thành công',
      lines: [
        { label: 'Trạng thái', value: status?.alive ? 'Bot đang sống (OK)' : 'Cần kiểm tra Bot' },
        { label: 'Bot', value: status?.bot?.username ? `@${status.bot.username}` : 'Chưa rõ' },
      ],
      totalText: 'OK • 200',
      caption: '🤖 Kiểm tra gửi ảnh Card PNG từ <b>OrderQR</b> thành công!',
    });
    if (res.ok) toast(`Đã gửi test card (${res.sent || 0} người nhận)!`, 'success');
    else toast(res.error || 'Gửi test thất bại', 'error');
  };

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    localSubs.forEach((s) => {
      if (s.status === 'pending') pending++;
      else if (s.status === 'approved') approved++;
      else rejected++;
    });
    return { all: localSubs.length, pending, approved, rejected };
  }, [localSubs]);

  const filteredSubs = useMemo(() => {
    if (filter === 'all') return localSubs;
    return localSubs.filter((s) => s.status === filter);
  }, [localSubs, filter]);

  const activeBotUsername = status?.bot?.username || botUsername || settings?.telegramBotUsername || '';

  return (
    <div className="space-y-6">
      {HiddenCardNode}

      {/* Bot Health Status & Config */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Cấu hình Telegram Bot</h2>
              <p className="text-xs text-slate-500">
                Dùng 1 Bot duy nhất cho cả 2 quy trình (Quán nhỏ & Quán tinh gọn) — mọi quyền duyệt do Admin kiểm soát.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void checkBotAlive(false)}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
            >
              <Activity className={`h-3.5 w-3.5 ${checking ? 'animate-pulse text-sky-600' : ''}`} />
              {checking ? 'Đang kiểm tra...' : 'Kiểm tra Bot'}
            </button>
            <button
              onClick={() => void handleSync(false)}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Đồng bộ /start
            </button>
            <button
              onClick={testCard}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" /> Gửi thử Card PNG
            </button>
          </div>
        </div>

        {/* Live Health Banner */}
        {checking && !status ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 flex items-center gap-2">
            <RefreshCw className="h-4 w-4 animate-spin text-sky-600" />
            Đang kiểm tra kết nối tới Telegram Bot...
          </div>
        ) : status?.alive ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-600" />
                </span>
                <span className="text-sm font-extrabold text-emerald-900">Bot đang hoạt động (Sống)</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                  @{status.bot?.username}
                </span>
              </div>
              {status.checkedAt && (
                <span className="text-[11px] text-emerald-700/80">
                  Kiểm tra lúc {formatTimeShort(status.checkedAt)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-emerald-900/85">
              <span>Tên Bot: <b>{status.bot?.firstName}</b></span>
              <span>Bot ID: <b>{status.bot?.id}</b></span>
              <span>
                Nhận 2 chiều:{' '}
                {status.webhook?.url ? (
                  <b className="text-amber-700">Webhook (GAS hay bị lỗi 302)</b>
                ) : (
                  <b className="text-emerald-700">Long-Polling 2 chiều (Ổn định, không lỗi 302)</b>
                )}
              </span>
            </div>
            {status.webhook?.lastErrorMessage && (
              <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                Lỗi Webhook gần nhất: <b>{status.webhook.lastErrorMessage}</b> — Google Apps Script trả về{' '}
                <code>302 Found</code> nên Telegram Webhook không theo redirect được. Hãy bấm nút{' '}
                <b>Tắt Webhook → Dùng Long-Polling</b> bên dưới.
              </div>
            )}
            {status.webhook?.url ? (
              <div className="rounded-lg bg-white/80 border border-slate-200 px-2.5 py-2 space-y-1.5 text-[11px]">
                <div className="text-slate-700 break-all">
                  <b>URL đang gắn:</b> {status.webhook.url}
                </div>
                {status.webhook.url.includes('script.google.com') ? (
                  <div className="text-rose-700 font-semibold">
                    Đang gắn trực tiếp GAS nên bị lỗi <code>302 Found</code>. Hãy bấm <b>Tắt Webhook → Dùng Polling</b> hoặc đổi sang URL Cloudflare Worker.
                  </div>
                ) : (
                  <div className="text-emerald-700 font-bold">
                    ⚡ Chế độ SIÊU TỐC 1–2s đang hoạt động (không còn lỗi 302)!
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2.5 space-y-2 text-[11px]">
                <div className="font-extrabold text-sky-900">
                  ⚡ Bật chế độ siêu tốc 1–2 giây (Cloudflare Worker miễn phí — tùy chọn)
                </div>
                <div className="flex flex-col sm:flex-row gap-1.5">
                  <input
                    value={workerUrl}
                    onChange={(e) => setWorkerUrl(e.target.value)}
                    placeholder="Dán link Worker: https://ten-worker.workers.dev"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleEnableWorkerWebhook()}
                    disabled={enablingWebhook}
                    className="shrink-0 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-60"
                  >
                    {enablingWebhook ? 'Đang bật...' : 'Kích hoạt siêu tốc'}
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {status.webhook?.url ? (
                <button
                  onClick={handleDisableWebhook}
                  disabled={enablingWebhook}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer disabled:opacity-60"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Tắt Webhook → Dùng Polling
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Đang chạy Polling 2.5s (không lỗi 302)
                </span>
              )}
              {activeBotUsername && (
                <a
                  href={`https://t.me/${activeBotUsername}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  Mở @{activeBotUsername}
                </a>
              )}
            </div>
          </div>
        ) : status?.configured ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 flex items-start gap-2.5">
            <WifiOff className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-800 space-y-0.5">
              <div className="font-extrabold">Bot không phản hồi / Token không hợp lệ</div>
              <div>{status.error || 'Vui lòng kiểm tra lại Bot Token từ @BotFather rồi bấm Lưu & Kiểm tra.'}</div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1">
            <div className="font-extrabold">Chưa cấu hình Telegram Bot</div>
            <p className="text-amber-800">
              1. Mở Telegram tìm <b>@BotFather</b> → gõ <code>/newbot</code> để lấy <b>Bot Token</b>.{' '}
              2. Dán token vào ô bên dưới và bấm <b>Lưu & Kiểm tra</b> (hệ thống tự lấy @username và kiểm tra Bot sống ngay).
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Bot Token (@BotFather) {status?.configured ? <span className="text-emerald-600">(đã lưu)</span> : null}
            </label>
            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder={status?.configured ? 'Để trống nếu giữ nguyên token cũ...' : '123456789:ABC-DEF...'}
                className="w-full rounded-xl border border-slate-300 pl-3 pr-9 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                title={showToken ? 'Ẩn token' : 'Hiện token'}
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Username Bot <span className="text-slate-400 font-normal">(tự lấy khi kiểm tra)</span>
            </label>
            <div className="flex gap-2">
              <input
                value={botUsername}
                onChange={(e) => setBotUsername(e.target.value)}
                placeholder="MyOrderQR_Bot"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                onClick={saveConfig}
                disabled={saving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {saving ? 'Đang kiểm tra...' : 'Lưu & Kiểm tra'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Edit Bot Profile, Avatar & Delete Config */}
      {status?.alive && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-sky-50 flex items-center justify-center">
                {status.bot?.avatarUrl ? (
                  <img
                    src={status.bot.avatarUrl}
                    alt="Bot Avatar"
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Bot className="h-7 w-7 text-sky-600" />
                )}
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Chỉnh sửa thông tin &amp; Avatar Bot
                </h3>
                <p className="text-xs text-slate-500">
                  Sửa trực tiếp tên, mô tả trên Telegram hoặc ngắt kết nối / đổi sang Bot khác.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100"
              >
                <Camera className="h-3.5 w-3.5" /> Đổi Avatar qua @BotFather
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => void handleDeleteBotConfig()}
                disabled={deletingBot}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" /> {deletingBot ? 'Đang xóa...' : 'Xóa / Ngắt kết nối Bot'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-2.5 text-[11px] text-sky-900">
            <b>Lưu ý đổi Avatar Bot:</b> Telegram không cho đổi ảnh đại diện Bot qua API tự động. Bạn bấm{' '}
            <b>Đổi Avatar qua @BotFather</b> → gửi lệnh <code>/setuserpic</code> → chọn{' '}
            <b>@{status.bot?.username}</b> → gửi ảnh logo quán là xong (sau đó bấm <b>Kiểm tra Bot</b> để cập nhật ảnh mới tại đây).
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên hiển thị Bot</label>
              <input
                value={editBotName}
                onChange={(e) => setEditBotName(e.target.value)}
                maxLength={64}
                placeholder="VD: OrderQR Quán A"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mô tả ngắn (About)</label>
              <input
                value={editBotShortDesc}
                onChange={(e) => setEditBotShortDesc(e.target.value)}
                maxLength={120}
                placeholder="VD: Nhận đơn & duyệt món tự động"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mô tả đầy đủ (hiện trước khi nhân viên bấm Start)
              </label>
              <textarea
                value={editBotDesc}
                onChange={(e) => setEditBotDesc(e.target.value)}
                maxLength={512}
                rows={2}
                placeholder="VD: Bot nhận thông báo đơn hàng QR và duyệt món dành riêng cho nhân viên quán."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSaveBotProfile()}
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-600 cursor-pointer disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {savingProfile ? 'Đang cập nhật...' : 'Lưu thông tin Bot lên Telegram'}
            </button>
          </div>
        </div>
      )}

      {/* Integrated Telegram User Approval & Account Linking Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Duyệt người dùng Telegram & Liên kết nhân viên ({counts.all})
              </h3>
              <p className="text-xs text-slate-500">
                Duyệt quyền nhận thông báo, chọn loại tin và liên kết trực tiếp với tài khoản nhân viên tại 1 nơi.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" /> Thêm Chat ID thủ công
            </button>
          </div>
        </div>

        {/* Manual Add Form */}
        {showAddForm && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3">
            <div className="text-xs font-extrabold text-sky-900">Thêm nhanh người nhận Telegram bằng Chat ID</div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                value={newChatId}
                onChange={(e) => setNewChatId(e.target.value)}
                placeholder="Chat ID (VD: 123456789)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Tên hiển thị (VD: Minh Bếp)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <input
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="@username (tùy chọn)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <select
                value={newLinkedUserId}
                onChange={(e) => setNewLinkedUserId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">-- Liên kết nhân viên (tùy chọn) --</option>
                {localUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({getRoleLabel(u)})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowAddForm(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={handleAddManual}
                className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-600 cursor-pointer"
              >
                Lưu & Duyệt ngay
              </button>
            </div>
          </div>
        )}

        {/* Filter Pills */}
        <div className="flex flex-wrap gap-2">
          {([
            { id: 'all', label: `Tất cả (${counts.all})` },
            { id: 'pending', label: `Chờ duyệt (${counts.pending})` },
            { id: 'approved', label: `Đã duyệt (${counts.approved})` },
            { id: 'rejected', label: `Từ chối (${counts.rejected})` },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                filter === tab.id
                  ? 'bg-slate-900 text-white'
                  : tab.id === 'pending' && counts.pending > 0
                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Subscriber List */}
        {filteredSubs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500 space-y-1">
            <div>
              {localSubs.length === 0
                ? 'Chưa có người dùng Telegram nào nhắn /start tới Bot.'
                : 'Không có người dùng nào trong mục lọc này.'}
            </div>
            {localSubs.length === 0 && (
              <div>
                Hãy bảo nhân viên mở Bot{' '}
                {activeBotUsername ? (
                  <a
                    href={`https://t.me/${activeBotUsername}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-sky-700 underline"
                  >
                    @{activeBotUsername}
                  </a>
                ) : (
                  <b>Bot của quán</b>
                )}{' '}
                và bấm <b>Start</b>, sau đó bấm <b>Đồng bộ /start</b> — hoặc dùng nút <b>Thêm Chat ID thủ công</b>.
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSubs.map((sub) => {
              const linkedUser = localUsers.find((u) => u.id === sub.linkedUserId);
              return (
                <div
                  key={sub.chatId}
                  className={`rounded-2xl border p-4 space-y-3 ${
                    sub.status === 'pending'
                      ? 'border-amber-300 bg-amber-50/40'
                      : sub.status === 'approved'
                      ? 'border-emerald-200 bg-white'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">
                          {sub.firstName} {sub.lastName}
                        </span>
                        <span className="text-xs text-slate-500">@{sub.username || sub.chatId}</span>
                        {linkedUser && (
                          <span className="rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                            {linkedUser.fullName} • {getRoleLabel(linkedUser)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">Chat ID: {sub.chatId}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          sub.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : sub.status === 'pending'
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {sub.status === 'approved' ? 'Đã duyệt' : sub.status === 'pending' ? 'Chờ duyệt' : 'Từ chối'}
                      </span>
                      {sub.status !== 'approved' && (
                        <button
                          onClick={() => updateSub(sub, { status: 'approved' })}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt
                        </button>
                      )}
                      {sub.status !== 'rejected' && (
                        <button
                          onClick={() => updateSub(sub, { status: 'rejected' })}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Từ chối
                        </button>
                      )}
                      <button
                        onClick={() => void handleDeleteSub(sub)}
                        className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                        title="Xóa người nhận này"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Link Staff Account OR Create Staff Account + Magic Login Link */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-slate-600">Tài khoản nhân viên:</span>
                      <select
                        value={sub.linkedUserId || ''}
                        onChange={(e) => void handleLinkUser(sub, e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium"
                      >
                        <option value="">-- Chưa liên kết tài khoản --</option>
                        {localUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName} — {getRoleLabel(u)} ({u.email})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!linkedUser ? (
                        <button
                          onClick={() => openCreateStaffModal(sub)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                        >
                          <UserPlus className="h-3.5 w-3.5" /> Tạo TK & Gửi link login
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => void handleSendLoginLink(sub, false)}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700 cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5" /> Gửi link đăng nhập
                          </button>
                          <button
                            onClick={() => void handleSendLoginLink(sub, true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                            title="Thu hồi link cũ và gửi link mới"
                          >
                            Đổi link mới
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Notification Checkboxes */}
                  <div className="flex flex-wrap gap-4 text-xs text-slate-700 pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!sub.notifyNewOrder}
                        onChange={(e) => updateSub(sub, { notifyNewOrder: e.target.checked })}
                      />
                      Đơn QR mới
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!sub.notifyStep}
                        onChange={(e) => updateSub(sub, { notifyStep: e.target.checked })}
                      />
                      Chuyển bước / Ra món
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!sub.notifyIssue}
                        onChange={(e) => updateSub(sub, { notifyIssue: e.target.checked })}
                      />
                      Sự cố / Quá SLA
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!sub.notifyReport}
                        onChange={(e) => updateSub(sub, { notifyReport: e.target.checked })}
                      />
                      Báo cáo chốt ca
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal tạo tài khoản nhân viên & gửi link đăng nhập từ Telegram */}
      {createForSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">Tạo TK nhân viên từ Telegram</h4>
                <p className="text-xs text-slate-500">
                  @{createForSub.username || createForSub.chatId} • ID: {createForSub.chatId}
                </p>
              </div>
              <button
                onClick={() => setCreateForSub(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Họ tên nhân viên</label>
                <input
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email định danh</label>
                  <input
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Bộ phận / Ca</label>
                  <input
                    value={staffDept}
                    onChange={(e) => setStaffDept(e.target.value)}
                    placeholder="VD: Ca sáng"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Vai trò nhanh {isLeanMode ? '(Chế độ Quán tinh gọn: chỉ Bếp/Pha chế)' : ''}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(isLeanMode ? (['kitchen'] as const) : (['waiter', 'kitchen', 'cashier'] as const)).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => applyStaffPreset(p)}
                      className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer border ${
                        staffRolePreset === p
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
                <label className="block font-semibold text-slate-700 mb-1.5">Quyền bước xử lý đơn</label>
                <div className="flex flex-wrap gap-2">
                  {activeSteps.map((st) => {
                    const checked = staffSteps.includes(st.id);
                    return (
                      <label
                        key={st.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 cursor-pointer font-semibold ${
                          checked
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <input type="checkbox" checked={checked} onChange={() => toggleStaffStep(st.id)} />
                        {st.name}
                      </label>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendLinkNow}
                  onChange={(e) => setSendLinkNow(e.target.checked)}
                />
                <span className="text-sky-900 font-semibold">
                  Gửi ngay nút <b>Mở hệ thống làm việc</b> (tự đăng nhập đúng TK) qua Telegram
                </span>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5 bg-slate-50">
              <button
                onClick={() => setCreateForSub(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                onClick={() => void handleCreateStaffSubmit()}
                disabled={creatingStaff}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-600 cursor-pointer disabled:opacity-60"
              >
                {creatingStaff ? 'Đang tạo...' : 'Tạo TK & Gửi link'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
