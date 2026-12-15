import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  shell,
  type BrowserWindowConstructorOptions,
  type MenuItemConstructorOptions,
} from 'electron';
import path from 'node:path';
import { startWorkbenchServer, type WorkbenchServerHandle } from '../server';
import { isAllowedInternalOrigin, isPopoutWindowUrl, isSafeExternalUrl } from '../src/shared/electronConfig';

process.env.PRISMQA_EMBEDDED_SERVER = '1';

let mainWindow: BrowserWindow | null = null;
let serverHandle: WorkbenchServerHandle | null = null;
let isShuttingDown = false;

function createWindowOptions(isPopout = false): BrowserWindowConstructorOptions {
  return {
    width: isPopout ? 1280 : 1480,
    height: isPopout ? 840 : 940,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0b0d11',
    title: isPopout ? 'PrismQA Chromium Viewport' : 'PrismQA Chromium Workbench',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  };
}

function attachNavigationGuards(win: BrowserWindow, localOrigin: string): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isPopoutWindowUrl(url, localOrigin)) {
      const popoutWin = new BrowserWindow(createWindowOptions(true));
      attachNavigationGuards(popoutWin, localOrigin);
      void popoutWin.loadURL(url);
      return { action: 'deny' };
    }

    if (isSafeExternalUrl(url) && !isAllowedInternalOrigin(url, localOrigin)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }

    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedInternalOrigin(url, localOrigin)) {
      event.preventDefault();
    }
  });

  win.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowedPermissions = new Set(['clipboard-read', 'clipboard-sanitized-write']);
    const requestOrigin = webContents.getURL();
    callback(allowedPermissions.has(permission) && isAllowedInternalOrigin(requestOrigin, localOrigin));
  });
}

function openPopoutViewportWindow(): void {
  if (!serverHandle) return;
  const popoutWin = new BrowserWindow(createWindowOptions(true));
  attachNavigationGuards(popoutWin, serverHandle.origin);
  void popoutWin.loadURL(`${serverHandle.origin}/?popout=1`);
}

function configureAppMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'Workbench',
      submenu: [
        {
          label: 'Open Chromium Popout Window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => openPopoutViewportWindow(),
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow(): Promise<void> {
  const dataDir = path.join(app.getPath('userData'), 'prismqa-data');
  const staticDir = path.join(app.getAppPath(), 'dist');

  serverHandle = await startWorkbenchServer({
    port: 0,
    host: '127.0.0.1',
    dataDir,
    staticDir,
    production: true,
    registerSignalHandlers: false,
  });

  configureAppMenu();

  mainWindow = new BrowserWindow(createWindowOptions(false));
  attachNavigationGuards(mainWindow, serverHandle.origin);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(serverHandle.origin);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      await createMainWindow();
    } catch (err) {
      dialog.showErrorBox(
        'PrismQA Workbench Startup Error',
        err instanceof Error ? err.stack || err.message : String(err),
      );
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && serverHandle) {
        const win = new BrowserWindow(createWindowOptions(false));
        attachNavigationGuards(win, serverHandle.origin);
        mainWindow = win;
        win.on('closed', () => {
          mainWindow = null;
        });
        void win.loadURL(serverHandle.origin);
      }
    });
  });

  app.on('before-quit', (event) => {
    if (serverHandle && !isShuttingDown) {
      event.preventDefault();
      isShuttingDown = true;
      const activeServer = serverHandle;
      serverHandle = null;
      void activeServer.shutdown().finally(() => {
        app.quit();
      });
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
