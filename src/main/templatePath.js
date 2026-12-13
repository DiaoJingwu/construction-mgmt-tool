/**
 * templatePath.js — 导出模板（Word / Excel 模板表）的定位。
 *
 * 为什么需要这个模块：
 * Word / Excel 导出要读仓库里的模板文件（到货确认单 / 项目验收单 / 请购单），
 * 而模板文件的位置在**三种运行形态**下都不一样：
 *
 *   1. 打包后（app.isPackaged === true）
 *      → 资源目录 resources/templates/<file>
 *      （package.json 的 build.extraResources 把 src/templates 复制过去）
 *   2. 开发态跑**已构建的 bundle**（启动.bat → electron . → dist/main/main.js）
 *      → __dirname = <repo>/dist/main
 *   3. 开发态**直跑源码**（jest 用例 / electron 直接跑 src/main/main.js）
 *      → __dirname = <repo>/src/main
 *
 * ⚠️ 这里的坑：__dirname 的**深度在 2 和 3 之间不一样**。
 * 早期实现写死 path.join(__dirname, '..', '..', 'src', 'templates', f)
 * （那时 handler 放在 src/main/ 下，两种形态都恰好对），
 * R1 重构把 handler 移到 src/main/ipc/ 后改成了三级 '..' ——
 * 源码直跑（3）对了，**bundle 运行（2）反而错位一级**，
 * 解析到仓库外面去 → fs.existsSync 为 false → 报「模板文件缺失，请联系管理员」。
 *
 * 所以这里不再用「数目录层级」定位，而是**列出候选路径、逐个试存在性**，
 * 谁存在用谁；并把 webpack 复制的 dist/main/templates 也列进候选。
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

/** 仓库里受管的模板文件名（防止拼错路径时静默取到别的文件）。 */
const TEMPLATE_FILES = [
  '到货确认单模板.docx',
  '项目验收单模板.docx',
  '请购单模板.xlsx',
];

/**
 * 列出某个模板文件的候选绝对路径（按优先级）。
 * @param {string} filename 模板文件名，如 '到货确认单模板.docx'
 * @returns {string[]}
 */
function getTemplateCandidates(filename) {
  const candidates = [];
  const push = (p) => {
    if (p && !candidates.includes(p)) candidates.push(p);
  };

  // 1) 打包后：extraResources 把 src/templates 复制到 resources/templates
  //    （process.resourcesPath 只在 Electron 里存在，jest 直跑时是 undefined —— 要判空）
  if (app.isPackaged && process.resourcesPath) {
    push(path.join(process.resourcesPath, 'templates', filename));
  }

  // 2) bundle 运行：__dirname = <repo>/dist/main → dist/main/templates
  //    （webpack CopyTemplatesPlugin 复制；打包后该目录在 app.asar 内）
  push(path.join(__dirname, 'templates', filename));

  // 3) 源码直跑：__dirname = <repo>/src/main → src/templates
  push(path.join(__dirname, '..', 'templates', filename));

  // 4) 开发态 app 根目录（package.json 所在目录 = 仓库根）→ src/templates
  try {
    const appPath = app.getAppPath();
    push(path.join(appPath, 'src', 'templates', filename));
    push(path.join(appPath, 'templates', filename));
  } catch (_e) {
    // app 尚未就绪时忽略这一组候选
  }

  return candidates;
}

/**
 * 找到模板文件；找不到返回 null。
 * @param {string} filename
 * @returns {string|null}
 */
function findTemplatePath(filename) {
  for (const candidate of getTemplateCandidates(filename)) {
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
 * 取模板文件路径；找不到就抛错（错误信息带上已查找的候选，便于现场定位）。
 * @param {string} filename
 * @returns {string}
 */
function requireTemplatePath(filename) {
  const found = findTemplatePath(filename);
  if (found) return found;

  const tried = getTemplateCandidates(filename).join('、');
  throw new Error('模板文件缺失，请联系管理员（已查找：' + tried + '）');
}

module.exports = {
  TEMPLATE_FILES,
  getTemplateCandidates,
  findTemplatePath,
  requireTemplatePath,
};
