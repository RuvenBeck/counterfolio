// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ConfirmProvider, useConfirm } from '@/renderer/src/components/ConfirmDialog';
import { ToastProvider, useToast } from '@/renderer/src/components/feedback';
import { InventoryView } from '@/renderer/src/components/InventoryView';
import { TradePlannerView } from '@/renderer/src/components/TradePlannerView';
import { SettingsView } from '@/renderer/src/components/SettingsView';
import { ReviewView } from '@/renderer/src/components/ReviewView';
import { PortfoliosView } from '@/renderer/src/components/PortfoliosView';
import { ErrorBoundary } from '@/renderer/src/components/ErrorBoundary';
import { Button } from '@/renderer/src/components/ui';
import i18n from '@/renderer/src/i18n';
import type { AppSettings, Holding, SteamAccount, TradePlan } from '@/shared/types';

beforeEach(async () => { await i18n.changeLanguage('en'); });
afterEach(cleanup);

const wrap = (ui: React.ReactNode) => <ConfirmProvider><ToastProvider>{ui}</ToastProvider></ConfirmProvider>;

const holding = (overrides: Partial<Holding> = {}): Holding => ({
  id: 'h1', accountId: 'a1', accountName: 'Main', steamAssetId: '1',
  marketHashName: 'AK-47 | Redline (Field-Tested)', displayName: 'AK-47 | Redline (Field-Tested)',
  category: 'Weapon', location: 'Steam Inventory', quantity: 1, tradable: true,
  acquisitionSource: 'inventory_sync', costBasisMinor: 5000, fairValueAtAcquisitionMinor: 5000,
  currentValueMinor: 8000, currency: 'EUR', priceProvider: 'steam', priceQuality: 'live',
  status: 'active', tags: [], ...overrides
});

const account = (overrides: Partial<SteamAccount> = {}): SteamAccount => ({
  id: 'a1', steamId: '76561198000000001', displayName: 'Main', kind: 'own',
  privateConnectorEnabled: true, status: 'ok', itemCount: 1, valueMinor: 8000, ...overrides
});

const settings = (overrides: Partial<AppSettings> = {}): AppSettings => ({
  language: 'en', currency: 'EUR', startWithWindows: false,
  publicSyncMinutes: 15, privateSyncMinutes: 60, priceSyncMinutes: 30, storageSyncHours: 24,
  providerPriority: ['steam'], privateConnectorAcknowledged: false, pricingBatchSize: 25, ...overrides
});

describe('Button', () => {
  it('stays disabled while loading even if a caller passes disabled={false}', () => {
    // `disabled` used to stay inside the rest props and be spread after the computed value, so
    // an explicit `disabled={false}` re-enabled a button mid-request.
    render(<Button loading disabled={false}>Save</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('shows a spinner and disables itself while loading', () => {
    const { container } = render(<Button loading>Save</Button>);
    expect(container.querySelector('.animate-spin')).toBeTruthy();
    expect(screen.getByRole('button')).toBeDisabled();
  });
});

describe('ConfirmDialog', () => {
  function Trigger({ onResult }: { onResult: (value: boolean) => void }) {
    const confirm = useConfirm();
    return <button onClick={async () => onResult(await confirm({ title: 'Remove Main?', description: 'Deletes everything.', confirmLabel: 'Remove', destructive: true }))}>open</button>;
  }

  it('resolves true only when the destructive action is confirmed', async () => {
    const onResult = vi.fn();
    render(wrap(<Trigger onResult={onResult} />));
    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByText('Remove Main?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
  });

  it('resolves false on cancel', async () => {
    const onResult = vi.fn();
    render(wrap(<Trigger onResult={onResult} />));
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
  });
});

describe('ToastProvider', () => {
  function Trigger() {
    const toast = useToast();
    return <button onClick={() => toast.push('error', 'Sync failed', 'Steam 503')}>fire</button>;
  }

  it('surfaces a message with its detail', async () => {
    render(wrap(<Trigger />));
    fireEvent.click(screen.getByText('fire'));
    expect(await screen.findByText('Sync failed')).toBeInTheDocument();
    expect(screen.getByText('Steam 503')).toBeInTheDocument();
  });
});

describe('InventoryView', () => {
  const props = { accounts: [account()], currency: 'EUR', language: 'en' };

  it('shows the tradable flag that Steam reports', () => {
    render(wrap(<InventoryView {...props} holdings={[holding({ tradable: true }), holding({ id: 'h2', displayName: 'Locked Item', tradable: false })]} onAddManual={vi.fn()} />));
    expect(screen.getAllByText('tradable')).toHaveLength(1);
    expect(screen.getByText('not tradable')).toBeInTheDocument();
  });

  it('filters by search text and by category', () => {
    render(wrap(<InventoryView {...props} holdings={[holding(), holding({ id: 'h2', displayName: 'AWP | Dragon Lore', category: 'Sniper' })]} onAddManual={vi.fn()} />));
    fireEvent.change(screen.getByPlaceholderText(/Search by item/), { target: { value: 'dragon' } });
    expect(screen.queryByText('AK-47 | Redline (Field-Tested)')).not.toBeInTheDocument();
    expect(screen.getByText('AWP | Dragon Lore')).toBeInTheDocument();
  });

  it('shows the empty state when nothing matches', () => {
    render(wrap(<InventoryView {...props} holdings={[]} onAddManual={vi.fn()} />));
    expect(screen.getByText('No matching holdings')).toBeInTheDocument();
  });

  it('refuses to submit a zero amount or quantity', async () => {
    const onAddManual = vi.fn();
    render(wrap(<InventoryView {...props} holdings={[]} onAddManual={onAddManual} />));
    fireEvent.click(screen.getByText('Manual acquisition'));
    fireEvent.change(screen.getByLabelText('Market hash name'), { target: { value: 'AK-47 | Redline' } });
    // Amount and quantity are still blank, so the button must be inert.
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Total (EUR)'), { target: { value: '12.50' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(onAddManual).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 1250, quantity: 1 })));
  });

  it('reports a failed manual entry instead of failing silently', async () => {
    const onAddManual = vi.fn().mockRejectedValue(new Error('Steam rejected the event'));
    render(wrap(<InventoryView {...props} holdings={[]} onAddManual={onAddManual} />));
    fireEvent.click(screen.getByText('Manual acquisition'));
    fireEvent.change(screen.getByLabelText('Market hash name'), { target: { value: 'AK-47 | Redline' } });
    fireEvent.change(screen.getByLabelText('Total (EUR)'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    // The old form rethrew out of a try/finally with no catch: the spinner stopped and nothing
    // was shown anywhere. It now appears inline in the form and as a toast.
    await waitFor(() => expect(screen.getAllByText('Steam rejected the event').length).toBeGreaterThan(0));
    // The form stays open so the user can correct the entry rather than retyping it.
    expect(screen.getByLabelText('Market hash name')).toHaveValue('AK-47 | Redline');
  });
});

describe('TradePlannerView', () => {
  const empty: TradePlan = { id: 'p1', name: 'Plan', give: [], receive: [], cashGiveMinor: 0, cashReceiveMinor: 0, feeMinor: 0, targetRoiPercent: 5, notes: '', createdAt: '', updatedAt: '' };

  it('adds a holding at its full stack value rather than one unit', async () => {
    const onSave = vi.fn();
    render(wrap(<TradePlannerView plans={[]} holdings={[holding({ quantity: 5, currentValueMinor: 8000 })]} currency="EUR" language="en" onSave={onSave} onDelete={vi.fn()} />));
    // A stack of five at 80.00 each is 400.00, not 80.00.
    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: 'h1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add You give to this side' }));
    fireEvent.click(screen.getByText('Save plan'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0].give[0]).toMatchObject({ quantity: 5, valueMinor: 8000 });
  });

  it('lets the quantity be corrected', async () => {
    const onSave = vi.fn();
    render(wrap(<TradePlannerView plans={[]} holdings={[holding({ quantity: 5, currentValueMinor: 8000 })]} currency="EUR" language="en" onSave={onSave} onDelete={vi.fn()} />));
    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: 'h1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add You give to this side' }));
    const quantity = screen.getByLabelText('Quantity: AK-47 | Redline (Field-Tested)');
    fireEvent.change(quantity, { target: { value: '1' } });
    fireEvent.click(screen.getByText('Save plan'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0].give[0]!.quantity).toBe(1);
  });

  it('reaches a holding beyond the fortieth', () => {
    const many = Array.from({ length: 60 }, (_, index) => holding({ id: `h${index}`, displayName: `Item ${index}` }));
    render(wrap(<TradePlannerView plans={[empty]} holdings={many} currency="EUR" language="en" onSave={vi.fn()} onDelete={vi.fn()} />));
    // The old view hardcoded holdings.slice(0, 40) with no hint that the list was capped.
    fireEvent.change(screen.getAllByPlaceholderText('Search your inventory…')[0]!, { target: { value: 'Item 59' } });
    expect(screen.getByRole('option', { name: /Item 59/ })).toBeInTheDocument();
  });

  it('confirms before deleting a saved plan', async () => {
    const onDelete = vi.fn();
    render(wrap(<TradePlannerView plans={[{ ...empty, name: 'Old plan' }]} holdings={[]} currency="EUR" language="en" onSave={vi.fn()} onDelete={onDelete} />));
    fireEvent.click(screen.getByLabelText('Delete: Old plan'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith('p1'));
  });
});

describe('SettingsView', () => {
  const secrets = { csfloat: false, priceempire: false };
  beforeEach(() => {
    Object.assign(window, {
      counterfolio: {
        hasSecret: vi.fn(async (key: 'csfloat' | 'priceempire') => secrets[key]),
        setSecret: vi.fn(), clearSecret: vi.fn()
      }
    });
  });

  it('exposes the sync intervals that had no UI at all', async () => {
    const onSave = vi.fn();
    render(wrap(<SettingsView settings={settings()} onSave={onSave} onRefresh={vi.fn()} />));
    // All five of these were validated and persisted while no control existed.
    expect(await screen.findByLabelText(/Public inventory/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Private history/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Prices/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Storage units/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Items per price batch/)).toBeInTheDocument();
  });

  it('saves an edited interval', async () => {
    const onSave = vi.fn();
    render(wrap(<SettingsView settings={settings()} onSave={onSave} onRefresh={vi.fn()} />));
    const field = await screen.findByLabelText(/Public inventory/);
    fireEvent.change(field, { target: { value: '30' } });
    fireEvent.click(screen.getAllByText('Save settings')[0]!);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ publicSyncMinutes: 30 })));
  });

  it('shows whether a provider key is stored and offers to remove it', async () => {
    secrets.csfloat = true;
    render(wrap(<SettingsView settings={settings()} onSave={vi.fn()} onRefresh={vi.fn()} />));
    expect(await screen.findByText('A key is stored')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Remove key'));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove key' }));
    await waitFor(() => expect(window.counterfolio.clearSecret).toHaveBeenCalledWith('csfloat'));
  });

  it('keeps unsaved edits when the settings prop is refreshed', async () => {
    const { rerender } = render(wrap(<SettingsView settings={settings()} onSave={vi.fn()} onRefresh={vi.fn()} />));
    const field = await screen.findByLabelText(/Public inventory/);
    fireEvent.change(field, { target: { value: '45' } });
    // A refresh used to overwrite the draft, silently discarding the edit.
    rerender(wrap(<SettingsView settings={settings({ publicSyncMinutes: 15 })} onSave={vi.fn()} onRefresh={vi.fn()} />));
    await waitFor(() => expect(field).toHaveValue(45));
  });
});

describe('ReviewView', () => {
  it('shows open issues and reports a failed resolution', async () => {
    const onResolve = vi.fn().mockRejectedValue(new Error('database is locked'));
    render(wrap(<ReviewView issues={[{ id: 'i1', kind: 'missing_asset', title: 'Item left inventory', detail: 'Needs a matching transaction.', confidence: 0.35, status: 'open', createdAt: new Date().toISOString() }]} language="en" onResolve={onResolve} />));
    expect(screen.getByText('Item left inventory')).toBeInTheDocument();
    expect(screen.getByText('35% confidence')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(await screen.findByText('database is locked')).toBeInTheDocument();
  });

  it('shows the all-clear state when nothing is open', () => {
    render(wrap(<ReviewView issues={[]} language="en" onResolve={vi.fn()} />));
    expect(screen.getByText('Everything reconciled')).toBeInTheDocument();
  });
});

describe('errors reach the user', () => {
  // The App-level `handle` wrapper used to catch every rejection, which made every view's own
  // error path unreachable: a failed save still showed a green confirmation and a rejected
  // addManualEvent silently reset the form.
  it('keeps the form open and reports a failed portfolio creation', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('UNIQUE constraint failed: portfolios.name'));
    render(wrap(<PortfoliosView portfolios={[]} holdings={[holding()]} currency="EUR" language="en" onSave={onSave} onDelete={vi.fn()} />));
    fireEvent.click(screen.getByText('New portfolio'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Rifles' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('UNIQUE constraint failed: portfolios.name')).toBeInTheDocument();
    // The typed name survives so the user can correct it rather than retype everything.
    expect(screen.getByLabelText('Name')).toHaveValue('Rifles');
  });

  it('reports a failed trade plan save', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('disk full'));
    render(wrap(<TradePlannerView plans={[]} holdings={[]} currency="EUR" language="en" onSave={onSave} onDelete={vi.fn()} />));
    fireEvent.click(screen.getByText('Save plan'));
    expect(await screen.findByText('disk full')).toBeInTheDocument();
  });

  it('reports a failed settings save and keeps the edited values', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('database is locked'));
    render(wrap(<SettingsView settings={settings()} onSave={onSave} onRefresh={vi.fn()} />));
    const field = await screen.findByLabelText(/Public inventory/);
    fireEvent.change(field, { target: { value: '45' } });
    fireEvent.click(screen.getAllByText('Save settings')[0]!);
    expect(await screen.findByText('database is locked')).toBeInTheDocument();
    // A failed save must not clear the edit, otherwise the next save writes the old value back.
    expect(field).toHaveValue(45);
  });
});

describe('ErrorBoundary', () => {
  it('shows a recoverable screen instead of a blank window when a view throws', () => {
    const Boom = () => { throw new Error('kaboom'); };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByText(/unexpected error/i)).toBeInTheDocument();
    expect(screen.getByText('kaboom')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe('localization', () => {
  it('renders German when the language is switched', async () => {
    await i18n.changeLanguage('de');
    const view = render(wrap(<InventoryView accounts={[account()]} currency="EUR" language="de" holdings={[]} onAddManual={vi.fn()} />));
    // The default language is German; before the bundles were completed the screens stayed English.
    expect(await view.findByRole('heading', { name: 'Inventar' })).toBeInTheDocument();
    expect(view.getByText('Manueller Erwerb')).toBeInTheDocument();
    await i18n.changeLanguage('en');
  });
});
