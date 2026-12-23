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
/** 异步文件 API：拖拽 / 预览 / 打包链路一律不用同步 IO（同步 IO 会卡住主进程）。 */
const fsp = fs.promises;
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
const { fileTypeOf } = require('../services/acceptanceUploadFiles');
const {
  requireEnum,
  requireString,
  optionalString,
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

/**
 * 本会话内「已导入文件」登记表：相对路径 → { fileType, originalName }。
 *
 * 外部文件导入（拖拽 / 对话框选中 → 复制进 data/files）时登记一次；
 * 验收上传单只允许引用登记在册的文件 —— 防止渲染层把**别的记录已有的附件**
 * 再挂一份（同一物理文件被两条记录引用，删掉一条就会把另一条的文件一起删掉）。
 */
const importedFiles = new Map();
const IMPORTED_FILES_LIMIT = 500;

function registerImportedFile(relPath, meta) {
  importedFiles.set(relPath, meta);
  while (importedFiles.size > IMPORTED_FILES_LIMIT) {
    const oldest = importedFiles.keys().next().value;
    importedFiles.delete(oldest);
  }
}

/** 是否是本会话导入的文件。 */
function isImportedFile(relPath) {
  return typeof relPath === 'string' && importedFiles.has(relPath);
}

/** 取导入登记信息（不存在返回 null）。 */
function getImportedFile(relPath) {
  return typeof relPath === 'string' ? (importedFiles.get(relPath) || null) : null;
}

/** 仅测试用：清空导入登记表。 */
function _resetImportedFiles() {
  importedFiles.clear();
}

/** 允许上传的外部文件扩展名。 */
const UPLOAD_EXTENSIONS = [
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
];

const SELECT_FILE_FILTERS = {
  image: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }],
  pdf: [{ name: 'PDF', extensions: ['pdf'] }],
  document: [{ name: '文档', extensions: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png', 'gif', 'webp'] }],
  // 项目文件管理用：PDF / Word / Excel / PPT
  project: [{ name: '项目文件', extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'] }],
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
    await fsp.mkdir(filesDir, { recursive: true });
    const filename = crypto.randomUUID() + ext;
    const destAbs = path.join(filesDir, filename);
    await fsp.copyFile(s, destAbs);
    // 返回相对路径，附件 file_path 才能跨机器可移植
    return path.posix.join('files', filename);
  });

  // 读附件（限 data 目录内）
  ipcMain.handle('file:readFile', async (_event, filePath) => {
    const p = requireAttachmentPath(filePath, 'filePath');
    const abs = resolveAttachmentPathSafe(p);
    let data;
    try {
      data = await fsp.readFile(abs);
    } catch {
      return null;
    }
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
    await fsp.copyFile(abs, result.filePath);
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
    const named = [];
    items.forEach((item) => {
      let name = item.name;
      let seq = 1;
      while (used.has(name.toLowerCase())) {
        const ext = path.extname(name);
        const base = ext ? name.slice(0, name.length - ext.length) : name;
        name = `${base}(${seq++})${ext}`;
      }
      used.add(name.toLowerCase());
      named.push({ abs: item.abs, name });
    });

    // ⚠️ 用 addLocalFileAsync 从磁盘路径**直接**加文件：不再把每个附件整读进内存
    //    （旧的 fs.readFileSync + zip.addFile 会一次性吃掉全部附件体积）。
    for (const item of named) {
      await new Promise((resolve, reject) => {
        zip.addLocalFileAsync({ localPath: item.abs, zipName: item.name }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }

    const result = await dialog.showSaveDialog({
      defaultPath: sanitizeFileName(defaultName || '附件打包.zip', 'defaultName', '附件打包.zip'),
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await fsp.writeFile(result.filePath, zip.toBuffer());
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
    await fsp.writeFile(result.filePath, buffer);
    authorizePath(result.filePath);
    return result.filePath;
  });

  // 外部文件一次性导入（拖拽 / 对话框选中）：
  // 「授权 + 复制进 data/files」在主进程**一次异步完成**，渲染层只 await。
  //
  // ⚠️ 安全（R2/R3）：
  //   - source='drop' 的路径由 preload 用 webUtils.getPathForFile 从真实 File 解析，
  //     渲染层无法凭空指定磁盘路径（preload 只接受 File 对象；字符串会被判成 dialog）。
  //   - source='dialog' 的路径必须在本会话授权集合内（系统对话框选出来的），
  //     否则**整个请求拒绝**（不让渲染层把任意路径变成读文件原语）。
  //   - 扩展名白名单 + 目标文件名随机化（uuid）+ 落点固定在 data/files 内。
  //
  // 单个文件失败不影响其它：成功进 files，失败进 failed（带可见原因）。
  ipcMain.handle('file:importFiles', (_event, entries) => {
    const list = requireArray(entries, 'entries', { maxLen: 100, nonEmpty: true });

    // ⚠️ 入参校验**同步**完成（R9：非法入参必须同步抛错，不能变成 Promise rejection）。
    //    这里只做形状 / 授权校验，真正的读盘与复制放到后面的异步段。
    const prepared = [];
    const rejected = [];
    for (let i = 0; i < list.length; i++) {
      const entry = requireObject(list[i], `entries[${i}]`);
      const source = requireEnum(entry.source, `entries[${i}].source`, ['drop', 'dialog']);
      const src = requireString(entry.path, `entries[${i}].path`, { max: 4096, trim: false, allowEmpty: true });
      const label =
        path.basename(optionalString(entry.name, `entries[${i}].name`, { max: 500 }) || '') ||
        path.basename(src) ||
        `文件${i + 1}`;
      if (!src) {
        rejected.push({ name: label, reason: '不是磁盘文件' });
        continue;
      }
      if (!path.isAbsolute(src)) {
        throw new Error(`entries[${i}].path 必须是绝对路径`);
      }
      if (source === 'dialog' && !isAuthorizedPath(src)) {
        throw new Error('src 必须是本次会话中经对话框选中的文件');
      }
      prepared.push({ src, label });
    }

    return (async () => {
      const files = [];
      const failed = rejected.slice();
      for (const item of prepared) {
        const ext = path.extname(item.src).toLowerCase();
        if (!UPLOAD_EXTENSIONS.includes(ext)) {
          failed.push({ name: item.label, reason: '不支持的文件类型' });
          continue;
        }
        let stat;
        try {
          stat = await fsp.stat(item.src);
        } catch {
          failed.push({ name: item.label, reason: '源文件不存在' });
          continue;
        }
        if (!stat.isFile()) {
          failed.push({ name: item.label, reason: '不是普通文件' });
          continue;
        }
        try {
          const filesDir = getFilesDir();
          await fsp.mkdir(filesDir, { recursive: true });
          const filename = crypto.randomUUID() + ext;
          await fsp.copyFile(item.src, path.join(filesDir, filename));
          const rel = path.posix.join('files', filename);
          const originalName = path.basename(item.src);
          const fileType = fileTypeOf(item.src);
          registerImportedFile(rel, { fileType, originalName });
          // 一并返回源文件字节数：项目文件管理要把它落库（列表显示文件大小），
          // 免得渲染层再 stat 磁盘。复制后的文件与源文件同大小。
          files.push({ name: originalName, filePath: rel, fileType, ext, size: stat.size });
        } catch (e) {
          failed.push({ name: item.label, reason: e.message || String(e) });
        }
      }
      return { files, failed };
    })();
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
  isImportedFile,
  getImportedFile,
  _resetImportedFiles,
  UPLOAD_EXTENSIONS,
};
