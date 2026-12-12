/**
 * ipc/files.js — 文件与对话框 handler（R2 校验 + R3 路径边界）
 *
 * 会话内授权路径集合（authorizedPaths）：
 *   - 用户经系统对话框选出的外部文件（file:selectFiles / dialog:selectExcel）
 *   - 本进程自己导出的文件（excel:generateWorkbook / word:* / dialog:saveFile）
 * 这些路径本就在 data 目录外，靠"对话框选出来 / 本进程写出来"这一事实保证安全，
 * 不适用 data 目录边界（R3 例外条款）。
 * 其余所有路径（附件）必须落在 data 目录内。
 */

const { ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
/**
 * adm-zip —— 打包多选附件成 zip（依赖里已有，不新增第三方库）。
 * webpack 里按 externals 处理，避免把 node 端的 fs/zlib 打进 bundle。
 */
const AdmZip = require('adm-zip');
const {
  getFilesDir,
  resolveAttachmentPathSafe,
  isInsideDataDir,
} = require('../paths');
const {
  requireEnum,
  requireString,
  requireArray,
  requireObject,
  requireAttachmentPath,
  requireExternalExcelPath,
  requireBase64,
  sanitizeFileName,
} = require('./validate');

/** 会话内授权的外部绝对路径。 */
const authorizedPaths = new Set();

/** 记录一个用户授权的外部路径（对话框选中 / 本进程导出）。 */
function authorizePath(absPath) {
  if (typeof absPath === 'string' && path.isAbsolute(absPath)) {
    authorizedPaths.add(path.resolve(absPath));
  }
}

/** 判断某绝对路径是否在本会话内被授权过。 */
function isAuthorizedPath(p) {
  if (typeof p !== 'string') return false;
  return authorizedPaths.has(path.resolve(p));
}

/** 仅测试用：清空授权集合。 */
function _resetAuthorizedPaths() {
  authorizedPaths.clear();
}

/** 允许上传的外部文件扩展名。 */
const UPLOAD_EXTENSIONS = [
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx',
];

const SELECT_FILE_FILTERS = {
  image: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }],
  pdf: [{ name: 'PDF', extensions: ['pdf'] }],
  document: [{ name: '文档', extensions: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png', 'gif', 'webp'] }],
  all: [{ name: '所有文件', extensions: ['*'] }],
};

/** 只允许 http / https（R2 协议白名单）。 */
function assertSafeExternalUrl(url) {
  const s = requireString(url, 'url', { max: 4096, trim: false });
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    throw new Error('非法 URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('只允许打开 http / https 链接');
  }
  return parsed.href;
}

function registerFileHandlers() {
  // 用户选文件 → 记录授权路径
  ipcMain.handle('file:selectFiles', async (_event, fileType) => {
    const type = requireEnum(fileType, 'fileType', Object.keys(SELECT_FILE_FILTERS));
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: SELECT_FILE_FILTERS[type],
    });
    if (result.canceled) return [];
    result.filePaths.forEach(authorizePath);
    return result.filePaths;
  });

  // 复制外部文件进 data/files/<uuid>.<ext>，返回相对路径（可入库）
  ipcMain.handle('file:saveFile', async (_event, src) => {
    const s = requireString(src, 'src', { max: 4096, trim: false });
    if (!path.isAbsolute(s)) {
      throw new Error('src 必须是绝对路径');
    }
    if (!isAuthorizedPath(s)) {
      throw new Error('src 必须是本次会话中经对话框选中的文件');
    }
    const ext = path.extname(s).toLowerCase();
    if (!UPLOAD_EXTENSIONS.includes(ext)) {
      throw new Error('不支持的文件类型');
    }
    if (!fs.existsSync(s) || !fs.statSync(s).isFile()) {
      throw new Error('源文件不存在');
    }

    const filesDir = getFilesDir();
    if (!fs.existsSync(filesDir)) {
      fs.mkdirSync(filesDir, { recursive: true });
    }
    const filename = crypto.randomUUID() + ext;
    const destAbs = path.join(filesDir, filename);
    fs.copyFileSync(s, destAbs);
    // 返回相对路径，附件 file_path 才能跨机器可移植
    return path.posix.join('files', filename);
  });

  // 读附件（限 data 目录内）
  ipcMain.handle('file:readFile', async (_event, filePath) => {
    const p = requireAttachmentPath(filePath, 'filePath');
    const abs = resolveAttachmentPathSafe(p);
    if (!fs.existsSync(abs)) return null;
    const data = fs.readFileSync(abs);
    return { data: data.toString('base64'), ext: path.extname(abs) };
  });

  // 删附件（限 data 目录内）
  ipcMain.handle('file:deleteFile', async (_event, filePath) => {
    try {
      const p = requireAttachmentPath(filePath, 'filePath');
      const abs = resolveAttachmentPathSafe(p);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
      return true;
    } catch {
      return false;
    }
  });

  // 单个附件另存为（下载）：把 data 里的附件复制一份到用户选定的位置，原件不动。
  ipcMain.handle('file:downloadAttachment', async (_event, { filePath, defaultName }) => {
    const p = requireAttachmentPath(filePath, 'filePath');
    const abs = resolveAttachmentPathSafe(p);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      throw new Error('附件不存在');
    }
    const name = sanitizeFileName(defaultName || path.basename(abs), 'defaultName', '附件');
    const result = await dialog.showSaveDialog({
      defaultPath: name,
      filters: [{ name: '所有文件', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePath) return null;
    fs.copyFileSync(abs, result.filePath);
    authorizePath(result.filePath);
    return result.filePath;
  });

  // 多选附件打包成 zip 一次下载。
  // 附件路径逐个走 resolveAttachmentPathSafe（R3），名字去重避免同名互相覆盖。
  ipcMain.handle('file:downloadZip', async (_event, { entries, defaultName }) => {
    const list = requireArray(entries, 'entries', { maxLen: 200, nonEmpty: true });
    const items = [];
    let totalSize = 0;
    list.forEach((entry, i) => {
      requireObject(entry, `entries[${i}]`);
      const p = requireAttachmentPath(entry.filePath, `entries[${i}].filePath`);
      const abs = resolveAttachmentPathSafe(p);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        throw new Error(`附件不存在: ${entry.filePath}`);
      }
      totalSize += fs.statSync(abs).size;
      items.push({
        abs,
        name: sanitizeFileName(entry.name || path.basename(abs), `entries[${i}].name`, `附件${i + 1}`),
      });
    });
    if (totalSize > 512 * 1024 * 1024) {
      throw new Error('附件总大小超过 512MB，请分批打包下载');
    }

    const zip = new AdmZip();
    const used = new Set();
    items.forEach((item) => {
      let name = item.name;
      let seq = 1;
      while (used.has(name.toLowerCase())) {
        const ext = path.extname(name);
        const base = ext ? name.slice(0, name.length - ext.length) : name;
        name = `${base}(${seq++})${ext}`;
      }
      used.add(name.toLowerCase());
      zip.addFile(name, fs.readFileSync(item.abs));
    });

    const result = await dialog.showSaveDialog({
      defaultPath: sanitizeFileName(defaultName || '附件打包.zip', 'defaultName', '附件打包.zip'),
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
    });
    if (result.canceled || !result.filePath) return null;
    fs.writeFileSync(result.filePath, zip.toBuffer());
    authorizePath(result.filePath);
    return result.filePath;
  });
  ipcMain.handle('dialog:selectExcel', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }],
    });
    if (result.canceled) return null;
    authorizePath(result.filePaths[0]);
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:saveFile', async (_event, { data, defaultName, filters }) => {
    const base64 = requireBase64(data, 'data');
    const name = sanitizeFileName(defaultName, 'defaultName');
    const result = await dialog.showSaveDialog({
      filters: filters || [{ name: '所有文件', extensions: ['*'] }],
      defaultPath: name,
    });
    if (result.canceled) return null;
    const buffer = Buffer.from(base64, 'base64');
    fs.writeFileSync(result.filePath, buffer);
    authorizePath(result.filePath);
    return result.filePath;
  });

  // 拖拽上传：preload 在把真实 File 对象转成路径的那一刻同步授权。
  // 安全依据：webUtils.getPathForFile 只接受真实 File 对象（来自用户手势），
  // 渲染层无法凭空伪造任意路径，且该 channel 没有经 contextBridge 暴露给渲染层。
  ipcMain.on('file:authorizeDropped', (_event, absPath) => {
    authorizePath(absPath);
  });

  // 打开本地文件：附件（data 内）或本会话授权的导出文件
  ipcMain.handle('shell:openPath', async (_event, filePath) => {
    const p = requireString(filePath, 'filePath', { max: 4096, trim: false });
    let abs;
    if (path.isAbsolute(p)) {
      const resolved = path.resolve(p);
      if (isInsideDataDir(resolved) || isAuthorizedPath(resolved)) {
        abs = resolved;
      } else {
        throw new Error('非法文件路径：必须是附件或本次会话导出的文件');
      }
    } else {
      abs = resolveAttachmentPathSafe(p);
    }
    return shell.openPath(abs);
  });

  // 打开外部链接：仅 http / https
  ipcMain.handle('shell:openExternal', (_event, url) => {
    const safeUrl = assertSafeExternalUrl(url);
    return shell.openExternal(safeUrl);
  });
}

module.exports = {
  registerFileHandlers,
  authorizePath,
  isAuthorizedPath,
  assertSafeExternalUrl,
  _resetAuthorizedPaths,
  UPLOAD_EXTENSIONS,
};
