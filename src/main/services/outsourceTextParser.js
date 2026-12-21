/**
 * outsourceTextParser —— 外协工作量文本解析器（纯函数，无副作用、不写数据库）
 *
 * ⚠️ 本模块**不碰数据库、不碰 Electron**：只把一段自然语言工作量清单解析成
 *    「候选明细行 + 提示 + 日期候选」。落库由外协录入弹窗原有的【保存】完成。
 *    （ADR-0002：字段映射在主进程完成，渲染层不碰 SQL。）
 *
 * 规则（与设计稿 §3 的 1–7 条一一对应）：
 *   1. 逐行扫描，忽略空行
 *   2. 分组标题行（以「：」结尾且不含数字）→ 只切换其后各行的类别，自己不落行
 *   3. 「名称 数量*单价=金额」→ 落行；数量×单价 ≠ 金额 → 该行标 'amount-mismatch'
 *   4. 「名称 月.日」→ 日期候选，**不落行**（按「当前年 + 月.日」自己拼，
 *      不用 new Date('12.15') —— 那会被解析成 2001-12-15）
 *   5. 「名称 金额」→ 落行，数量/单价为空，金额取该数
 *   6. 名称含「网线」且全文只有一条网线明细 → 末尾括号说明段并进该行 remark（「；」连接）
 *   7. 类别推断不出或越界 → 归「其他费用」并标 'category-out-of-range'
 */

/** 合法类别枚举（主进程这一份是解析时的白名单；渲染层另有一份，取值必须一致）。 */
const CATEGORIES = ['设备安装费', '安装辅材费', '其他费用'];

/** 兜底类别（推断不出 / 越界时归这里）。 */
const OTHER_CATEGORY = '其他费用';

/**
 * 类别推断关键字（设计稿 §7 的样本词表）。
 * ⚠️ 顺序有意义：先判辅材类，再判安装类（"球机安装" 命中「安装」→ 设备安装费）。
 */
const CATEGORY_KEYWORDS = [
  { category: '安装辅材费', keywords: ['防水箱', '交换机', '网线', '辅材', '材料'] },
  { category: '设备安装费', keywords: ['球机', '枪机', '安装', '调试', '登高', '上电'] },
];

/** 「名称 数量*单价=金额」。 */
const MULT_LINE_RE = /^(.+?)\s*(\d+(?:\.\d+)?)\s*\*\s*(\d+(?:\.\d+)?)\s*=\s*(\d+(?:\.\d+)?)$/;
/** 「名称 月.日」。 */
const DATE_LINE_RE = /^(.+?)\s+(\d{1,2})\.(\d{1,2})$/;
/** 「名称 金额」。 */
const AMOUNT_LINE_RE = /^(.+?)\s+(\d+(?:\.\d+)?)$/;

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 当前年（只取年份，不做日期字符串解析）。 */
function currentYear() {
  return new Date().getFullYear();
}

/** 金额比较用的两位小数。 */
function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/** 按关键字猜类别；猜不到返回 null。 */
function matchKeyword(text) {
  const s = String(text || '');
  if (!s) return null;
  for (const { category, keywords } of CATEGORY_KEYWORDS) {
    for (const kw of keywords) {
      if (s.includes(kw)) return category;
    }
  }
  return null;
}

/**
 * 解析类别。
 * @returns {{ category: string, ok: boolean }} ok=false 表示「推断不出 / 越界」→ 标红。
 */
function resolveCategory(text, categories) {
  const t = String(text || '').trim();
  // 1) 本身就是合法枚举值 → 直接用（不标红）
  if (categories.includes(t)) return { category: t, ok: true };
  // 2) 关键字命中 → 用命中的类别
  const hit = matchKeyword(t);
  if (hit && categories.includes(hit)) return { category: hit, ok: true };
  // 3) 推断不出 / 越界 → 归「其他费用」并标红
  return { category: OTHER_CATEGORY, ok: false };
}

/**
 * 解析一段外协工作量文本。
 * @param {string} text 整段粘贴文本
 * @param {string[]} [categories] 合法类别枚举（缺省用本模块的 CATEGORIES）
 * @returns {{ rows: Array<object>, hints: Array<{level: string, text: string}>, dateCandidate: object|null }}
 */
function parseWorkload(text, categories = CATEGORIES) {
  const cats = Array.isArray(categories) && categories.length ? categories : CATEGORIES;
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');

  const rows = [];
  const hints = [];
  const unreadable = [];

  // 末尾括号说明段（以「（」或「(」开头）先摘出来，最后按规则 6 处理
  const noteLines = [];
  const bodyLines = [];
  for (const line of lines) {
    if (/^[（(]/.test(line)) {
      noteLines.push(line);
      continue;
    }
    bodyLines.push(line);
  }

  // 当前分组标题给出的类别（null = 还没遇到分组标题）
  let currentCategory = null;
  let currentOk = true;
  let dateCandidate = null;

  for (const line of bodyLines) {
    // 规则 2：分组标题行（以「：」结尾且不含数字）
    if (/[：:]$/.test(line) && !/\d/.test(line)) {
      const title = line.replace(/[：:]$/, '').trim();
      const r = resolveCategory(title, cats);
      currentCategory = r.category;
      currentOk = r.ok;
      if (!r.ok) {
        hints.push({
          level: 'warn',
          text: `分组「${title}」认不出类别，其后的明细已归到「${OTHER_CATEGORY}」`,
        });
      }
      continue;
    }

    // 规则 3：「名称 数量*单价=金额」
    let m = line.match(MULT_LINE_RE);
    if (m) {
      const name = m[1].trim();
      const quantity = Number(m[2]);
      const unitPrice = Number(m[3]);
      const amount = Number(m[4]);
      const flags = [];
      const calc = round2(quantity * unitPrice);
      if (Math.abs(calc - amount) > 0.005) {
        flags.push('amount-mismatch');
        hints.push({
          level: 'warn',
          text: `「${name}」金额对不上（${m[2]}×${m[3]}=${calc}，原文写 ${m[4]}）`,
        });
      }
      const cat = currentCategory
        ? { category: currentCategory, ok: currentOk }
        : resolveCategory(name, cats);
      if (!cat.ok) flags.push('category-out-of-range');
      rows.push({
        category: cat.category,
        name,
        quantity,
        unitPrice,
        amount,
        remark: '',
        flags,
      });
      continue;
    }

    // 规则 4：「名称 月.日」→ 日期候选，不落行
    m = line.match(DATE_LINE_RE);
    if (m) {
      const month = Number(m[2]);
      const day = Number(m[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        if (!dateCandidate) {
          dateCandidate = { month, day };
          hints.push({
            level: 'info',
            text: `已把「${line}」按 ${currentYear()}-${pad2(month)}-${pad2(day)} 填入施工日期；若要当作金额，请自己加一行`,
          });
        } else {
          hints.push({
            level: 'warn',
            text: `又出现一个日期「${line}」，仍按第一个日期填入施工日期`,
          });
        }
        continue;
      }
      // 不是合法日期 → 落到下面的单金额 / 读不懂判断
    }

    // 规则 5：「名称 金额」
    m = line.match(AMOUNT_LINE_RE);
    if (m) {
      const name = m[1].trim();
      const amount = Number(m[2]);
      const cat = currentCategory
        ? { category: currentCategory, ok: currentOk }
        : resolveCategory(name, cats);
      const flags = [];
      if (!cat.ok) flags.push('category-out-of-range');
      rows.push({
        category: cat.category,
        name,
        quantity: null,
        unitPrice: null,
        amount,
        remark: '',
        flags,
      });
      continue;
    }

    // 规则 2/5 都不匹配 → 读不懂，整行跳过并进提示
    unreadable.push(line);
  }

  // 规则 6：括号说明段 → 合并到唯一的网线行，否则提示
  if (noteLines.length > 0) {
    const netRows = rows.filter((r) => r.name.includes('网线'));
    if (netRows.length === 1) {
      const note = noteLines
        .map((l) => l.replace(/^[（(]/, '').replace(/[）)]$/, '').trim())
        .filter(Boolean)
        .join('；');
      if (note) {
        netRows[0].remark = netRows[0].remark ? `${netRows[0].remark}；${note}` : note;
      }
    } else {
      hints.push({ level: 'warn', text: '末尾说明没有对应行，可手工填' });
    }
  }

  // 读不懂的行 → 提示
  if (unreadable.length > 0) {
    hints.push({
      level: 'warn',
      text: `${unreadable.length} 处没读懂：「${unreadable.join('」「')}」`,
    });
  }

  // 汇总提示
  if (rows.length === 0 && !dateCandidate) {
    hints.push({ level: 'warn', text: '没有解析出任何明细行' });
  } else {
    hints.unshift({ level: 'info', text: `解析完成：填入 ${rows.length} 行明细` });
  }

  return { rows, hints, dateCandidate };
}

module.exports = {
  CATEGORIES,
  parseWorkload,
};
