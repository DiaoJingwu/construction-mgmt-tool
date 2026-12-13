const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { initDatabase } = require('./database');
const { registerIpcHandlers } = require('./ipc');
const { ensureMigrated } = require('./migrate');
const { initAutoUpdater } = require('./updater');
const { resolveAppIconPath } = require('./appIcon');
const { removeApplicationMenu, registerWindowShortcuts } = require('./appMenu');

let mainWindow = null;

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: '智慧工地项目管理工具',
    // 应用图标：开发态与打包态都能定位到（找不到就不设，避免 Electron 报错）
    icon: resolveAppIconPath() || undefined,
  });

  // 撤掉顶部 View / Edit / Window 应用菜单，并补偿被菜单带走的编辑快捷键
  // （Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+A 与 F5 / Ctrl+R）
  registerWindowShortcuts(mainWindow.webContents);

  // R5 · 管控窗口导航与新开窗口
  // 新窗口一律拒绝；外部地址交给系统浏览器（仅 http/https）。
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // 只允许当前同源地址导航，其余拦截。
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL();
    if (url !== current) {
      event.preventDefault();
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(async () => {
  try {
    await ensureMigrated();
  } catch (err) {
    console.error('Migration failed:', err);
    const { dialog } = require('electron');
    dialog.showErrorBox('数据迁移失败', err.message + '\n请重新启动或联系开发者。');
    app.quit();
    return;
  }

  try {
    await initDatabase();
  } catch (err) {
    console.error('Database init failed:', err);
  }

  registerIpcHandlers();

  // 顶部应用菜单整排去掉（用户要求；Edit 菜单带走的快捷键由 appMenu.js 补偿）
  removeApplicationMenu();

  await createWindow();

  // 在线更新检查(仅打包后生效,失败不影响使用)
  try {
    initAutoUpdater({ getWindow: () => mainWindow });
  } catch (err) {
    console.error('Auto-updater init failed:', err);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
