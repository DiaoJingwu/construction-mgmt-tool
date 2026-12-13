/**
 * appIcon.js — 应用图标的定位（窗口图标 / 任务栏图标）
 *
 * 图标资源本体在仓库的 build/icons/ 下（由 scripts/generate-icons.js 生成）：
 *   build/icons/icon-16.png … icon-512.png
 *   build/icon.ico（16/24/32/48/64/128/256 七个尺寸条目，供 electron-builder 用）
 *
 * 这里只解决「**运行时怎么找到它**」：
 *   1) 打包态：package.json 的 build.files 收录了 build/icons/**\*，
 *      所以 app.asar 里就有 build/icons/icon-256.png
 *      → app.getAppPath() = <installDir>/resources/app.asar
 *   2) 开发态（npx electron .，跑的是 dist/main/main.js）：app.getAppPath() = 仓库根
 *   3) 源码直跑（__dirname = src/main）：同样按 __dirname 上溯找仓库根
 *
 * ⚠️ 为什么不写死绝对路径：安装目录、仓库位置、开发/打包形态都不一样。
 * ⚠️ 为什么不「数 __dirname 层级」：__dirname 深度随运行形态变化（src/main vs dist/main），
 *    数层级必然有一处错位 —— 与 src/main/templatePath.js 同一条教训，
 *    所以这里也是「列候选 + 逐个试存在性」。
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

/** 仓库里受管的图标文件名（窗口图标用 256px 那张）。 */
const WINDOW_ICON_FILE = 'icon-256.png';

/** 供 electron-builder 使用的 .ico（相对仓库根）。 */
const ICO_RELATIVE_PATH = path.join('build', 'icon.ico');

/**
 * 列出窗口图标的候选绝对路径（按优先级）。
 * @returns {string[]}
 */
function getIconCandidates() {
  const candidates = [];
  const push = (p) => {
    if (p && !candidates.includes(p)) candidates.push(p);
  };

  // 1) 打包态：resources/icons/icon-256.png（extraResources 复制出来，是磁盘上的真实文件）
  //    排在 asar 里那份之前 —— 窗口图标要交给系统加载，真实文件路径更稳。
  if (process.resourcesPath) {
    push(path.join(process.resourcesPath, 'icons', WINDOW_ICON_FILE));
  }

  // 2) 应用根目录（打包态 = app.asar，开发态 = 仓库根）→ build/icons/icon-256.png
  try {
    push(path.join(app.getAppPath(), 'build', 'icons', WINDOW_ICON_FILE));
  } catch (_e) {
    // app 尚未就绪时忽略这一组候选
  }

  // 3) __dirname 上溯两级 = 仓库根（源码直跑 src/main、bundle 运行 dist/main 深度相同）
  push(path.join(__dirname, '..', '..', 'build', 'icons', WINDOW_ICON_FILE));

  // 4) 与主进程代码同目录的副本（万一以后把图标一起复制进 dist/main）
  push(path.join(__dirname, 'icons', WINDOW_ICON_FILE));

  return candidates;
}

/**
 * 找到窗口图标文件；找不到返回 null（此时不设 icon，Electron 会回退默认图标）。
 * @returns {string|null}
 */
function findAppIconPath() {
  for (const candidate of getIconCandidates()) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch (_e) {
      // 不可访问的候选（权限 / 半异步文件系统）→ 试下一个
    }
  }
  return null;
}

/**
 * 取窗口图标路径；找不到返回 null（调用方据此不传 icon 字段）。
 * @returns {string|null}
 */
function resolveAppIconPath() {
  return findAppIconPath();
}

module.exports = {
  WINDOW_ICON_FILE,
  ICO_RELATIVE_PATH,
  getIconCandidates,
  findAppIconPath,
  resolveAppIconPath,
};
