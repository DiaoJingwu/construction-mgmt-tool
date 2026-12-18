/**
 * updater.js — 在线更新
 *
 * 客户端逻辑:启动后向 GitHub Releases 查询是否有新版本,有就问用户要不要更新,
 * 用户同意后下载,下载完提示重启安装。
 *
 * 另有两处「帮助 → 关于本软件」弹窗用的手动能力(见文件尾部):
 *   - checkLatestRelease():查最新发布版(匿名 GitHub API),永不抛异常,
 *     断网/接口不可达只返回 error 状态,不阻塞版本号显示;
 *   - startManualUpdate():「立即更新」按钮 → 复用上面已接线的 autoUpdater
 *     走全自动(下载 → 进度条 → 完成后弹「重启安装」)。手动流程期间全局的
 *     「发现新版本」弹窗保持安静,避免与关于弹窗双重提示;
 *     非打包运行(开发模式)没有 app-update.yml,退化为半自动:打开发布页引导下载。
 *
 * 更新源在 package.json → build.publish 里配置,electron-builder 打包时会把它
 * 写进 resources/app-update.yml,electron-updater 运行时读这个文件。
 * 安装包必须放在**公开**仓库的 Release 里,否则匿名下载会 404。
 *
 * ⚠️ Windows 上的更新方式是:下载新的 NSIS 安装包 → 静默执行 → 它会先跑
 *    【旧版本】的卸载程序。所以用户数据能不能保住,取决于旧版本里有没有
 *    build/installer.nsh 的 customRemoveFiles 宏(1.0.1 起才有)。
 */

const { app, dialog, shell } = require('electron');
const https = require('https');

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
// true =「帮助 → 关于本软件」弹窗正在手动驱动检查/下载。这段时间里全局的
// 「发现新版本」弹窗保持安静(关于弹窗自带「立即更新」按钮,不能再叠一层提示),
// 而 error 事件则从「静默日志」升级为温和弹窗 —— 用户点了按钮必须有反馈。
let manualQuiet = false;

/**
 * 只挂事件、不发起检查。initAutoUpdater 与 startManualUpdate 共用一套接线。
 *
 * @param {Function} getWindow - 返回主窗口,用于显示下载进度条
 */
function ensureWired(getWindow) {
  if (wired) return;
  const autoUpdater = getAutoUpdater();

  // 不自动下载:先问过用户再说,免得默默占带宽
  autoUpdater.autoDownload = false;
  // 用户没点"立即重启"的话,退出应用时再装
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', async (info) => {
    if (manualQuiet) return; // 手动流程在「关于」弹窗里已经问过,不再重复弹窗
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
    manualQuiet = false; // 下载流程已完成,恢复启动式提示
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
      detail: `点击"立即重启安装"后软件会关闭,安装完成后自动打开。当前版本 ${app.getVersion()}。`,
    });
    if (response === 0) {
      // isSilent = true, isForceRunAfter = true
      autoUpdater.quitAndInstall(true, true);
    }
  });

  autoUpdater.on('error', (err) => {
    // 没网 / GitHub 打不开属于常态,启动检查不弹窗打扰,只记日志
    console.error('[updater] 检查更新失败:', err && err.message ? err.message : err);
    checking = false;
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.setProgressBar(-1);
    }
    // 手动流程(用户点了「立即更新」)出错必须给一个温和的交代
    if (manualQuiet) {
      manualQuiet = false;
      Promise.resolve(dialog.showMessageBox({
        type: 'error',
        buttons: ['知道了'],
        title: '更新失败',
        message: '更新失败',
        detail: '下载或检查新版本时出错,请检查网络后重试。你的项目数据不受影响。',
      })).catch(() => {});
    }
  });

  autoUpdater.on('update-not-available', () => {
    manualQuiet = false;
    checking = false;
  });

  wired = true;
}

/**
 * 启动时挂事件 + 发起一次检查。
 *
 * @param {Object}   [opts]
 * @param {Function} [opts.getWindow] - 返回主窗口,用于显示之载进度条
 * @returns {boolean} 是否真的发起了检查
 */
function initAutoUpdater(opts = {}) {
  const getWindow = opts.getWindow || (() => null);

  // 开发模式下没有 app-update.yml,检查必然报错,直接跳过
  if (!app.isPackaged) {
    return false;
  }

  ensureWired(getWindow);
  const autoUpdater = getAutoUpdater();

  if (checking) return false;
  checking = true;

  // 不 await:检查失败会走 error 事件,不该拖住启动流程
  Promise.resolve(autoUpdater.checkForUpdates()).catch((err) => {
    console.error('[updater] 检查更新失败:', err && err.message ? err.message : err);
    checking = false;
  });

  return true;
}

// ---------------------------------------------------------------------------
// 「帮助 → 关于本软件」用的发布检查与手动更新
// ---------------------------------------------------------------------------

/** 发布仓库定位:与 package.json → build.publish 同源,避免两处配置漂移。 */
function getGithubFeed() {
  try {
    const pkg = require('../../package.json');
    const list = pkg && pkg.build && pkg.build.publish;
    const entry = Array.isArray(list) ? list[0] : list;
    if (entry && entry.provider === 'github' && entry.owner && entry.repo) {
      return { owner: entry.owner, repo: entry.repo };
    }
  } catch (err) {
    console.error('[updater] 读取 build.publish 失败,回落到内置仓库地址:', err && err.message ? err.message : err);
  }
  return { owner: 'DiaoJingwu', repo: 'construction-mgmt-tool' };
}

/** 最新发布页地址(半自动兜底:非打包运行时引导手动下载安装包)。 */
function getReleasePageUrl() {
  const feed = getGithubFeed();
  return 'https://github.com/' + feed.owner + '/' + feed.repo + '/releases/latest';
}

/** 'v1.4.2' → '1.4.2';空值给 ''。 */
function normalizeTag(tag) {
  return String(tag == null ? '' : tag).trim().replace(/^v/i, '');
}

/** 是否形如 x.y[.z] 的版本串。 */
function isVersion(value) {
  return /^\d+\.\d+/.test(String(value == null ? '' : value).trim());
}

/** 逐段数值比较 a 与 b:a 新 → 1,a 旧 → -1,相同/无法解析 → 0。 */
function compareVersions(a, b) {
  const pa = String(a == null ? '' : a).split('.');
  const pb = String(b == null ? '' : b).split('.');
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const na = parseInt(pa[i], 10);
    const nb = parseInt(pb[i], 10);
    const x = Number.isNaN(na) ? 0 : na;
    const y = Number.isNaN(nb) ? 0 : nb;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/** 当前版本号(取不到时返回空串,调用方据此走温和分支)。 */
function getAppVersionSafe() {
  try {
    if (app && typeof app.getVersion === 'function') {
      const value = app.getVersion();
      if (value) return String(value);
    }
  } catch (err) {
    // 单测替身等拿不到的场景
  }
  return '';
}

/** GET 一个 URL 并按 JSON 解析。超时 5s;3xx 跟随;响应体 2MB 封顶。 */
function defaultFetchJson(url) {
  return new Promise((resolve, reject) => {
    const once = (target, redirectsLeft) => {
      const req = https.get(
        target,
        {
          headers: {
            'User-Agent': 'construction-mgmt-tool-updater',
            Accept: 'application/vnd.github+json',
          },
        },
        (res) => {
          const code = res.statusCode || 0;
          if (code >= 300 && code < 400 && res.headers.location && redirectsLeft > 0) {
            res.resume();
            once(res.headers.location, redirectsLeft - 1);
            return;
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
            if (body.length > 2 * 1024 * 1024) {
              req.destroy(new Error('更新检查结果过大'));
            }
          });
          res.on('end', () => {
            if (code !== 200) {
              reject(new Error('更新检查接口返回 HTTP ' + code));
              return;
            }
            try {
              resolve(JSON.parse(body));
            } catch (err) {
              reject(err);
            }
          });
        }
      );
      req.setTimeout(5000, () => req.destroy(new Error('更新检查超时')));
      req.on('error', reject);
    };
    once(url, 3);
  });
}

/**
 * 查最新发布版本并与当前版本对比(供「关于」弹窗)。永不抛异常:
 *   { status: available / up-to-date / error, current, latest? }
 * 断网、限流、超时、数据畸形都归入 error —— 版本号照常显示,只附一句温和提示。
 *
 * @param {Object}   [deps]
 * @param {Function} [deps.fetchJson] - 注入网络层(单测用),默认走 https.get
 */
async function checkLatestRelease(deps = {}) {
  const fetchJson = deps.fetchJson || defaultFetchJson;
  const current = getAppVersionSafe();
  if (!isVersion(current)) return { status: 'error', current };
  try {
    const feed = getGithubFeed();
    const data = await fetchJson('https://api.github.com/repos/' + feed.owner + '/' + feed.repo + '/releases/latest');
    const latest = normalizeTag(data && data.tag_name);
    if (!isVersion(latest)) return { status: 'error', current };
    if (compareVersions(latest, current) > 0) {
      return { status: 'available', current, latest };
    }
    return { status: 'up-to-date', current, latest };
  } catch (err) {
    return { status: 'error', current };
  }
}

/**
 * 「立即更新」按钮入口。
 * - 打包态:复用已接线的 autoUpdater 全自动 —— checkForUpdates → downloadUpdate,
 *   进度走任务栏进度条,下载完成后由全局事件弹「立即重启安装」。
 * - 开发态(非打包):没有 app-update.yml,electron-updater 自动更新不可行,
 *   退化为半自动 —— 打开 GitHub 发布页并温和提示手动下载安装包。
 *
 * @param {Object}   [opts]
 * @param {Function} [opts.getWindow] - 主窗口(下载进度条)
 * @returns {Promise<Object>} { ok, mode: 'auto' | 'page', reason?, url? }
 */
async function startManualUpdate(opts = {}) {
  const getWindow = opts.getWindow || (() => null);
  const current = getAppVersionSafe();

  if (!app.isPackaged) {
    const url = getReleasePageUrl();
    try {
      if (shell && typeof shell.openExternal === 'function') {
        shell.openExternal(url);
      }
    } catch (err) {
      console.error('[updater] 打开发布页失败:', err && err.message ? err.message : err);
    }
    Promise.resolve(dialog.showMessageBox({
      type: 'info',
      buttons: ['知道了'],
      title: '打开发布页',
      message: '已为你打开最新版本发布页',
      detail: '当前不是安装版运行(' + (current || '未知') + '),无法自动更新。请在发布页下载最新安装包安装,数据不会丢失。',
    })).catch(() => {});
    return { ok: false, mode: 'page', url };
  }

  ensureWired(getWindow);
  const autoUpdater = getAutoUpdater();
  manualQuiet = true;
  try {
    const info = await Promise.resolve(autoUpdater.checkForUpdates());
    if (!info || !info.updateInfo) {
      manualQuiet = false;
      return { ok: false, mode: 'auto', reason: 'not-available' };
    }
    await Promise.resolve(autoUpdater.downloadUpdate());
    return { ok: true, mode: 'auto' };
  } catch (err) {
    manualQuiet = false;
    console.error('[updater] 手动更新失败:', err && err.message ? err.message : err);
    return { ok: false, mode: 'auto', reason: 'error' };
  }
}

/** 测试用:重置模块内部状态 */
function _reset() {
  wired = false;
  checking = false;
  manualQuiet = false;
  _autoUpdater = null;
}

module.exports = {
  initAutoUpdater,
  _setAutoUpdater,
  _reset,
  getGithubFeed,
  getReleasePageUrl,
  normalizeTag,
  isVersion,
  compareVersions,
  checkLatestRelease,
  startManualUpdate,
};
