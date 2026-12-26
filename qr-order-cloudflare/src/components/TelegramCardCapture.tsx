import React, { useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { apiRequest } from '../services/api';
import { formatDateTime, formatVnd } from '../utils/format';

export interface TelegramCardPayload {
  eventType: 'new_order' | 'step' | 'issue' | 'report';
  badge: string;
  title: string;
  subtitle: string;
  lines: { label: string; value: string }[];
  totalText?: string;
  footer?: string;
  caption: string;
}

export function useTelegramCardSender() {
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardData, setCardData] = useState<TelegramCardPayload | null>(null);

  const sendCard = async (payload: TelegramCardPayload) => {
    setCardData(payload);
    // Đợi DOM render xong thẻ HTML off-screen
    await new Promise((r) => setTimeout(r, 80));

    let imageBase64 = '';
    try {
      if (cardRef.current) {
        imageBase64 = await toPng(cardRef.current, {
          cacheBust: true,
          pixelRatio: 2,
          backgroundColor: '#0f172a',
        });
      }
    } catch {
      imageBase64 = '';
    }

    const res = await apiRequest('sendTelegramCard', {
      eventType: payload.eventType,
      caption: payload.caption,
      imageBase64,
    });
    setCardData(null);
    return { ...res, previewDataUrl: imageBase64 };
  };

  const HiddenCardNode = cardData ? (
    <div
      style={{
        position: 'fixed',
        left: '-9999px',
        top: 0,
        width: '440px',
        pointerEvents: 'none',
        zIndex: -1,
      }}
    >
      <div
        ref={cardRef}
        className="w-[440px] rounded-2xl bg-slate-900 p-6 text-slate-50 border border-slate-700 font-sans"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <span
              className={`inline-block rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
                cardData.eventType === 'issue'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  : cardData.eventType === 'new_order'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              }`}
            >
              {cardData.badge}
            </span>
            <h2 className="mt-2 text-xl font-extrabold tracking-tight text-white">{cardData.title}</h2>
            <p className="mt-0.5 text-sm text-slate-400">{cardData.subtitle}</p>
          </div>
          <div className="text-right text-xs text-slate-400">
            <div className="font-bold text-amber-400">OrderQR</div>
            <div className="mt-1">{formatDateTime(new Date().toISOString())}</div>
          </div>
        </div>

        <div className="mt-4 space-y-2.5">
          {cardData.lines.map((line, i) => (
            <div key={i} className="flex items-start justify-between gap-4 text-sm">
              <span className="text-slate-400 shrink-0">{line.label}</span>
              <span className="font-semibold text-slate-100 text-right">{line.value}</span>
            </div>
          ))}
        </div>

        {cardData.totalText && (
          <div className="mt-5 flex items-center justify-between rounded-xl bg-slate-800/80 px-4 py-3 border border-slate-700">
            <span className="text-xs uppercase tracking-wider text-slate-400">Tổng cộng</span>
            <span className="text-lg font-extrabold text-amber-400">{cardData.totalText}</span>
          </div>
        )}

        <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
          <span>{cardData.footer || 'Gửi tự động từ hệ thống OrderQR'}</span>
          <span>GAS + Telegram</span>
        </div>
      </div>
    </div>
  ) : null;

  return { sendCard, HiddenCardNode };
}

export function buildNewOrderCardPayload(order: {
  orderCode: string;
  tableName: string;
  guestName: string;
  items: { name: string; quantity: number; selectedOptions?: string[] }[];
  total: number;
  note?: string;
}): TelegramCardPayload {
  const itemSummary = order.items.map((it) => `${it.quantity}x ${it.name}`).join(', ');
  return {
    eventType: 'new_order',
    badge: 'ĐƠN HÀNG QR MỚI',
    title: order.orderCode,
    subtitle: `${order.tableName} • ${order.guestName}`,
    lines: order.items.slice(0, 6).map((it) => ({
      label: `${it.quantity}x`,
      value: it.name + (it.selectedOptions?.length ? ` (${it.selectedOptions.join(', ')})` : ''),
    })),
    totalText: formatVnd(order.total),
    footer: order.note ? `Ghi chú: ${order.note}` : 'Không có ghi chú thêm',
    caption: `🛎 <b>ĐƠN MỚI ${order.orderCode}</b>\nBàn: ${order.tableName}\nKhách: ${order.guestName}\nMón: ${itemSummary}\nTổng: <b>${formatVnd(order.total)}</b>`,
  };
}
