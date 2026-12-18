const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { initDatabase } = require('./database');
const { registerIpcHandlers } = require('./ipc');
const { ensureMigrated } = require('./migrate');
const { initAutoUpdater } = require('./updater');
const { resolveAppIconPath } = require('./appIcon');
const { setupApplicationMenu, registerWindowShortcuts } = require('./appMenu');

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

  // 顶部应用菜单只剩「帮助 → 关于本软件」（查看版本号）；这里补偿被撤掉的
  // Edit / View 菜单快捷键（Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+A 与 F5 / Ctrl+R）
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
  // 实机烟测：MAIN_SMOKE=menu 时只验证应用菜单装配与版本号来源，不启动业务
  // （不建窗口 / 不连库），供自动化验收用，正常启动不受影响
  if (process.env.MAIN_SMOKE === 'menu') {
    const { app: appRef, Menu: MenuRef } = require('electron');
    setupApplicationMenu({ getWindow: () => null });
    const built = MenuRef.getApplicationMenu();
    console.log('SMOKE_TOP=' + JSON.stringify(((built && built.items) || []).map((i) => i.label)));
    console.log('SMOKE_APP_VERSION=' + appRef.getVersion());
    console.log('SMOKE_PKG_VERSION=' + require('../../package.json').version);
    app.quit();
    return;
  }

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

  // 装入极简应用菜单：顶层只有「帮助」（View / Edit / Window 仍然不要；
  // Edit 菜单带走的快捷键由 appMenu.js 补偿；getWindow 供更新下载进度条）
  setupApplicationMenu({ getWindow: () => mainWindow });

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
