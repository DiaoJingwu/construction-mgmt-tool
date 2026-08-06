/**
 * updater.js — 在线更新
 *
 * 客户端逻辑:启动后向 GitHub Releases 查询是否有新版本,有就问用户要不要更新,
 * 用户同意后下载,下载完提示重启安装。
 *
 * 更新源在 package.json → build.publish 里配置,electron-builder 打包时会把它
 * 写进 resources/app-update.yml,electron-updater 运行时读这个文件。
 * 安装包必须放在**公开**仓库的 Release 里,否则匿名下载会 404。
 *
 * ⚠️ Windows 上的更新方式是:下载新的 NSIS 安装包 → 静默执行 → 它会先跑
 *    【旧版本】的卸载程序。所以用户数据能不能保住,取决于旧版本里有没有
 *    build/installer.nsh 的 customRemoveFiles 宏(1.0.1 起才有)。
 */

const { app, dialog } = require('electron');

// 懒加载:开发模式和单元测试里不需要真的把 electron-updater 拉起来
let _autoUpdater = null;
function getAutoUpdater() {
  if (_autoUpdater === null) {
    _autoUpdater = require('electron-updater').autoUpdater;
  }
  return _autoUpdater;
}

/** 测试用:注入假的 autoUpdater */
function _setAutoUpdater(fake) {
  _autoUpdater = fake;
}

let wired = false;
let checking = false;

/**
 * 挂事件 + 发起一次检查。
 *
 * @param {Object}   [opts]
 * @param {Function} [opts.getWindow] - 返回主窗口,用于显示下载进度条
 * @returns {boolean} 是否真的发起了检查
 */
function initAutoUpdater(opts = {}) {
  const getWindow = opts.getWindow || (() => null);
  const autoUpdater = getAutoUpdater();

  // 开发模式下没有 app-update.yml,检查必然报错,直接跳过
  if (!app.isPackaged) {
    return false;
  }

  if (!wired) {
    // 不自动下载:先问过用户再说,免得默默占带宽
    autoUpdater.autoDownload = false;
    // 用户没点"立即重启"的话,退出应用时再装
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('update-available', async (info) => {
      const { response } = await dialog.showMessageBox({
        type: 'info',
        buttons: ['现在更新', '以后再说'],
        defaultId: 0,
        cancelId: 1,
        title: '发现新版本',
        message: `发现新版本 ${info.version}`,
        detail: `当前版本 ${app.getVersion()}。更新过程中软件会关闭并自动重装,你的数据不会丢失。`,
      });
      if (response === 0) {
        autoUpdater.downloadUpdate();
      }
    });

    autoUpdater.on('download-progress', (progress) => {
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.setProgressBar(progress.percent / 100);
        win.setTitle(`智慧工地项目管理工具 — 正在下载更新 ${Math.round(progress.percent)}%`);
      }
    });

    autoUpdater.on('update-downloaded', async (info) => {
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.setProgressBar(-1);
        win.setTitle('智慧工地项目管理工具');
      }
      const { response } = await dialog.showMessageBox({
        type: 'info',
        buttons: ['立即重启安装', '下次启动时安装'],
        defaultId: 0,
        cancelId: 1,
        title: '更新已下载',
        message: `新版本 ${info.version} 已下载完成`,
        detail: '点击"立即重启安装"后软件会关闭,安装完成后自动打开。',
      });
      if (response === 0) {
        // isSilent = true, isForceRunAfter = true
        autoUpdater.quitAndInstall(true, true);
      }
    });

    autoUpdater.on('error', (err) => {
      // 没网 / GitHub 打不开属于常态,不弹窗打扰,只记日志
      console.error('[updater] 检查更新失败:', err && err.message ? err.message : err);
      checking = false;
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.setProgressBar(-1);
      }
    });

    autoUpdater.on('update-not-available', () => {
      checking = false;
    });

    wired = true;
  }

  if (checking) return false;
  checking = true;

  // 不 await:检查失败会走上面的 error 事件,不该拖住启动流程
  Promise.resolve(autoUpdater.checkForUpdates()).catch((err) => {
    console.error('[updater] 检查更新失败:', err && err.message ? err.message : err);
    checking = false;
  });

  return true;
}

/** 测试用:重置模块内部状态 */
function _reset() {
  wired = false;
  checking = false;
  _autoUpdater = null;
}

module.exports = { initAutoUpdater, _setAutoUpdater, _reset };
