/**
 * validate.js — IPC 入参校验工具（R2）
 *
 * 所有 ipcMain.handle 的入参都必须在主进程过一遍校验，不能信任渲染层。
 * 校验失败一律 throw，错误信息只描述"哪个字段不对"，不回显完整入参。
 */

const fs = require('fs');
const path = require('path');

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

function fail(message) {
  throw new ValidationError(message);
}

/** 必须是正整数（用于 id）。 */
function requireInt(value, name) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    fail(`${name} 必须是正整数`);
  }
  return value;
}

/** 允许 null/undefined 的正整数。 */
function optionalInt(value, name) {
  if (value === null || value === undefined || value === '') return null;
  return requireInt(value, name);
}

/** 必须是有限数字。 */
function requireNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${name} 必须是数字`);
  }
  return value;
}

/**
 * 必须是不小于 0 的有限数字（数量 / 单价）。
 *
 * 负数会算出负总价、负合同金额，污染所有统计与报表；
 * 渲染层虽有部分防御（输入框 Math.max(0,...)），主进程必须独立兜底。
 */
function requireNonNegativeNumber(value, name) {
  const n = requireNumber(value, name);
  if (n < 0) {
    fail(`${name} 不能为负数`);
  }
  return n;
}

/**
 * 必须是大于 0 的有限数字（运单关联数量等必须为正的行）。
 */
function requirePositiveNumber(value, name) {
  const n = requireNumber(value, name);
  if (n <= 0) {
    fail(`${name} 必须大于 0`);
  }
  return n;
}

/**
 * 必须是字符串。
 * @param {object} [opts]
 * @param {number} [opts.max]         最大长度（默认 10000）
 * @param {boolean} [opts.allowEmpty] 是否允许空串（默认 false）
 * @param {boolean} [opts.trim]       是否去除首尾空白（默认 true）
 */
function requireString(value, name, opts = {}) {
  const { max = 10000, allowEmpty = false, trim = true } = opts;
  if (typeof value !== 'string') {
    fail(`${name} 必须是字符串`);
  }
  const out = trim ? value.trim() : value;
  if (!allowEmpty && out === '') {
    fail(`${name} 不能为空`);
  }
  if (out.length > max) {
    fail(`${name} 长度不能超过 ${max}`);
  }
  return out;
}

/** 可为空的字符串（null/undefined/'' → 返回 ''）。 */
function optionalString(value, name, opts = {}) {
  if (value === null || value === undefined) return '';
  return requireString(value, name, { ...opts, allowEmpty: true });
}

/** 必须属于给定枚举。 */
function requireEnum(value, name, allowed) {
  if (!allowed.includes(value)) {
    fail(`${name} 取值非法`);
  }
  return value;
}

/**
 * 必须是数组。
 * @param {object} [opts]
 * @param {number} [opts.maxLen]   最大长度（默认 1000）
 * @param {boolean} [opts.nonEmpty] 是否要求非空（默认 false）
 */
function requireArray(value, name, opts = {}) {
  const { maxLen = 1000, nonEmpty = false } = opts;
  if (!Array.isArray(value)) {
    fail(`${name} 必须是数组`);
  }
  if (nonEmpty && value.length === 0) {
    fail(`${name} 不能为空数组`);
  }
  if (value.length > maxLen) {
    fail(`${name} 长度不能超过 ${maxLen}`);
  }
  return value;
}

/** 必须是正整数数组。 */
function requireIntArray(value, name, opts = {}) {
  const arr = requireArray(value, name, opts);
  arr.forEach((v, i) => requireInt(v, `${name}[${i}]`));
  return arr;
}

/** 必须是对象（非数组、非 null）。 */
function requireObject(value, name) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${name} 必须是对象`);
  }
  return value;
}

/**
 * 校验"对渲染层开放的对象"的键名必须全部落在白名单内。
 * 用于防止键名被直接拼进 SQL（contract:update 的注入面）。
 */
function requireAllowedKeys(obj, name, allowedKeys) {
  requireObject(obj, name);
  const bad = Object.keys(obj).filter(k => !allowedKeys.includes(k));
  if (bad.length > 0) {
    fail(`${name} 含不允许的字段: ${bad.join(', ')}`);
  }
  return obj;
}

/** 日期字符串：YYYY-MM-DD（或可被 Date 解析的 ISO 字符串）。 */
function requireDateString(value, name, opts = {}) {
  const s = requireString(value, name, { max: 40 });
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    fail(`${name} 不是合法日期`);
  }
  if (opts.noFuture && d.getTime() > Date.now() + 86400000) {
    fail(`${name} 不能晚于当前日期`);
  }
  return s;
}

/**
 * 可为空的非负整数（允许 0；缺省 / null / undefined → null）。
 * 用于文件字节数这类「非负整数且可能缺省」的字段。
 */
function optionalNonNegativeInt(value, name) {
  if (value === null || value === undefined || value === '') return null;
  const n = requireNumber(value, name);
  if (!Number.isInteger(n) || n < 0) fail(`${name} 必须是非负整数`);
  return n;
}

/** 可为空的日期字符串。 */
function optionalDateString(value, name) {
  if (value === null || value === undefined || value === '') return '';
  return requireDateString(value, name);
}

/**
 * 外部 Excel 文件路径（用户经系统对话框选出的文件，本就在 data 目录外）。
 * 校验：绝对路径 + 扩展名白名单 + 文件存在且是普通文件。
 * 不做 data 目录限制——那是 file:saveFile / excel:parseWorkbook 的业务前提。
 */
const EXCEL_EXTENSIONS = ['.xlsx', '.xls'];

function requireExternalExcelPath(value, name) {
  const s = requireString(value, name, { max: 4096, trim: false });
  if (!path.isAbsolute(s)) {
    fail(`${name} 必须是绝对路径`);
  }
  const ext = path.extname(s).toLowerCase();
  if (!EXCEL_EXTENSIONS.includes(ext)) {
    fail(`${name} 必须是 Excel 文件（.xlsx / .xls）`);
  }
  let stat;
  try {
    stat = fs.statSync(s);
  } catch {
    fail(`${name} 指向的文件不存在`);
  }
  if (!stat.isFile()) {
    fail(`${name} 必须是普通文件`);
  }
  return s;
}

/**
 * 附件路径（DB 里存的相对路径 files/<uuid>.<ext>）。
 * 只做形状校验，真正的边界断言在 paths.resolveAttachmentPathSafe 里。
 */
function requireAttachmentPath(value, name) {
  const s = requireString(value, name, { max: 4096, trim: false });
  if (s.includes('\0')) {
    fail(`${name} 含非法字符`);
  }
  return s;
}

/** 去掉 defaultName 里的路径分隔符，防止默认路径被带偏。 */
function sanitizeFileName(value, name, fallback = 'export') {
  if (typeof value !== 'string' || value.trim() === '') return fallback;
  const cleaned = value
    .replace(/[\\/]/g, '_')
    .replace(/[<>:"|?*\x00-\x1f]/g, '_')
    .trim();
  if (cleaned === '' || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned.slice(0, 200);
}

/** 校验 base64 字符串。 */
function requireBase64(value, name, opts = {}) {
  const { maxLen = 100 * 1024 * 1024 } = opts;
  if (typeof value !== 'string') {
    fail(`${name} 必须是 base64 字符串`);
  }
  if (value.length > maxLen) {
    fail(`${name} 体积过大`);
  }
  if (value.length > 0 && !/^[A-Za-z0-9+/=\s]*$/.test(value)) {
    fail(`${name} 不是合法 base64`);
  }
  return value;
}

module.exports = {
  ValidationError,
  requireInt,
  optionalInt,
  optionalNonNegativeInt,
  requireNumber,
  requireNonNegativeNumber,
  requirePositiveNumber,
  requireString,
  optionalString,
  requireEnum,
  requireArray,
  requireIntArray,
  requireObject,
  requireAllowedKeys,
  requireDateString,
  optionalDateString,
  requireExternalExcelPath,
  requireAttachmentPath,
  sanitizeFileName,
  requireBase64,
};
