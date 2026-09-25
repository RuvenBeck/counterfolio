import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { TriangleAlert } from 'lucide-react';
import { Button } from './ui';

interface ConfirmRequest { title: string; description: string; confirmLabel: string; destructive: boolean }
type ConfirmFn = (request: ConfirmRequest) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Promise-based confirmation. Removing a Steam account previously destroyed it, its holdings and
 * its stored session on a single unguarded click with no error path. `@radix-ui/react-dialog`
 * was already a dependency and imported nowhere.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [settle, setSettle] = useState<((result: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((next) => {
    setRequest(next);
    return new Promise<boolean>((resolve) => setSettle(() => resolve));
  }, []);

  const answer = useCallback((result: boolean) => { settle?.(result); setSettle(null); setRequest(null); }, [settle]);
  const value = useMemo(() => confirm, [confirm]);

  return <ConfirmContext.Provider value={value}>{children}
    <Dialog.Root open={request !== null} onOpenChange={(open) => { if (!open) answer(false); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[440px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/10 bg-[#141824] p-6 shadow-[0_30px_90px_rgba(0,0,0,.6)]">
          <div className="flex items-start gap-4">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-400/10 text-rose-300"><TriangleAlert className="size-5" /></div>
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold text-white">{request?.title}</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm leading-6 text-slate-400">{request?.description}</Dialog.Description>
            </div>
          </div>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => answer(false)}>Cancel</Button>
            <Button variant={request?.destructive ? 'danger' : 'primary'} onClick={() => answer(true)}>{request?.confirmLabel}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </ConfirmContext.Provider>;
}

export function useConfirm() {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useConfirm must be used inside <ConfirmProvider>');
  return context;
}
