const { app, BrowserWindow } = require('electron');
const path = require('path');
const { initDatabase } = require('./database');
const { registerIpcHandlers } = require('./ipc-handlers');
const { ensureMigrated } = require('./migrate');
const { initAutoUpdater } = require('./updater');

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
