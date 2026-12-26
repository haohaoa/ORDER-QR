import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

interface DialogState {
  type: 'alert' | 'confirm' | 'prompt';
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  placeholder?: string;
  defaultValue?: string;
  resolve: (value: unknown) => void;
}

interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

interface DialogContextValue {
  alert: (title: string, message: string) => Promise<void>;
  confirm: (title: string, message: string, options?: { confirmText?: string; cancelText?: string; danger?: boolean }) => Promise<boolean>;
  prompt: (title: string, message: string, options?: { placeholder?: string; defaultValue?: string; confirmText?: string }) => Promise<string | null>;
  toast: (message: string, type?: ToastItem['type']) => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

const renderDialogMessage = (raw: string) => {
  const blocks = raw.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  if (blocks.length <= 1 && !raw.includes('\n')) {
    return (
      <p className="mt-2 text-center text-sm leading-relaxed text-slate-600">{raw}</p>
    );
  }
  return (
    <div className="mt-3.5 space-y-2.5 text-left">
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        const isDetailBox =
          lines.length > 0 &&
          (lines.some((l) => l.startsWith('•')) ||
            (bIdx === 0 && lines.every((l) => l.includes(':') && l.length < 80)));

        if (isDetailBox) {
          return (
            <div
              key={bIdx}
              className="rounded-2xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 space-y-1.5"
            >
              {lines.map((line, lIdx) => {
                if (line.startsWith('•')) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 text-[13px] font-semibold text-slate-800">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                      <span>{line.slice(1).trim()}</span>
                    </div>
                  );
                }
                const colonIdx = line.indexOf(':');
                if (colonIdx > 0 && colonIdx < 28) {
                  const label = line.slice(0, colonIdx).trim();
                  const val = line.slice(colonIdx + 1).trim();
                  if (!val) {
                    return (
                      <div key={lIdx} className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pt-0.5">
                        {label}
                      </div>
                    );
                  }
                  return (
                    <div key={lIdx} className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="text-slate-500 shrink-0">{label}</span>
                      <span className="font-bold text-slate-900 text-right">{val}</span>
                    </div>
                  );
                }
                return (
                  <div key={lIdx} className="text-[13px] text-slate-700">
                    {line}
                  </div>
                );
              })}
            </div>
          );
        }

        return (
          <p key={bIdx} className="text-center text-[13px] leading-relaxed text-slate-500 whitespace-pre-line">
            {block}
          </p>
        );
      })}
    </div>
  );
};

export const AppDialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev.slice(-2), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  const alert = useCallback((title: string, message: string) => {
    return new Promise<void>((resolve) => {
      setDialog({ type: 'alert', title, message, resolve: () => resolve() });
    });
  }, []);

  const confirm = useCallback(
    (title: string, message: string, options?: { confirmText?: string; cancelText?: string; danger?: boolean }) => {
      return new Promise<boolean>((resolve) => {
        setDialog({
          type: 'confirm',
          title,
          message,
          confirmText: options?.confirmText,
          cancelText: options?.cancelText,
          danger: options?.danger,
          resolve: (v) => resolve(Boolean(v)),
        });
      });
    },
    []
  );

  const prompt = useCallback(
    (title: string, message: string, options?: { placeholder?: string; defaultValue?: string; confirmText?: string }) => {
      setInputValue(options?.defaultValue || '');
      return new Promise<string | null>((resolve) => {
        setDialog({
          type: 'prompt',
          title,
          message,
          placeholder: options?.placeholder,
          confirmText: options?.confirmText,
          resolve: (v) => resolve(v === null ? null : String(v)),
        });
      });
    },
    []
  );

  const close = (result: unknown) => {
    if (dialog) {
      dialog.resolve(result);
      setDialog(null);
    }
  };

  return (
    <DialogContext.Provider value={{ alert, confirm, prompt, toast }}>
      {children}

      {/* Modal dialog tùy biến */}
      <AnimatePresence>
        {dialog && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => close(dialog.type === 'confirm' ? false : dialog.type === 'prompt' ? null : undefined)}
              className="absolute inset-0 bg-slate-950/56 backdrop-blur-md"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="relative z-10 w-full max-w-[400px] overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-[0_24px_60px_rgba(15,23,42,0.22)]"
            >
              <div className="flex flex-col items-center text-center">
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-2xl ring-4 ${
                    dialog.danger
                      ? 'bg-rose-50 text-rose-600 ring-rose-500/10'
                      : 'bg-amber-50 text-amber-600 ring-amber-500/10'
                  }`}
                >
                  {dialog.danger ? <AlertTriangle className="h-6 w-6" /> : <Info className="h-6 w-6" />}
                </div>
                <h3 className="mt-3.5 text-base sm:text-[17px] font-extrabold tracking-tight text-slate-900">
                  {dialog.title}
                </h3>
              </div>

              {renderDialogMessage(dialog.message)}

              {dialog.type === 'prompt' && (
                <textarea
                  autoFocus
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={dialog.placeholder || 'Nhập nội dung...'}
                  rows={3}
                  className="mt-4 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-200"
                />
              )}

              <div className={`mt-5 grid gap-2.5 ${dialog.type !== 'alert' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {dialog.type !== 'alert' && (
                  <button
                    onClick={() => close(dialog.type === 'confirm' ? false : null)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    {dialog.cancelText || 'Hủy'}
                  </button>
                )}
                <button
                  onClick={() => close(dialog.type === 'confirm' ? true : dialog.type === 'prompt' ? inputValue : undefined)}
                  className={`rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-xs transition cursor-pointer active:scale-[0.98] ${
                    dialog.danger
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-slate-900 hover:bg-amber-600'
                  }`}
                >
                  {dialog.confirmText || (dialog.type === 'alert' ? 'Đã hiểu' : 'Xác nhận')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toasts — đặt dưới header trên desktop để không che nút Chuông/Đồng bộ và không che nút Gửi đơn ở đáy */}
      <div className="fixed top-14 sm:top-[68px] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-5 z-[110] flex flex-col items-center sm:items-end gap-1.5 max-w-sm w-[calc(100%-1.5rem)] pointer-events-none no-print">
        <AnimatePresence>
          {toasts.map((t) => {
            const styles = {
              success: 'bg-emerald-950/95 text-emerald-50 border-emerald-600/80',
              error: 'bg-rose-950/95 text-rose-50 border-rose-600/80',
              warning: 'bg-amber-950/95 text-amber-50 border-amber-600/80',
              info: 'bg-slate-900/95 text-slate-50 border-slate-700',
            }[t.type];
            const Icon = {
              success: CheckCircle2,
              error: XCircle,
              warning: AlertTriangle,
              info: Info,
            }[t.type];
            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: -12, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                transition={{ duration: 0.16 }}
                className={`pointer-events-auto flex items-center gap-2 rounded-full border px-3.5 py-2 shadow-xl backdrop-blur-md text-xs font-medium w-fit max-w-full ${styles}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate leading-snug">{t.message}</span>
                <button
                  onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                  className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                >
                  <X className="h-3 w-3" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </DialogContext.Provider>
  );
};

export function useDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error('useDialog must be used inside AppDialogProvider');
  return ctx;
}
