/**
 * services/acceptanceUploadFiles.js — 验收上传单的物理文件工具
 *
 * 只做两件事：把外部文件复制进 data/files/，把 data 内的附件文件删掉。
 * 路径边界一律走 paths.resolveAttachmentPathSafe（R3）。
 */

const fs = require('fs');
/** 异步文件 API：复制走异步，避免大文件把主进程卡住。 */
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

// ⚠️ '../paths' 惰性加载：paths.js 在模块加载期就会 require('electron')，
//    而 services 会被测试基座（jest-setup → jest-service-backend）在 setup 阶段
//    加载 —— 那时测试文件自己的 electron mock 还没注册，paths 会拿到真实 electron。
//    改成函数内 require，paths 就只在真正用到时才加载。
function paths() {
  return require('../paths');
}

/** 扩展名 → attachments.file_type（与 attachments.file_type 的枚举值对齐）。
 *  2026-12-29 起验收上传单放开 Excel（xls / xlsx → excel）。 */
const EXT_TO_FILE_TYPE = {
  '.pdf': 'pdf',
  '.doc': 'word',
  '.docx': 'word',
  '.xls': 'excel',
  '.xlsx': 'excel',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.png': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.bmp': 'image',
};

const ALLOWED_EXTENSIONS = Object.keys(EXT_TO_FILE_TYPE);

/** 由扩展名判定 file_type；不支持的扩展名返回 null。 */
function fileTypeOf(srcPath) {
  if (typeof srcPath !== 'string') return null;
  return EXT_TO_FILE_TYPE[path.extname(srcPath).toLowerCase()] || null;
}

/**
 * 复制外部文件进 data/files/<uuid>.<ext>，返回 { filePath, fileType, originalName }。
 *
 * ⚠️ 走 fs.promises：旧的 copyFileSync 会把整个复制过程堵在主进程事件循环上。
 */
async function copyIntoDataDir(srcPath) {
  const fileType = fileTypeOf(srcPath);
  if (!fileType) throw new Error('只支持 PDF / Word / Excel / 图片文件');
  if (!path.isAbsolute(srcPath)) throw new Error('src 必须是绝对路径');
  let stat;
  try {
    stat = await fsp.stat(srcPath);
  } catch {
    throw new Error('源文件不存在');
  }
  if (!stat.isFile()) {
    throw new Error('源文件不存在');
  }
  const filesDir = paths().getFilesDir();
  await fsp.mkdir(filesDir, { recursive: true });
  const ext = path.extname(srcPath).toLowerCase();
  const filename = crypto.randomUUID() + ext;
  await fsp.copyFile(srcPath, path.join(filesDir, filename));
  return {
    filePath: path.posix.join('files', filename),
    fileType,
    originalName: path.basename(srcPath),
  };
}

/** 删掉 data 内的附件文件（路径越界直接跳过）。文件不存在时静默跳过。 */
function removePhysicalFiles(filePaths) {
  for (const p of filePaths || []) {
    try {
      const abs = paths().resolveAttachmentPathSafe(p);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch {
      // 路径越界或文件不存在 → 跳过
    }
  }
}

module.exports = {
  ALLOWED_EXTENSIONS,
  EXT_TO_FILE_TYPE,
  fileTypeOf,
  copyIntoDataDir,
  removePhysicalFiles,
};
