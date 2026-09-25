import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { AlertTriangle, Eye, KeyRound, Plus, RefreshCw, Shield, Trash2, UserRound } from 'lucide-react';
import type { SteamAccount } from '@/shared/types';
import { formatDate, formatMoney } from '../lib/format';
import { Badge, Button, Card, EmptyState, Input } from './ui';
import { useToast } from './feedback';
import { useConfirm } from './ConfirmDialog';

export function AccountsView({ accounts, currency, language, onAddWatch, onRemove, onSync, onConnected }: {
  accounts: SteamAccount[]; currency: string; language: string;
  onAddWatch: (steamId: string, name?: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onSync: (id: string) => Promise<void>;
  onConnected: () => Promise<void>;
}) {
  const { t } = useTranslation(); const toast = useToast(); const confirm = useConfirm();
  const [steamId, setSteamId] = useState(''); const [name, setName] = useState('');
  const [qr, setQr] = useState<{ sessionId: string; qrUrl: string }>();
  // Separate slots: the single `loading` state used to be both a boolean and a key, so adding
  // a watch account disabled the per-row sync buttons and vice versa.
  const [adding, setAdding] = useState(false); const [syncingId, setSyncingId] = useState<string>(); const [startingQr, setStartingQr] = useState(false);

  useEffect(() => {
    if (!qr) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const result = await window.counterfolio.pollQrLogin(qr.sessionId);
        if (cancelled) return;
        if (result.status === 'approved') { clearInterval(timer); setQr(undefined); toast.push('success', t('accountsTitle')); await onConnected(); }
        else if (result.status === 'expired') { clearInterval(timer); setQr(undefined); toast.push('error', t('qrExpired')); }
      } catch (error) {
        // Without this the interval kept firing forever on a rejected IPC call and the user
        // stared at a QR code that would never resolve.
        if (cancelled) return;
        clearInterval(timer); setQr(undefined);
        toast.push('error', t('qrExpired'), error instanceof Error ? error.message : String(error));
      }
    }, 1800);
    return () => { cancelled = true; clearInterval(timer); };
  }, [qr, onConnected, t, toast]);

  const startQr = async () => {
    setStartingQr(true);
    try { setQr(await window.counterfolio.beginQrLogin()); }
    catch (error) { toast.push('error', t('startQr'), error instanceof Error ? error.message : String(error)); }
    finally { setStartingQr(false); }
  };

  const addWatch = async () => {
    setAdding(true);
    try { await onAddWatch(steamId, name); setSteamId(''); setName(''); }
    catch (error) { toast.push('error', t('addWatch'), error instanceof Error ? error.message : String(error)); }
    finally { setAdding(false); }
  };

  const syncOne = async (account: SteamAccount) => {
    setSyncingId(account.id);
    try { await onSync(account.id); }
    catch (error) { toast.push('error', account.displayName, error instanceof Error ? error.message : String(error)); }
    finally { setSyncingId(undefined); }
  };

  const removeOne = async (account: SteamAccount) => {
    const ok = await confirm({
      title: t('removeAccountConfirm', { name: account.displayName }),
      description: t('removeAccountBody'),
      confirmLabel: t('removeConfirm'),
      destructive: true
    });
    if (!ok) return;
    try { await onRemove(account.id); toast.push('info', t('removeConfirm'), account.displayName); }
    catch (error) { toast.push('error', t('removeConfirm'), error instanceof Error ? error.message : String(error)); }
  };

  return <div className="space-y-5">
    <div><h2 className="text-2xl font-semibold tracking-tight text-white">{t('accountsTitle')}</h2><p className="mt-1 text-sm text-slate-500">{t('accountsSubtitle')}</p></div>

    <div className="grid grid-cols-2 gap-4">
      <Card className="p-5">
        <div className="flex items-start gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-violet-400/10 text-violet-300"><KeyRound className="size-5" /></div>
          <div><h3 className="font-semibold text-white">{t('connectOwn')}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{t('qrHint')}</p></div>
        </div>
        {qr
          ? <div className="mt-5 flex items-center gap-5 rounded-2xl border border-violet-400/20 bg-white p-4 text-slate-900">
            <QRCodeSVG value={qr.qrUrl} size={140} />
            <div><p className="font-semibold">{t('scanAndApprove')}</p><p className="mt-2 max-w-xs text-xs leading-5 text-slate-600">{t('qrHowTo')}</p>
              <Button className="mt-3" variant="danger" onClick={() => setQr(undefined)}>{t('cancel')}</Button>
            </div>
          </div>
          : <Button className="mt-5" loading={startingQr} onClick={() => void startQr()}><Shield className="size-4" />{t('startQr')}</Button>}
      </Card>

      <Card className="p-5">
        <div className="flex items-start gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-sky-400/10 text-sky-300"><Eye className="size-5" /></div>
          <div><h3 className="font-semibold text-white">{t('addWatch')}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{t('watchHint')}</p></div>
        </div>
        <div className="mt-5 grid grid-cols-[1.35fr_1fr_auto] gap-2">
          <Input value={steamId} onChange={(event) => setSteamId(event.target.value.trim())} placeholder={t('steamId')} />
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('displayNameOptional')} />
          <Button loading={adding} disabled={!/^7656119\d{10}$/.test(steamId)} onClick={() => void addWatch()}><Plus className="size-4" />{t('add')}</Button>
        </div>
      </Card>
    </div>

    <Card className="overflow-hidden">
      {accounts.length
        ? <div>{accounts.map((account) => <div key={account.id} className="flex items-center gap-4 border-b border-white/[.055] px-5 py-4 last:border-0">
          <div className="grid size-12 place-items-center overflow-hidden rounded-2xl bg-white/[.05]">
            {account.avatarUrl ? <img src={account.avatarUrl} className="size-full object-cover" alt="" /> : <UserRound className="size-5 text-slate-500" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="font-semibold text-slate-200">{account.displayName}</p>
              <Badge tone={account.kind === 'own' ? 'violet' : 'neutral'}>{account.kind === 'own' ? 'own' : 'watch'}</Badge>
              <Badge tone={account.status === 'ok' ? 'green' : account.status === 'error' ? 'red' : account.status === 'warning' ? 'amber' : 'neutral'}>{account.status}</Badge>
            </div>
            <p className="mt-1 text-xs text-slate-600">{account.steamId} · {t('lastSync', { date: formatDate(account.lastSyncAt, language) })}</p>
          </div>
          <div className="text-right">
            <p className="font-semibold text-white">{formatMoney(account.valueMinor, currency, language)}</p>
            <p className="mt-1 text-xs text-slate-600">{account.itemCount} {t('assets')}</p>
          </div>
          <Button variant="secondary" loading={syncingId === account.id} onClick={() => void syncOne(account)}><RefreshCw className="size-4" />{t('sync')}</Button>
          <Button variant="ghost" aria-label={`${t('removeConfirm')}: ${account.displayName}`} onClick={() => void removeOne(account)}><Trash2 className="size-4" /></Button>
        </div>)}</div>
        : <EmptyState icon={<UserRound />} title={t('noAccounts')} text={t('noAccountsText')} />}
    </Card>

    <div className="rounded-xl border border-amber-400/15 bg-amber-400/[.045] p-4">
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-300" />
        <div><p className="text-xs font-semibold text-amber-200">{t('privateConnector')}</p><p className="mt-1 text-xs leading-5 text-slate-500">{t('privateConnectorText')}</p></div>
      </div>
    </div>
  </div>;
}
