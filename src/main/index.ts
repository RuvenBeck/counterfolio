import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppDatabase } from '@/main/db/database';
import { SecretStore } from '@/main/security/secretStore';
import { PublicInventoryConnector } from '@/main/connectors/publicInventory';
import { PrivateSteamConnector } from '@/main/connectors/privateSteam';
import { GameCoordinatorConnector } from '@/main/connectors/gameCoordinator';
import { FxService, SteamPriceProvider, CsfloatPriceProvider, PriceEmpireProvider } from '@/main/providers/providers';
import { SyncService } from '@/main/services/syncService';
import { ExportService } from '@/main/services/exportService';
import { Scheduler } from '@/main/services/scheduler';
import { registerIpc } from '@/main/ipc';
import type { PriceProvider } from '@/core/pricing';

let mainWindow: BrowserWindow | null = null; let tray: Tray | null = null; let isQuitting = false;

// Two instances on one SQLite file would race on the WAL and could interleave a pending
// restore with a running process. The second launch just surfaces the existing window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { mainWindow?.show(); mainWindow?.focus(); });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1100, minHeight: 720, backgroundColor: '#080a0f', show: false,
    title: 'Counterfolio', autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  mainWindow.once('ready-to-show', async () => {
    mainWindow?.show();
    const capturePath = process.env.COUNTERFOLIO_CAPTURE_PATH;
    if (capturePath && mainWindow) {
      await new Promise((resolve) => setTimeout(resolve, 1800));
      const image = await mainWindow.webContents.capturePage();
      writeFileSync(capturePath, image.toPNG());
      isQuitting = true;
      app.quit();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  mainWindow.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('file:') && !url.startsWith('http://localhost')) event.preventDefault(); });
  mainWindow.on('close', (event) => { if (!isQuitting) { event.preventDefault(); mainWindow?.hide(); } });
  if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
}

function createTray() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect rx="8" width="32" height="32" fill="#8b5cf6"/><path d="M8 9h16v4H8zm0 6h11v4H8zm0 6h16v4H8z" fill="white"/></svg>`;
  const icon = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`).resize({ width: 16, height: 16 });
  tray = new Tray(icon); tray.setToolTip('Counterfolio');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Counterfolio', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { type: 'separator' }, { label: 'Quit', click: () => { isQuitting = true; app.quit(); } }]));
  tray.on('double-click', () => mainWindow?.show());
}

/**
 * Swaps a staged restore into place. The database runs in WAL mode, so `renameSync` alone
 * replaces only the main file and leaves the *previous* database's `-wal`/`-shm` sidecars
 * next to the new one. SQLite would then either refuse to open it (SQLITE_CORRUPT, and the
 * restored copy is now the casualty too) or replay stale frames onto the restored data, so
 * the sidecars have to go with the file they belong to.
 */
function applyPendingRestore(pendingRestorePath: string, databasePath: string) {
  renameSync(pendingRestorePath, databasePath);
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${databasePath}${suffix}`;
    if (existsSync(sidecar)) rmSync(sidecar, { force: true });
  }
}

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  const dataPath = app.getPath('userData'); const databasePath = join(dataPath, 'counterfolio.sqlite'); const pendingRestorePath = join(dataPath, 'restore.pending.sqlite');
  if (existsSync(pendingRestorePath)) applyPendingRestore(pendingRestorePath, databasePath);
  const db = new AppDatabase(databasePath); const secrets = new SecretStore(join(dataPath, 'secrets.dat'));
  if (process.env.COUNTERFOLIO_DEMO === '1') db.seedDemo();
  const publicInventory = new PublicInventoryConnector(); const privateSteam = new PrivateSteamConnector(secrets); const gameCoordinator = new GameCoordinatorConnector(secrets); const fx = new FxService();
  const providers = new Map<string, PriceProvider>([
    ['steam', new SteamPriceProvider(fx)], ['csfloat', new CsfloatPriceProvider(secrets, fx)], ['priceempire', new PriceEmpireProvider(secrets, fx)]
  ]);
  const sync = new SyncService(db, publicInventory, privateSteam, gameCoordinator, providers); const exports = new ExportService(db, databasePath, pendingRestorePath);
  const scheduler = new Scheduler(db, sync); registerIpc({ db, sync, privateSteam, secrets, exports, scheduler }); scheduler.start();
  scheduler.runOnce();
  createWindow(); createTray();
  app.on('activate', () => mainWindow?.show());
  app.on('before-quit', () => { isQuitting = true; scheduler.stop(); db.close(); });
});

app.on('window-all-closed', () => { /* tray application remains active */ });
