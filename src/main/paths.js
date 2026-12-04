const { app } = require('electron');
const fs = require('fs');
const path = require('path');

function getInstallDir() {
  if (app.isPackaged) return path.dirname(app.getPath('exe'));
  return app.getAppPath();
}

function getDataDir() {
  return path.join(getInstallDir(), 'data');
}

function getDbDir() {
  return path.join(getDataDir(), 'db');
}

function getFilesDir() {
  return path.join(getDataDir(), 'files');
}

function getDbPath() {
  return path.join(getDbDir(), 'construction.db');
}

function resolveAttachmentPath(relOrAbs) {
  if (path.isAbsolute(relOrAbs)) return relOrAbs;
  return path.join(getDataDir(), relOrAbs);
}

/**
 * 判断绝对路径是否落在 data 目录内（含 data 目录本身）。
 * 用于 R3：所有来自渲染层的文件路径都必须过这一关。
 */
function isInsideDataDir(absPath) {
  if (typeof absPath !== 'string' || absPath === '') return false;
  const base = path.resolve(getDataDir());
  const abs = path.resolve(absPath);
  // Windows 上大小写不敏感，统一小写再比，避免 C:\ vs c:\ 误判
  const normBase = process.platform === 'win32' ? base.toLowerCase() : base;
  const normAbs = process.platform === 'win32' ? abs.toLowerCase() : abs;
  return normAbs === normBase || normAbs.startsWith(normBase + path.sep);
}

/** 不在 data 目录内则抛错（拒绝执行后续 fs.* / shell.*）。 */
function assertInsideDataDir(absPath) {
  if (!isInsideDataDir(absPath)) {
    throw new Error('非法文件路径：必须位于数据目录内');
  }
  return absPath;
}

/**
 * 解析附件路径并做 data 目录边界断言。
 * 相对路径按 data 目录解析；绝对路径原样使用但仍需落在 data 内。
 * 用于所有 IPC 入口（file:readFile / file:deleteFile / shell:openPath）。
 */
function resolveAttachmentPathSafe(relOrAbs) {
  if (typeof relOrAbs !== 'string' || relOrAbs === '') {
    throw new Error('非法文件路径：路径不能为空');
  }
  const abs = resolveAttachmentPath(relOrAbs);
  return assertInsideDataDir(abs);
}

function isDataDirWritable() {
  try {
    fs.mkdirSync(getDataDir(), { recursive: true });
    const probe = path.join(getDataDir(), '.write-test');
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  getInstallDir,
  getDataDir,
  getDbDir,
  getFilesDir,
  getDbPath,
  resolveAttachmentPath,
  resolveAttachmentPathSafe,
  isInsideDataDir,
  assertInsideDataDir,
  isDataDirWritable,
};