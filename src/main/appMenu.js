/**
 * appMenu.js — 极简应用菜单（帮助 → 关于本软件，查看版本号）+ 补偿编辑快捷键
 *
 * ============================ 背景 ============================
 * Electron 在 Windows / Linux 上默认会生成一排应用菜单（View / Edit / Window …）。
 * 用户要求整排去掉 → 顶部现在只保留一个「帮助」菜单，唯一入口「关于本软件」：
 * 用原生对话框显示 app.getVersion()（即 package.json 的 version），并顺带检查
 * GitHub Releases 是否有新版本 —— 有则给出「立即更新」按钮（打包态走
 * electron-updater 全自动下载安装并提示重启；开发态退化为打开发布页半自动）。
 * View / Edit / Window 依旧完全不存在；渲染界面上也不显示任何版本信息。
 *
 * ⚠️ 代价：编辑类快捷键（Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+A）在 Windows 上
 *    是**菜单加速键**（Edit 菜单里的角色）。极简菜单里没有这些角色，这些键没人接，
 *    用户往表单里粘贴文字会失灵。所以必须补回来。
 *
 * ============================ 补偿方式 ============================
 * webContents 的 'before-input-event'：在键盘事件送达渲染进程**之前**拦截。
 *   · event.preventDefault()  → 阻止页面 keydown 与菜单加速键继续生效
 *   · 再显式调 webContents.paste() / copy() / cut() / selectAll()
 *     → 效果与 Edit 菜单的同名角色一致，且**落在当前聚焦的输入框**里
 *
 * 为什么不用 globalShortcut：全局快捷键是**系统级**的，会在其他应用聚焦时也抢键，
 * 而且拿不到「当前聚焦的输入框」，粘贴无法落到正确位置。
 *
 * ⚠️ 为什么不用 renderer 监听 keydown：菜单加速键在浏览器进程就被吃掉了，
 *    渲染层根本收不到 keydown —— 必须回到主进程接。
 *
 * 窗口级快捷键（F5 刷新 / Ctrl+R 重载）原本也挂在 View 菜单的 Reload 角色上，
 * 菜单撤掉后一并补偿；Alt+F4 是系统行为，与菜单无关，天然保留。
 */

const { Menu, dialog, app } = require('electron');

/** 应用显示名，与 BrowserWindow 标题保持一致（关于弹窗用）。 */
const APP_DISPLAY_NAME = '智慧工地项目管理工具';

/** 编辑类快捷键 → webContents 上的命令。 */
const EDIT_COMMANDS = {
  v: 'paste',
  c: 'copy',
  x: 'cut',
};

/**
 * 当前版本号。唯一来源 app.getVersion()（即 package.json 的 version），
 * 保证与实际发布版本一致；⚠️ 严禁在源码里写死版本字符串。
 */
function getAppVersion() {
  try {
    if (app && typeof app.getVersion === 'function') {
      const version = app.getVersion();
      if (version) return String(version);
    }
  } catch (_e) {
    // 单测替身等拿不到的场景，回落处理
  }
  return '未知';
}

/**
 * 「关于本软件」弹窗：原生 MessageBox，不进渲染层。
 * 打开时先查一次最新发布版（updater.checkLatestRelease，匿名 GitHub API），
 * 再一次性呈现「版本号 + 检查结果」：
 *   - 已是最新 → 「当前已是最新版本」；
 *   - 发现新版 → 「发现新版本 vX.Y.Z」+「立即更新」按钮
 *     （交给 updater.startManualUpdate：打包态全自动，开发态打开发布页）；
 *   - 检查失败 → 版本号照常显示，只附一句温和提示，绝不抛异常。
 * deps.checkRelease / deps.startUpdate / deps.getWindow 仅供单测注入。
 * dialog 缺失时静默跳过（单测里的 electron mock 可能没提供）。
 */
async function showAboutDialog(deps = {}) {
  if (!dialog || typeof dialog.showMessageBox !== 'function') return;

  const checkRelease = deps.checkRelease
    || function () { return require('./updater').checkLatestRelease(); };
  const startUpdate = deps.startUpdate
    || function (opts) { return require('./updater').startManualUpdate(opts); };

  let status;
  try {
    status = await checkRelease();
  } catch (_e) {
    status = null; // 检查失败绝不阻塞版本号显示
  }
  if (!status || typeof status.status !== 'string') {
    status = { status: 'error' };
  }

  const current = getAppVersion();
  let updateLine;
  if (status.status === 'available') {
    updateLine = '发现新版本 ' + status.latest + '（当前 ' + current + '）。点击「立即更新」将自动下载，完成后提示重启安装。';
  } else if (status.status === 'up-to-date') {
    updateLine = '当前已是最新版本。';
  } else {
    updateLine = '未能检查更新（断网或接口不可达时属正常），不影响使用。';
  }

  const buttons = status.status === 'available' ? ['立即更新', '关闭'] : ['关闭'];
  const result = await dialog.showMessageBox({
    type: 'info',
    title: '关于 ' + APP_DISPLAY_NAME,
    message: APP_DISPLAY_NAME,
    detail: [
      '版本：' + current,
      'Electron：' + (process.versions.electron || '未知'),
      'Chrome：' + (process.versions.chrome || '未知'),
      'Node.js：' + (process.versions.node || '未知'),
      '',
      updateLine,
    ].join('\n'),
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
  });

  if (status.status === 'available' && result && result.response === 0) {
    try {
      await startUpdate({
        getWindow: typeof deps.getWindow === 'function' ? deps.getWindow : function () { return null; },
      });
    } catch (e) {
      // updater 内部已有温和弹窗，这里只兜底日志
      console.error('[appMenu] 触发更新失败:', e && e.message ? e.message : e);
    }
  }
}

/** 生成「关于本软件」点击回调：弹窗流程是异步的，兜住一切异常防止外泄。 */
function createAboutClick(deps) {
  return function () {
    return showAboutDialog(deps).catch(function (err) {
      console.error('[appMenu] 关于弹窗失败:', err && err.message ? err.message : err);
    });
  };
}

/**
 * 应用菜单模板：顶层只有「帮助」，其下唯一入口「关于本软件」。
 * 单独导出，便于单测直接检查结构 / 注入 checkRelease、startUpdate 替身。
 *
 * @param {Object} [deps] checkRelease / startUpdate / getWindow
 */
function buildMenuTemplate(deps = {}) {
  return [
    {
      label: '帮助',
      submenu: [
        { label: '关于本软件', click: createAboutClick(deps) },
      ],
    },
  ];
}

/**
 * 装入极简应用菜单。opts.getWindow 供更新下载进度条使用；
 * 菜单 API 缺失时静默跳过
 * （单测里的 electron mock 可能没提供 Menu / buildFromTemplate）。
 */
function setupApplicationMenu(opts = {}) {
  if (!Menu || typeof Menu.setApplicationMenu !== 'function') return;
  if (typeof Menu.buildFromTemplate !== 'function') {
    // 兜底：模板装不了就退回无菜单，绝不抛错
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate(opts)));

  // 实机烟测钩子：仅当 MAIN_SMOKE=menu 时输出装配结果（自动化验收用，不影响正常启动）
  if (process.env.MAIN_SMOKE === 'menu') {
    try {
      const menu = Menu.getApplicationMenu();
      console.log('SMOKE_MENU_TOP=' + JSON.stringify(((menu && menu.items) || []).map((i) => i.label)));
    } catch (e) {
      console.log('SMOKE_MENU_ERR=' + (e && e.message ? e.message : String(e)));
    }
  }
}

/**
 * 优先选中文本框 / 输入框里的内容；没有聚焦的可编辑元素时退回整页全选。
 *
 * 为什么要分两段：菜单里 Edit → Select All 走的是**渲染进程的编辑命令**，
 * 焦点在输入框里时只选输入框的文本；而 webContents.selectAll() 是浏览器级的
 * 「整页全选」。撤掉菜单后由我们转发，若一律用 selectAll()，
 * 用户在输入框里按 Ctrl+A 会变成整页选中 —— 属于功能退化。
 *
 * @param {object} webContents
 */
function selectAllInFocusedElement(webContents) {
  const script = `(() => {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    const editable = tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable === true;
    if (!editable) return false;
    if (typeof el.select === 'function') {
      el.select();
      return true;
    }
    if (el.isContentEditable === true && typeof window.getSelection === 'function') {
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    }
    return false;
  })()`;

  try {
    const pending = webContents.executeJavaScript(script);
    if (pending && typeof pending.then === 'function') {
      pending
        .then((handled) => {
          if (!handled) webContents.selectAll();
        })
        .catch(() => {
          try {
            webContents.selectAll();
          } catch (_e) {
            // 页面还没就绪等情况，忽略
          }
        });
      return;
    }
  } catch (_e) {
    // executeJavaScript 不可用 → 直接整页全选
  }

  webContents.selectAll();
}

/**
 * before-input-event 的实际处理逻辑（单独导出便于单测直接驱动）。
 *
 * @param {object} event  Electron 的 before-input-event 事件对象
 * @param {object} input  { type, key, control, meta, shift, alt }
 * @param {object} webContents  目标 webContents
 * @returns {boolean} 是否消费了这次按键
 */
function handleBeforeInput(event, input, webContents) {
  if (!input || input.type !== 'keyDown' || !webContents) return false;

  const key = String(input.key || '').toLowerCase();
  const accel = input.control === true || input.meta === true;

  if (accel && !input.alt) {
    // 编辑类：粘贴 / 复制 / 剪切
    const command = EDIT_COMMANDS[key];
    if (command) {
      event.preventDefault();
      webContents[command]();
      return true;
    }

    // 全选
    if (key === 'a') {
      event.preventDefault();
      selectAllInFocusedElement(webContents);
      return true;
    }

    // 窗口级：重载（Ctrl+R / Ctrl+Shift+R）
    if (key === 'r') {
      event.preventDefault();
      if (input.shift === true) {
        webContents.reloadIgnoringCache();
      } else {
        webContents.reload();
      }
      return true;
    }

    return false;
  }

  // 窗口级：F5 刷新
  if (key === 'f5') {
    event.preventDefault();
    webContents.reload();
    return true;
  }

  return false;
}

/**
 * 给窗口挂上快捷键补偿。
 * @param {object} webContents
 */
function registerWindowShortcuts(webContents) {
  if (!webContents || typeof webContents.on !== 'function') return;
  webContents.on('before-input-event', (event, input) => {
    handleBeforeInput(event, input, webContents);
  });
}

module.exports = {
  APP_DISPLAY_NAME,
  EDIT_COMMANDS,
  getAppVersion,
  showAboutDialog,
  createAboutClick,
  buildMenuTemplate,
  setupApplicationMenu,
  handleBeforeInput,
  selectAllInFocusedElement,
  registerWindowShortcuts,
};
