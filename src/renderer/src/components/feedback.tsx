import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from './ui';

type Tone = 'success' | 'error' | 'info';
interface Toast { id: number; tone: Tone; message: string; detail?: string }

const ToastContext = createContext<{ push: (tone: Tone, message: string, detail?: string) => void } | null>(null);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside <ToastProvider>');
  return context;
}

/**
 * Single global notification channel. The views had three separate inline banners, none of them
 * dismissible, and several actions were fire-and-forget promises with no error path at all —
 * a failed sync or export simply vanished.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);
  const push = useCallback((tone: Tone, message: string, detail?: string) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { id, tone, message, detail }]);
  }, []);

  const value = useMemo(() => ({ push }), [push]);

  return <ToastContext.Provider value={value}>{children}
    <div className="pointer-events-none fixed bottom-6 right-6 z-50 flex w-[380px] flex-col gap-2">
      {toasts.map((toast) => <ToastRow key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />)}
    </div>
  </ToastContext.Provider>;
}

function ToastRow({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  useEffect(() => { const timer = setTimeout(onDismiss, toast.tone === 'error' ? 9_000 : 4_500); return () => clearTimeout(timer); }, [toast, onDismiss]);
  const styles = { success: 'border-emerald-400/20 bg-emerald-400/[.07] text-emerald-200', error: 'border-rose-400/20 bg-rose-400/[.07] text-rose-200', info: 'border-white/10 bg-[#151923] text-slate-200' };
  const icons = { success: <CheckCircle2 className="size-4 shrink-0" />, error: <AlertTriangle className="size-4 shrink-0" />, info: <Info className="size-4 shrink-0" /> };
  return <div className={cn('pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-[0_18px_50px_rgba(0,0,0,.45)] backdrop-blur-xl', styles[toast.tone])}>
    <span className="mt-0.5">{icons[toast.tone]}</span>
    <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{toast.message}</p>{toast.detail ? <p className="mt-1 break-words text-xs leading-5 opacity-75">{toast.detail}</p> : null}</div>
    <button onClick={onDismiss} aria-label="Dismiss" className="shrink-0 rounded-md p-0.5 opacity-50 transition hover:opacity-100"><X className="size-4" /></button>
  </div>;
}
