/**
 * appMenu.js — 移除顶部应用菜单 + 补偿被菜单带走的编辑快捷键
 *
 * ============================ 背景 ============================
 * Electron 在 Windows / Linux 上默认会生成一排应用菜单（View / Edit / Window …）。
 * 用户要求整排去掉 → Menu.setApplicationMenu(null)。
 *
 * ⚠️ 代价：编辑类快捷键（Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+A）在 Windows 上
 *    是**菜单加速键**（Edit 菜单里的角色），菜单一撤，这些键就没人接了，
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

const { Menu } = require('electron');

/** 编辑类快捷键 → webContents 上的命令。 */
const EDIT_COMMANDS = {
  v: 'paste',
  c: 'copy',
  x: 'cut',
};

/**
 * 撤掉顶部应用菜单（不显示 View / Edit / Window 那一排）。
 * 菜单不存在时静默跳过（单测里的 electron mock 可能没提供 Menu）。
 */
function removeApplicationMenu() {
  if (Menu && typeof Menu.setApplicationMenu === 'function') {
    Menu.setApplicationMenu(null);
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
  EDIT_COMMANDS,
  removeApplicationMenu,
  handleBeforeInput,
  selectAllInFocusedElement,
  registerWindowShortcuts,
};
