/**
 * ipc/db.js — 只读 SELECT 通道（R1 读侧落地）
 *
 * 背景（已实测验证的 sql.js 行为）：
 *   prepare('SELECT 1; DROP TABLE t') → 只执行第一条，多语句注入安全 ✅
 *   prepare('UPDATE t SET a=99')      → 会真的执行写入！⚠️
 *   prepare('PRAGMA table_info(t)')   → 会执行 ⚠️
 *
 * 所以"读通道"不能靠字面判断是不是 SELECT，必须在主进程做关键字白名单。
 * sql.js 没有可靠的只读模式（PRAGMA query_only 在纯 JS 移植里不生效），
 * 应用层白名单是唯一可靠的主防线。
 *
 * 这是 R1「存量例外」条款的落地：68 处 SELECT 保留在渲染层，
 * 但主进程强制校验，渲染层因此拿不到任何写入通道。
 */

const { ipcMain } = require('electron');
const { query } = require('../database');

/** 禁止出现的关键字（按词边界匹配，避免误伤 total_price / created_at 等含子串的标识符）。 */
const FORBIDDEN_KEYWORDS = [
  'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'CREATE', 'REPLACE',
  'TRUNCATE', 'PRAGMA', 'ATTACH', 'DETACH', 'VACUUM', 'BEGIN',
  'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'REINDEX', 'ANALYZE',
];

/** 参数数组长度上限。 */
const MAX_PARAMS = 100;

class ReadOnlyViolationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReadOnlyViolationError';
  }
}

/**
 * 去掉 SQL 里的注释与字符串字面量，供关键字扫描使用。
 * 字符串字面量里的内容不参与关键字判断（例如 WHERE name = 'UPDATE' 合法）。
 */
function stripLiteralsAndComments(sql) {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1];

    // -- 行注释
    if (c === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    // /* */ 块注释
    if (c === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }
    // '...' 字符串字面量（含 '' 转义）
    if (c === "'") {
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") { i += 2; continue; }
        if (sql[i] === "'") { i++; break; }
        i++;
      }
      out += "''";
      continue;
    }
    // "..." 标识符引用
    if (c === '"') {
      i++;
      while (i < sql.length && sql[i] !== '"') i++;
      i++;
      out += '""';
      continue;
    }
    // `...` 标识符引用（MySQL 风格，防御性处理）
    if (c === '`') {
      i++;
      while (i < sql.length && sql[i] !== '`') i++;
      i++;
      out += '""';
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * 校验一条 SQL 是否为只读查询。
 * 规则见文件头注释。
 * @throws {ReadOnlyViolationError}
 */
function assertReadOnlySelect(sql, params) {
  if (typeof sql !== 'string' || sql.trim() === '') {
    throw new ReadOnlyViolationError('SQL 必须是非空字符串');
  }
  if (sql.length > 20000) {
    throw new ReadOnlyViolationError('SQL 过长');
  }
  if (params !== undefined && params !== null) {
    if (!Array.isArray(params)) {
      throw new ReadOnlyViolationError('params 必须是数组');
    }
    if (params.length > MAX_PARAMS) {
      throw new ReadOnlyViolationError(`params 长度不能超过 ${MAX_PARAMS}`);
    }
  }

  const cleaned = stripLiteralsAndComments(sql);
  const trimmed = cleaned.trim();

  // 1) 必须以 SELECT 或 WITH 开头
  if (!/^(select|with)\b/i.test(trimmed)) {
    throw new ReadOnlyViolationError('只允许 SELECT 查询');
  }

  // 2) 禁止分号分隔的多语句（允许末尾单个分号）
  const withoutTrailing = trimmed.replace(/;\s*$/, '');
  if (withoutTrailing.includes(';')) {
    throw new ReadOnlyViolationError('不允许执行多条 SQL 语句');
  }

  // 3) 关键字黑名单（词边界）
  const upper = trimmed.toUpperCase();
  for (const kw of FORBIDDEN_KEYWORDS) {
    const re = new RegExp(`\\b${kw}\\b`, 'i');
    if (re.test(upper)) {
      throw new ReadOnlyViolationError(`不允许执行 ${kw} 操作`);
    }
  }

  return true;
}

function registerDbHandlers() {
  ipcMain.handle('db:query', (_event, sql, params) => {
    assertReadOnlySelect(sql, params);
    return query(sql, params || []);
  });
}

module.exports = {
  registerDbHandlers,
  assertReadOnlySelect,
  stripLiteralsAndComments,
  ReadOnlyViolationError,
  FORBIDDEN_KEYWORDS,
};
