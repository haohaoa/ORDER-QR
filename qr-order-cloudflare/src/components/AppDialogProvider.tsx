import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { subscribeMutationLoading, type MutationLoadingState } from '../services/api';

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

export const AppDialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [loadingState, setLoadingState] = useState<MutationLoadingState>({
    active: false,
    count: 0,
    label: '',
  });

  useEffect(() => subscribeMutationLoading(setLoadingState), []);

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
              initial={{ opacity: 0, scale: 0.94, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              transition={{ duration: 0.16 }}
              className="relative z-10 w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200"
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    dialog.danger ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'
                  }`}
                >
                  {dialog.danger ? <AlertTriangle className="h-5 w-5" /> : <Info className="h-5 w-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-slate-900">{dialog.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 whitespace-pre-line">{dialog.message}</p>
                </div>
              </div>

              {dialog.type === 'prompt' && (
                <textarea
                  autoFocus
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={dialog.placeholder || 'Nhập nội dung...'}
                  rows={3}
                  className="mt-4 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200"
                />
              )}

              <div className="mt-6 flex items-center justify-end gap-2.5">
                {dialog.type !== 'alert' && (
                  <button
                    onClick={() => close(dialog.type === 'confirm' ? false : null)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    {dialog.cancelText || 'Hủy'}
                  </button>
                )}
                <button
                  onClick={() => close(dialog.type === 'confirm' ? true : dialog.type === 'prompt' ? inputValue : undefined)}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold text-white transition cursor-pointer ${
                    dialog.danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  {dialog.confirmText || (dialog.type === 'alert' ? 'Đã hiểu' : 'Xác nhận')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Global Mutation Loading Overlay — khóa nhấp liên tục trên toàn hệ thống */}
      <AnimatePresence>
        {loadingState.active && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/52 backdrop-blur-md cursor-wait pointer-events-auto select-none"
            aria-busy="true"
            aria-live="polite"
          >
            {/* Animated top progress bar */}
            <div className="fixed top-0 left-0 right-0 h-1 overflow-hidden bg-slate-900/20">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '100%' }}
                transition={{ repeat: Infinity, duration: 1.05, ease: 'easeInOut' }}
                className="h-full w-1/2 bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500"
              />
            </div>

            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="mx-4 flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-2xl"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-slate-900">{loadingState.label}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Vui lòng chờ giây lát, tránh nhấn liên tục...
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toasts — mobile đặt phía trên, desktop đặt góc dưới phải để không bao giờ che nút header (Chuông / Đồng bộ) */}
      <div className="fixed top-14 sm:top-auto sm:bottom-5 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-5 z-[110] flex flex-col items-center sm:items-end gap-1.5 max-w-sm w-[calc(100%-1.5rem)] pointer-events-none no-print">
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
