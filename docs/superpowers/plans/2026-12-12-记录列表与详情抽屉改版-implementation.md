# 记录列表与详情抽屉改版 · 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把发货 / 安装 / 外协 / 验收上传四类列表页统一到一套自研通用表格（可拖拽列宽、复选框勾选导出），把「详情弹窗」换成右侧只读抽屉，并把图片与附件的上传入口统一收敛到新增/编辑弹窗。

**Architecture:** 新增四个自研件 —— DataTable（表头 / 列宽 / 复选框 / 行点击）、useColumnWidths（列宽拖拽 + localStorage 持久化）、RecordDrawer（右侧只读抽屉）、SearchInput（共用搜索框）。四个记录页用 DataTable 渲染列表、用 RecordDrawer 展示单条详情、用列表复选框驱动批量导出；上传入口从详情弹窗搬到新增/编辑弹窗，复用拖拽修复分支已有的 DropZone / useDropImport / useImageDataUrl / imageCache，不新写拖拽实现。样式唯一来源仍是 renderer/styles/global.css。

**Tech Stack:** Electron + React 19 + sql.js（本地 SQLite）+ webpack 三 config + Jest 30（jsdom 环境）+ @testing-library/react 16 + astryx 0.7 组件封装。无新增第三方依赖。

---

## Global Constraints

以下约束对**每一个** Task 都生效，Task 内不再重复。

- 数据库结构、业务字段、service 层接口、IPC channel 签名**一律不变**；本轮只改渲染层与样式。
- 不引入第三方表格库；通用表格组件自研，落在 `renderer/components/`。
- 样式唯一来源是 `renderer/styles/global.css`；新增样式不得写裸 hex，优先用 :root 已有语义令牌，确实没有才在 :root 补一个。
- 详情一律走**右侧抽屉**：宽 560px、半透明蒙版、内容单栏、底部一个「关闭」、点蒙版退出、Esc 退出；新增/编辑仍用居中弹窗（`ui/Modal`）。
- 抽屉**只读**：不放编辑 / 删除按钮；所有写操作在列表操作列。
- 操作列 = **文字按钮平铺**，不用下拉、不用图标方块；发货 = 编辑 / 删除 / 回填快递单，安装与外协 = 编辑 / 删除。
- **列表不显示附件列**（发货 / 安装 / 外协记录、验收上传页统统去掉），附件在抽屉里看。
- **发货记录去掉数量列**；安装记录保留数量列（设计稿只点名发货）。
- **备注列固定放在操作列前一格**。
- 每张表左侧加**复选框列**，表头带全选；未勾选任何行时导出按钮**禁用**。
- 导出接口参数不变，只把 id 列表来源从多选弹窗换成列表勾选：`word.generateConfirmation` / `word.generateAcceptance` / `excel.generateOutsourceDetail` 的调用签名保持原样。
- 删除「选择发货记录 / 选择安装记录 / 选择外协记录」三个多选弹窗及其状态。
- 列宽：拖表头分隔线调整，**按百分比**；存 localStorage（key = `datatable.columns.<tableId>`，值 = 列 key → 百分比）；复选框列与操作列**不可拖**；其余列最小 6%；**不做双击恢复默认**；总宽恒为 100%，不出现横向溢出。
- localStorage 里的列宽快照非法（缺列 / 多列 / 值 ≤0 或 >100 / 合计 >100）时**回落该表默认列宽，不报错**。
- 搜索框：框内左侧放大镜 + 可清空按钮，**宽 300px**；账号管理 / 发货报表 / 安装报表三处统一成同一套。
- 计数文字**全删**：账号管理「共 N 个平台 · M 个账号」（含空态那一句）、发货报表与安装报表「显示 N / M 项」「导出范围：…」。
- 归档项目（`contracts.status = '归档'`）的写操作按现有 `contractGuard` 规则禁用，抽屉仍可只读查看。
- **上传入口搬家（硬约束）**：改完之后，**新增/编辑弹窗 = 唯一的图片与附件上传入口**，**抽屉 = 只读展示 + 图片预览 + 附件下载 / 打包下载**。
- **Phase B 必须复用拖拽修复的共用实现**：`renderer/components/DropZone.jsx`、`renderer/components/DragDropGuard.jsx`、`renderer/hooks/useDropImport.js`、`renderer/hooks/useImageDataUrl.js`、`renderer/utils/imageCache.js`。不新写拖拽实现、不新造图片缓存、不改这五个文件的对外 API。
- 上传走 `file.importFiles` 返回的 `filePath`（已在 `data/files` 下的相对路径），**不再调用 `file.saveFile`**。
- **被测试钉死、不得改动的文案与类名**：📋 请购单 / 📋 导出到货确认单 / 📋 导出项目验收单 / 📋 新建验收上传单 / 📥 下载模板 / 📤 从Excel导入 / ✕；类名 `tag-green` / `tag-orange` / `tag-gray`；合同清单增补行的行内 `background: #fffde7` 与「补:」的行内 `color: #f57f17`；安装超量「超出!」的行内 `color: #c62828`；Dashboard 进度条的行内 width / background。
- 归档只读判定只看 `'归档'` 这一个字面值；其余状态（`'已完成'` / 空串 / NULL）一律视为进行中。
- 测试命令：单文件 `npx jest <path> --runInBand`；全量 `npx jest --runInBand`；构建 `npm run build`。
- **阶段顺序**：Phase A 只新建文件，与拖拽修复合入 main 之前的任何提交**零文件重叠**，可并行推进；**Phase B 必须在拖拽修复合入 main 之后**才能开工（Phase B 要改的文件与拖拽修复重叠）。

---
## 文件结构清单

### 新建（Phase A，与拖拽修复零文件重叠）

| 路径 | 职责 |
|---|---|
| `renderer/hooks/useColumnWidths.js` | 列宽拖拽计算 + localStorage 读写 + 非法值回落；纯函数与 hook 同文件，便于单测 |
| `renderer/components/DataTable.jsx` | 通用表格：colgroup 百分比、吸顶表头、列宽拖拽手柄、复选框列、行点击、省略号浮层（并迁入 TruncatedText） |
| `renderer/components/SearchInput.jsx` | 共用搜索框：框内放大镜 + 清空按钮，宽 300px |
| `renderer/components/RecordDrawer.jsx` | 右侧只读抽屉：原生 dialog 承载，560px 面板、蒙版点击 / Esc 关闭、底部一个「关闭」 |
| `src/__tests__/use-column-widths.test.js` | 列宽计算与持久化单测 |
| `src/__tests__/datatable.test.jsx` | DataTable 表头 / 列宽 / 复选框 / 行点击单测 |
| `src/__tests__/search-input.test.jsx` | 搜索框单测 |
| `src/__tests__/record-drawer.test.jsx` | 抽屉只读性与关闭行为单测 |
| `src/__tests__/datatable-styles.test.jsx` | global.css 契约单测（新组件样式 + 表头统一） |

### 改动（Phase B，需在拖拽修复合入 main 之后做）

| 路径 | 职责 |
|---|---|
| `renderer/components/ShipmentsTab.jsx` | 发货记录页：DataTable + 抽屉 + 勾选导出 + 上传入口搬进录入弹窗 |
| `renderer/components/InstallationsTab.jsx` | 安装记录页：同上（保留数量列） |
| `renderer/components/OutsourceTab.jsx` | 外协记录页：同上 + 外协明细表勾选导出 |
| `renderer/components/AcceptanceWorkbench.jsx` | 验收上传工作台：抽屉化、去附件列、去「查看附件」 |
| `renderer/components/CredentialsTab.jsx` | 账号管理：换成 SearchInput、删计数文字 |
| `renderer/components/ShipmentReport.jsx` | 发货报表：换成 SearchInput、删计数文字、表头统一 |
| `renderer/components/InstallReport.jsx` | 安装报表：同上 |
| `renderer/pages/ContractDetail.jsx` | 合同清单表：只做表头类名对齐（保留 tfoot 三行小计与行内背景） |
| `renderer/styles/global.css` | 新组件样式 + 三套表头统一到合同清单标准 |
| `renderer/components/RecordAttachments.jsx` | 附件区改为抽屉内使用（附件列下线，行内上传入口随之下线） |
| `src/__tests__/**` | 受影响用例同步更新（见各 Task） |

### 删除（Phase B 末段，Task 12）

| 路径 | 删除原因 |
|---|---|
| `renderer/components/RecordTable.jsx` | 职责被 DataTable 接管，TruncatedText 迁入 DataTable.jsx |
| `renderer/components/ShipmentDetailModal.jsx` | 详情改走抽屉 |
| `renderer/components/InstallationDetailModal.jsx` | 详情改走抽屉 |
| `renderer/components/OutsourceDetailModal.jsx` | 详情改走抽屉 |
| `renderer/components/AttachmentViewerModal.jsx` | 验收上传页的「查看附件」被抽屉取代 |

### 保留不动

`renderer/components/RecordPickerModal.jsx`（验收上传单里「选择要关联的记录」仍在用它）、`renderer/components/RecordThumbnails.jsx`、`renderer/components/AttachmentImage.jsx`、`renderer/components/ImageViewer.jsx`、`renderer/components/ShipmentCard.jsx` / `InstallationCard.jsx` / `OutsourceCard.jsx`（CLAUDE.md 明确本轮保留）。

---

## Task 1: 列宽 hook（useColumnWidths）

**Phase A** · 前置条件：无。可与拖拽修复分支并行推进（本任务只新增两个文件）。

**Files:**
- Create: `renderer/hooks/useColumnWidths.js`
- Test: `src/__tests__/use-column-widths.test.js`

**Interfaces:**
- Consumes: 无（本任务是渲染层链路起点）
- Produces:
  - `export const COLUMN_WIDTHS_STORAGE_PREFIX = 'datatable.columns.'`
  - `export const MIN_COLUMN_PERCENT = 6`
  - `export function resizableKeys(columns: Array<{key: string, width: number, resizable?: boolean}>): string[]`
  - `export function defaultWidths(columns): { [key: string]: number }`
  - `export function normalizeStoredWidths(stored: unknown, columns): { [key: string]: number } | null`
  - `export function applyResize(current: { [key: string]: number }, keys: string[], key: string, deltaPercent: number, fixedTotal?: number): { [key: string]: number }`
  - `export function readStoredWidths(tableId: string): unknown`
  - `export function writeStoredWidths(tableId: string, widths: { [key: string]: number }): void`
  - `export default function useColumnWidths({ tableId: string, columns: Array, tableRef: { current: HTMLElement | null } }): { widths: { [key: string]: number }, resizingKey: string | null, startResize: (key: string, event: MouseEvent) => void }`

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/use-column-widths.test.js`：

```javascript
/**
 * @jest-environment jsdom
 *
 * 列宽拖拽与持久化 —— useColumnWidths
 *
 * 覆盖：
 *   1. 只有可拖拽列参与列宽计算（复选框列 / 操作列固定）；
 *   2. 存储快照非法（缺列 / 多列 / 值非法 / 合计超 100）→ 回落默认；
 *   3. localStorage key 形如 datatable.columns.<tableId>；
 *   4. 拖宽一列 → 相邻可拖拽列等量变窄，总宽守恒；最小 6%。
 */
import {
  COLUMN_WIDTHS_STORAGE_PREFIX,
  MIN_COLUMN_PERCENT,
  applyResize,
  defaultWidths,
  normalizeStoredWidths,
  readStoredWidths,
  resizableKeys,
  writeStoredWidths,
} from '../../renderer/hooks/useColumnWidths';

const COLUMNS = [
  { key: '__select', title: '', width: 4, resizable: false },
  { key: 'date', title: '日期', width: 20 },
  { key: 'remark', title: '备注', width: 40 },
  { key: 'ops', title: '操作', width: 20, resizable: false },
];

beforeEach(() => {
  window.localStorage.clear();
});

test('只把可拖拽列算进列宽集合', () => {
  expect(resizableKeys(COLUMNS)).toEqual(['date', 'remark']);
  expect(defaultWidths(COLUMNS)).toEqual({ date: 20, remark: 40 });
});

test('存储快照缺列 / 多列 / 值非法 / 合计超 100 一律判为非法', () => {
  expect(normalizeStoredWidths({ date: 30 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 20, remark: 40, ops: 20 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 0, remark: 40 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: -5, remark: 40 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 60, remark: 60 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths(null, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths('nope', COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 30, remark: 40 }, COLUMNS)).toEqual({ date: 30, remark: 40 });
});

test('localStorage 存取：key 形如 datatable.columns.<tableId>', () => {
  writeStoredWidths('shipments', { date: 30, remark: 40 });
  expect(window.localStorage.getItem(COLUMN_WIDTHS_STORAGE_PREFIX + 'shipments')).toBe('{"date":30,"remark":40}');
  expect(readStoredWidths('shipments')).toEqual({ date: 30, remark: 40 });
});

test('拖宽一列时相邻可拖拽列等量变窄，总宽守恒', () => {
  const widths = { date: 20, remark: 40 };
  const next = applyResize(widths, ['date', 'remark'], 'date', 10);
  expect(next.date).toBe(30);
  expect(next.remark).toBe(30);
  expect(next.date + next.remark).toBeCloseTo(widths.date + widths.remark, 5);
});

test('列宽最小 6%，拖过头就停在 6%', () => {
  const next = applyResize({ date: 20, remark: 40 }, ['date', 'remark'], 'date', -100);
  expect(next.date).toBe(MIN_COLUMN_PERCENT);
  expect(next.remark).toBeCloseTo(54, 5);
});

test('最后一个可拖拽列不能顶破总宽', () => {
  // 固定列合计 24（复选框 4 + 操作 20）→ remark 上限 = 100 - 24 - 20 = 56
  const next = applyResize({ date: 20, remark: 40 }, ['date', 'remark'], 'remark', 100, 24);
  expect(next.remark).toBe(56);
  expect(next.date).toBe(20);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/use-column-widths.test.js --runInBand`
Expected: FAIL —— 报 "Cannot find module '../../renderer/hooks/useColumnWidths'"（模块还不存在）。

---

- [ ] **Step 3: 写最小实现**

创建 `renderer/hooks/useColumnWidths.js`：

```javascript
/**
 * useColumnWidths —— 列宽拖拽 + localStorage 持久化
 *
 * 规则（与设计稿 §4.2 一一对应）：
 *   · 只存百分比不存像素，窗口尺寸变化仍然自适应；
 *   · 固定列（复选框列 / 操作列）不参与拖拽，也不进存储；
 *   · 拖拽时「本列变宽 = 右侧相邻可拖拽列等量变窄」，总宽恒为 100%；
 *   · 存储快照非法（缺列 / 多列 / 值 ≤0 或 >100 / 合计 >100）→ 回落默认，不报错；
 *   · 不做双击分隔线恢复默认（设计稿明确不做）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export const COLUMN_WIDTHS_STORAGE_PREFIX = 'datatable.columns.';
export const MIN_COLUMN_PERCENT = 6;

/** 可拖拽列的 key 顺序（列定义里的先后顺序）。 */
export function resizableKeys(columns) {
  return (columns || []).filter((c) => c.resizable !== false).map((c) => c.key);
}

/** 默认列宽（只含可拖拽列）。 */
export function defaultWidths(columns) {
  const out = {};
  for (const col of columns || []) {
    if (col.resizable === false) continue;
    out[col.key] = Number(col.width);
  }
  return out;
}

/** 固定列占掉的百分比合计。 */
function fixedWidthTotal(columns) {
  let sum = 0;
  for (const col of columns || []) {
    if (col.resizable === false) sum += Number(col.width) || 0;
  }
  return sum;
}

/**
 * 校验 localStorage 里的快照。任一条不满足 → 返回 null（调用方回落默认列宽）。
 */
export function normalizeStoredWidths(stored, columns) {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null;
  const keys = resizableKeys(columns);
  const storedKeys = Object.keys(stored);
  if (storedKeys.length !== keys.length) return null;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(stored, key)) return null;
    const value = stored[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 100) return null;
  }
  const total = keys.reduce((sum, key) => sum + stored[key], 0);
  if (total > 100.001) return null;
  const out = {};
  for (const key of keys) out[key] = stored[key];
  return out;
}

export function readStoredWidths(tableId) {
  if (!tableId) return null;
  try {
    const raw = window.localStorage.getItem(COLUMN_WIDTHS_STORAGE_PREFIX + tableId);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeStoredWidths(tableId, widths) {
  if (!tableId) return;
  try {
    window.localStorage.setItem(COLUMN_WIDTHS_STORAGE_PREFIX + tableId, JSON.stringify(widths));
  } catch {
    /* 隐私模式 / 配额满：忽略，拖拽本身不受影响 */
  }
}

/**
 * 拖拽计算：本列 +delta，右侧相邻可拖拽列 −delta，总宽守恒。
 * 最后一个可拖拽列没有右侧伙伴，只能自己长，且不许顶破总宽。
 */
export function applyResize(current, keys, key, deltaPercent, fixedTotal = 0) {
  const index = keys.indexOf(key);
  if (index < 0) return current;
  const next = { ...current };
  const partnerKey = index + 1 < keys.length ? keys[index + 1] : null;

  if (partnerKey) {
    const total = current[key] + current[partnerKey];
    let a = current[key] + deltaPercent;
    if (a < MIN_COLUMN_PERCENT) a = MIN_COLUMN_PERCENT;
    let b = total - a;
    if (b < MIN_COLUMN_PERCENT) {
      b = MIN_COLUMN_PERCENT;
      a = total - MIN_COLUMN_PERCENT;
    }
    if (a < MIN_COLUMN_PERCENT) a = MIN_COLUMN_PERCENT;
    next[key] = Math.round(a * 100) / 100;
    // 伙伴列不取整，保证两列之和严格等于 total（否则存储快照会因合计 >100 被判非法）
    next[partnerKey] = total - next[key];
    return next;
  }

  const others = keys.filter((k) => k !== key).reduce((sum, k) => sum + current[k], 0);
  const max = 100 - fixedTotal - others;
  let a = current[key] + deltaPercent;
  if (a < MIN_COLUMN_PERCENT) a = MIN_COLUMN_PERCENT;
  if (a > max) a = max;
  next[key] = Math.round(a * 100) / 100;
  return next;
}

export default function useColumnWidths({ tableId, columns, tableRef }) {
  const [widths, setWidths] = useState(() => defaultWidths(columns));
  const [resizingKey, setResizingKey] = useState(null);
  const widthsRef = useRef(widths);
  const dragRef = useRef(null);

  const signature = JSON.stringify(
    (columns || []).map((c) => [c.key, c.width, c.resizable !== false])
  );

  // 表格或列定义变化时重新读一次存储（首次挂载也走这里）
  useEffect(() => {
    const stored = normalizeStoredWidths(readStoredWidths(tableId), columns);
    const next = stored || defaultWidths(columns);
    widthsRef.current = next;
    setWidths(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableId, signature]);

  const startResize = useCallback((key, event) => {
    if (!event || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const table = tableRef && tableRef.current;
    const tableWidth = table ? table.getBoundingClientRect().width : 0;
    if (!tableWidth) return;
    dragRef.current = {
      key,
      startX: event.clientX,
      tableWidth,
      keys: resizableKeys(columns),
      fixed: fixedWidthTotal(columns),
      base: widthsRef.current,
    };
    setResizingKey(key);
  }, [columns, tableRef]);

  useEffect(() => {
    if (!resizingKey) return undefined;
    const handleMove = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      const deltaPercent = ((event.clientX - drag.startX) / drag.tableWidth) * 100;
      // 每次都从拖拽起点的基准重算，避免增量叠加导致越拖越偏
      const next = applyResize(drag.base, drag.keys, drag.key, deltaPercent, drag.fixed);
      widthsRef.current = next;
      setWidths(next);
    };
    const handleUp = () => {
      writeStoredWidths(tableId, widthsRef.current);
      dragRef.current = null;
      setResizingKey(null);
    };
    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', handleUp);
    return () => {
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', handleUp);
    };
  }, [resizingKey, tableId]);

  return { widths, resizingKey, startResize };
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/use-column-widths.test.js --runInBand`
Expected: PASS，7 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add renderer/hooks/useColumnWidths.js src/__tests__/use-column-widths.test.js
git commit -m "feat(ui): 新增列宽拖拽 hook（百分比 + localStorage 持久化 + 非法值回落）"
```

---

## Task 2: 通用表格（DataTable）

**Phase A** · 前置条件：Task 1 已合入本分支（依赖 `useColumnWidths` 的导出）。

**Files:**
- Create: `renderer/components/DataTable.jsx`
- Test: `src/__tests__/datatable.test.jsx`

**Interfaces:**
- Consumes: Task 1 的 `useColumnWidths({ tableId, columns, tableRef }) → { widths, resizingKey, startResize }`；既有 `renderer/components/ui/Checkbox.jsx` 的 `Checkbox({ checked, indeterminate, onChange, disabled, label })`（`onChange` 收到原生事件，读 `e.target.checked`）。
- Produces:
  - `export default function DataTable({ tableId, columns, rows, rowKey, selectable, selection, onRowClick, rowClassName, emptyText, className, testId })`
    - `columns: Array<{ key: string, title: string, width: number, align?: 'left' | 'right', resizable?: boolean, render?: (row, index) => React.ReactNode }>` —— `width` 是百分比数字；`resizable === false` 的列固定不可拖（复选框列与操作列）。
    - `rows: Array<Object>`；`rowKey: string = 'id'`
    - `selectable: boolean` —— 为 true 时 DataTable 自动在最左侧插一列复选框（宽度 4%，不可拖），表头带全选。
    - `selection: { checked: Set<number | string>, toggle: (key, checked) => void, toggleAll: (keys) => void } | null`
    - `onRowClick: (row) => void` —— 点行触发；`rowClassName: (row) => string | undefined`
  - `export function TruncatedText({ text, className, placeholder })` —— 从旧 RecordTable.jsx 原样迁入，行为不变。

---

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/datatable.test.jsx`：

```javascript
/**
 * @jest-environment jsdom
 *
 * 通用表格 DataTable：表头结构 / 列宽百分比 / 复选框 / 行点击
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import DataTable, { TruncatedText } from '../../renderer/components/DataTable';

const COLUMNS = [
  { key: 'date', title: '日期', width: 20 },
  { key: 'remark', title: '备注', width: 40 },
  { key: 'ops', title: '操作', width: 20, resizable: false },
];

const ROWS = [
  { id: 1, date: '2026-01-15', remark: '首批到货' },
  { id: 2, date: '2026-02-20', remark: '' },
];

function renderTable(props = {}) {
  const selection = {
    checked: new Set(),
    toggle: jest.fn(),
    toggleAll: jest.fn(),
  };
  const utils = render(
    <DataTable
      tableId="test-table"
      columns={COLUMNS}
      rows={ROWS}
      selectable
      selection={selection}
      {...props}
    />
  );
  return { ...utils, selection };
}

test('表头按列定义渲染，复选框列在最左', () => {
  renderTable();
  const headers = Array.from(
    screen.getByTestId('test-table').querySelectorAll('thead th')
  ).map((th) => th.textContent);
  expect(
    screen.getByTestId('test-table').querySelectorAll('thead th')[0]
      .querySelector('input[type="checkbox"]')
  ).toBeTruthy();
  expect(headers).toEqual(expect.arrayContaining(['日期', '备注', '操作']));
});

test('colgroup 百分比合计 100%，操作列不可拖、其余列有拖拽手柄', () => {
  renderTable();
  const cols = Array.from(screen.getByTestId('test-table').querySelectorAll('colgroup col'));
  const widths = cols.map((c) => parseFloat(c.style.width));
  expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
  expect(screen.queryByTestId('resize-ops')).toBeNull();
  expect(screen.getByTestId('resize-date')).toBeTruthy();
  expect(screen.getByTestId('resize-remark')).toBeTruthy();
});

test('点行触发 onRowClick', () => {
  const onRowClick = jest.fn();
  renderTable({ onRowClick });
  fireEvent.click(screen.getByTestId('test-table').querySelectorAll('tbody tr')[0]);
  expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
});

test('勾选复选框不触发行点击', () => {
  const onRowClick = jest.fn();
  const { selection } = renderTable({ onRowClick });
  const box = screen.getByTestId('test-table').querySelector('tbody input[type="checkbox"]');
  fireEvent.click(box);
  expect(onRowClick).not.toHaveBeenCalled();
  expect(selection.toggle).toHaveBeenCalledWith(1, true);
});

test('表头复选框触发全选', () => {
  const { selection } = renderTable();
  const head = screen.getByTestId('test-table').querySelector('thead input[type="checkbox"]');
  fireEvent.click(head);
  expect(selection.toggleAll).toHaveBeenCalledWith([1, 2]);
});

test('TruncatedText 空值显示占位符', () => {
  render(<TruncatedText text="" />);
  expect(screen.getByText('—')).toBeInTheDocument();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/datatable.test.jsx --runInBand`
Expected: FAIL —— "Cannot find module '../../renderer/components/DataTable'"。

- [ ] **Step 3: 写最小实现**

创建 `renderer/components/DataTable.jsx`（`TruncatedText` 从旧 `RecordTable.jsx` **原样**迁入，逻辑与类名一字不改）：

```javascript
/**
 * DataTable —— 通用表格（所有列表页共用一套表头与交互）
 *
 * 职责边界（设计稿 §4.1）：
 *   · DataTable 只管表格：表头、列宽拖拽、复选框、省略号浮层、行点击；
 *   · 操作列的内容由各页面自己渲染，通过列定义的 render 插槽传入；
 *   · 抽屉是独立组件 RecordDrawer.jsx，不塞进 DataTable。
 *
 * 列宽规则：
 *   · colgroup 用百分比 + table-layout: fixed，容器伸缩按比例走；
 *   · resizable === false 的列（复选框列、操作列）固定，不参与拖拽；
 *   · 其余列可拖，拖拽计算与持久化在 hooks/useColumnWidths.js。
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Checkbox from './ui/Checkbox';
import useColumnWidths from '../hooks/useColumnWidths';

/** 超过这个字数就认为「可能有全文要看」，悬停时给浮层（不依赖布局测量）。 */
const TOOLTIP_MIN_LENGTH = 12;

/** 复选框列：固定宽度、不可拖拽。 */
const CHECKBOX_COLUMN = { key: '__select', title: '', width: 4, resizable: false };

export function DataTable({
  tableId,
  columns = [],
  rows = [],
  rowKey = 'id',
  selectable = false,
  selection = null,
  onRowClick,
  rowClassName,
  emptyText = '暂无数据',
  className = '',
  testId,
}) {
  const tableRef = useRef(null);

  const allColumns = useMemo(
    () => (selectable ? [CHECKBOX_COLUMN, ...columns] : columns),
    [selectable, columns]
  );

  const { widths, resizingKey, startResize } = useColumnWidths({
    tableId,
    columns: allColumns,
    tableRef,
  });

  const checked = selection && selection.checked instanceof Set ? selection.checked : new Set();
  const keys = rows.map((row) => row[rowKey]);
  const allChecked = keys.length > 0 && keys.every((key) => checked.has(key));
  const someChecked = keys.some((key) => checked.has(key));

  const widthOf = (col) => {
    if (col.resizable === false) return col.width + '%';
    const value = widths[col.key];
    return (typeof value === 'number' ? value : col.width) + '%';
  };

  const renderCell = (col, row, index) => {
    if (typeof col.render === 'function') return col.render(row, index);
    const value = row[col.key];
    return value === null || value === undefined || value === '' ? '—' : String(value);
  };

  return (
    <div className={'datatable-wrap ' + className}>
      <table className="datatable" data-testid={testId} ref={tableRef}>
        <colgroup>
          {allColumns.map((col) => (
            <col key={col.key} style={{ width: widthOf(col) }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {allColumns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={[
                  col.key === '__select' ? 'col-check' : '',
                  col.align === 'right' ? 'col-right' : '',
                ].filter(Boolean).join(' ')}
              >
                {col.key === '__select' ? (
                  <Checkbox
                    checked={allChecked}
                    indeterminate={someChecked && !allChecked}
                    onChange={() => selection && selection.toggleAll && selection.toggleAll(keys)}
                    label="全选该表记录"
                  />
                ) : (
                  <span className="datatable-th-text">{col.title}</span>
                )}
                {col.resizable === false ? null : (
                  <span
                    className={'datatable-resize-handle' + (resizingKey === col.key ? ' is-resizing' : '')}
                    data-testid={'resize-' + col.key}
                    role="separator"
                    aria-label={'调整 ' + col.title + ' 列宽'}
                    onMouseDown={(event) => startResize(col.key, event)}
                  />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="datatable-empty-row">
              <td colSpan={allColumns.length} className="cell-muted">{emptyText}</td>
            </tr>
          ) : (
            rows.map((row, index) => {
              const key = row[rowKey];
              const isChecked = checked.has(key);
              return (
                <tr
                  key={key}
                  data-record-id={key}
                  className={rowClassName ? rowClassName(row) : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                >
                  {allColumns.map((col) => (
                    <td
                      key={col.key}
                      className={
                        col.key === '__select'
                          ? 'col-check'
                          : col.align === 'right'
                            ? 'col-right num'
                            : undefined
                      }
                      onClick={col.key === '__select' ? (event) => event.stopPropagation() : undefined}
                    >
                      {col.key === '__select' ? (
                        <Checkbox
                          checked={isChecked}
                          onChange={(event) =>
                            selection && selection.toggle && selection.toggle(key, event.target.checked)
                          }
                          label={'选择该行 ' + key}
                        />
                      ) : (
                        renderCell(col, row, index)
                      )}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 单行截断文本 + 悬停浮层提示。
 * （从 RecordTable.jsx 原样迁入：只读页面里也给「查看完整内容」提供入口。）
 */
export function TruncatedText({ text, className = '', placeholder = '—' }) {
  const [tip, setTip] = useState(null);
  const ref = useRef(null);

  const handleEnter = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 1;
    if (!overflow && String(text).length <= TOOLTIP_MIN_LENGTH) return;
    const rect = el.getBoundingClientRect();
    const margin = 140;
    const left = Math.min(
      Math.max(rect.left + rect.width / 2, margin),
      Math.max(margin, window.innerWidth - margin)
    );
    const flip = rect.bottom + 96 > window.innerHeight && rect.top > 96;
    setTip({
      text: String(text),
      top: flip ? rect.top - 8 : rect.bottom + 8,
      left,
    });
  }, [text]);

  const handleLeave = useCallback(() => setTip(null), []);

  const isEmpty = text === null || text === undefined || text === '';
  const content = isEmpty ? placeholder : String(text);

  return (
    <>
      <span
        ref={ref}
        className={('cell-text ' + className).trim()}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
      >
        {content}
      </span>
      {tip && createPortal(
        <div
          className="cell-tooltip"
          role="tooltip"
          style={{ top: tip.top + 'px', left: tip.left + 'px' }}
        >
          {tip.text}
        </div>,
        document.body
      )}
    </>
  );
}

export default DataTable;
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/datatable.test.jsx --runInBand`
Expected: PASS，6 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add renderer/components/DataTable.jsx src/__tests__/datatable.test.jsx
git commit -m "feat(ui): 新增通用表格 DataTable（列宽拖拽 / 复选框 / 行点击）"
```

---

## Task 3: 共用搜索框（SearchInput）

**Phase A** · 前置条件：无（纯新增文件 + 样式在 Task 5）。

**Files:**
- Create: `renderer/components/SearchInput.jsx`
- Test: `src/__tests__/search-input.test.jsx`

**Interfaces:**
- Consumes: 既有 `renderer/components/Icons.jsx` 的 `IconSearch({ size })`。
- Produces:
  - `export default function SearchInput({ value: string, onChange: (next: string) => void, placeholder?: string, label?: string, className?: string })`
    - 框内左侧放大镜；有内容时显示「✕」清空按钮；宽度固定 300px（由 CSS 决定）。

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/search-input.test.jsx`：

```javascript
/**
 * @jest-environment jsdom
 *
 * 共用搜索框：放大镜 + 清空按钮
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import SearchInput from '../../renderer/components/SearchInput';

test('框内有放大镜图标与输入框', () => {
  render(<SearchInput value="" onChange={() => {}} placeholder="按设备名称筛选" />);
  const input = screen.getByPlaceholderText('按设备名称筛选');
  expect(input).toBeInTheDocument();
  expect(input.getAttribute('aria-label')).toBe('按设备名称筛选');
  expect(document.querySelector('.search-input-icon')).toBeTruthy();
});

test('没有内容时不显示清空按钮', () => {
  render(<SearchInput value="" onChange={() => {}} />);
  expect(screen.queryByLabelText('清空搜索')).toBeNull();
});

test('有内容时显示清空按钮，点它回调空串', () => {
  const onChange = jest.fn();
  render(<SearchInput value="枪机" onChange={onChange} />);
  fireEvent.click(screen.getByLabelText('清空搜索'));
  expect(onChange).toHaveBeenCalledWith('');
});

test('输入时回调新值', () => {
  const onChange = jest.fn();
  render(<SearchInput value="" onChange={onChange} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '支架' } });
  expect(onChange).toHaveBeenCalledWith('支架');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/search-input.test.jsx --runInBand`
Expected: FAIL —— "Cannot find module '../../renderer/components/SearchInput'"。

- [ ] **Step 3: 写最小实现**

创建 `renderer/components/SearchInput.jsx`：

```javascript
/**
 * SearchInput —— 共用搜索框
 *
 * 三处复用（账号管理 / 发货报表 / 安装报表）：框内左侧放大镜图标 +
 * 有内容时出现的清空按钮。宽度固定 300px（样式在 global.css）。
 */

import React from 'react';
import { IconSearch } from './Icons';

export default function SearchInput({
  value = '',
  onChange,
  placeholder = '搜索...',
  label,
  className = '',
}) {
  return (
    <div className={('search-input-wrap ' + className).trim()}>
      <span className="search-input-icon">
        <IconSearch size={16} />
      </span>
      <input
        className="search-input"
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={label || placeholder}
        onChange={(event) => onChange && onChange(event.target.value)}
      />
      {value ? (
        <button
          type="button"
          className="search-input-clear"
          aria-label="清空搜索"
          onClick={() => onChange && onChange('')}
        >
          ✕
        </button>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/search-input.test.jsx --runInBand`
Expected: PASS，4 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add renderer/components/SearchInput.jsx src/__tests__/search-input.test.jsx
git commit -m "feat(ui): 新增共用搜索框 SearchInput（放大镜 + 清空）"
```

---

## Task 4: 右侧只读抽屉（RecordDrawer）

**Phase A** · 前置条件：无（纯新增文件）。

**Files:**
- Create: `renderer/components/RecordDrawer.jsx`
- Test: `src/__tests__/record-drawer.test.jsx`

**Interfaces:**
- Consumes: 既有 `renderer/components/ui/Button.jsx` 的 `Button({ variant, size, onClick, children })`；既有 `renderer/components/ImageViewer.jsx`（大图预览，抽屉里由各页面调用，本组件不直接依赖）。
- Produces:
  - `export default function RecordDrawer({ open: boolean, title?: string, onClose: () => void, children?: React.ReactNode, footer?: React.ReactNode })`
    - 面板宽 560px、右侧对齐、内容单栏纵向滚动；
    - Esc 关闭、点蒙版关闭、底部默认一个「关闭」按钮；
    - 抽屉本体**不提供**任何编辑 / 删除入口（只读由调用方保证）。

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/record-drawer.test.jsx`：

```javascript
/**
 * @jest-environment jsdom
 *
 * 右侧只读抽屉：打开 / 关闭 / 只读
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import RecordDrawer from '../../renderer/components/RecordDrawer';

test('open 为 true 时渲染抽屉与底部关闭按钮', () => {
  render(
    <RecordDrawer open title="发货详情 · 2026-01-15" onClose={() => {}}>
      <p>抽屉内容</p>
    </RecordDrawer>
  );
  expect(screen.getByText('发货详情 · 2026-01-15')).toBeInTheDocument();
  expect(screen.getByText('抽屉内容')).toBeInTheDocument();
  expect(screen.getByText('关闭')).toBeInTheDocument();
});

test('点底部关闭按钮触发 onClose', () => {
  const onClose = jest.fn();
  render(<RecordDrawer open onClose={onClose}>内容</RecordDrawer>);
  fireEvent.click(screen.getByText('关闭'));
  expect(onClose).toHaveBeenCalled();
});

test('点蒙版（dialog 自身）关闭，点面板内容不关闭', () => {
  const onClose = jest.fn();
  render(
    <RecordDrawer open onClose={onClose}>
      <span>面板里的内容</span>
    </RecordDrawer>
  );
  const overlay = document.querySelector('.record-drawer-overlay');
  fireEvent.click(overlay);
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('面板里的内容'));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('Esc 关闭', () => {
  const onClose = jest.fn();
  render(<RecordDrawer open onClose={onClose}>内容</RecordDrawer>);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});

test('open 为 false 时不渲染', () => {
  render(<RecordDrawer open={false} onClose={() => {}}>内容</RecordDrawer>);
  expect(document.querySelector('.record-drawer-overlay')).toBeNull();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/record-drawer.test.jsx --runInBand`
Expected: FAIL —— "Cannot find module '../../renderer/components/RecordDrawer'"。

- [ ] **Step 3: 写最小实现**

创建 `renderer/components/RecordDrawer.jsx`：

```javascript
/**
 * RecordDrawer —— 右侧只读抽屉
 *
 * 为什么用原生 <dialog>：astryx 的弹窗渲染成原生 dialog 走 top layer，
 * 普通文档流里的 fixed 浮层会被它盖住。抽屉里要开大图预览（ImageViewer
 * 也是原生 dialog），用原生 dialog 承载可以保证层级永远正确。
 *
 * 交互（设计稿 §3「详情载体」）：
 *   · 宽 560px、右侧滑出、半透明蒙版覆盖列表；
 *   · Esc 关闭、点蒙版关闭、底部一个「关闭」按钮；
 *   · 内容单栏纵向滚动；抽屉内不放编辑 / 删除。
 */

import React, { useEffect, useRef } from 'react';
import Button from './ui/Button';

export default function RecordDrawer({ open = false, title = '', onClose, children, footer }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (!el.open && typeof el.showModal === 'function') el.showModal();
    } else if (el.open && typeof el.close === 'function') {
      el.close();
    }
  }, [open]);

  // Esc：原生 dialog 会自己处理，这里再兜一层，保证 jsdom 与真机行为一致
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape') onClose && onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="record-drawer-overlay"
      aria-label={title || '详情'}
      onClick={(event) => {
        // 点到 dialog 自身 = 点在蒙版上；点面板内部由面板 stopPropagation 拦掉
        if (event.target === event.currentTarget) onClose && onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose && onClose();
      }}
    >
      <aside className="record-drawer-panel" onClick={(event) => event.stopPropagation()}>
        <header className="record-drawer-header">
          <h3 className="record-drawer-title">{title}</h3>
        </header>
        <div className="record-drawer-body">{children}</div>
        <footer className="record-drawer-footer">
          {footer === undefined ? <Button onClick={() => onClose && onClose()}>关闭</Button> : footer}
        </footer>
      </aside>
    </dialog>
  );
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/record-drawer.test.jsx --runInBand`
Expected: PASS，5 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add renderer/components/RecordDrawer.jsx src/__tests__/record-drawer.test.jsx
git commit -m "feat(ui): 新增右侧只读抽屉 RecordDrawer（560px / 蒙版与 Esc 关闭）"
```

---

## Task 5: 新组件样式（global.css 追加段）

**Phase A** · 前置条件：Task 2 / 3 / 4 已完成（本任务给它们补样式）。

**Files:**
- Modify: `renderer/styles/global.css`（**只在文件末尾追加**一段，不修改任何既有规则 —— 这样 Phase A 对 global.css 是纯新增，与拖拽修复分支零冲突；表头统一属于 Phase B 的 Task 11）
- Test: `src/__tests__/datatable-styles.test.jsx`

**Interfaces:**
- Consumes: Task 2 的类名 `.datatable-wrap` / `.datatable` / `.datatable-th-text` / `.datatable-resize-handle` / `.datatable-empty-row`；Task 3 的 `.search-input-wrap` / `.search-input-icon` / `.search-input` / `.search-input-clear`；Task 4 的 `.record-drawer-overlay` / `.record-drawer-panel` / `.record-drawer-header` / `.record-drawer-title` / `.record-drawer-body` / `.record-drawer-footer`。
- Produces: CSS 令牌 `--color-backdrop`（蒙版底色，新加入 :root）与上述类名的样式规则。

- [ ] **Step 1: 写失败测试**

创建 `src/__tests__/datatable-styles.test.jsx`：

```javascript
/**
 * @jest-environment jsdom
 *
 * global.css 契约 —— 通用表格 / 抽屉 / 搜索框 的样式
 * （解析方式照抄 record-list-view.test.jsx 的 parseRules + rule）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

function parseRules(css) {
  const clean = css.replace(//*[sS]*?*//g, '');
  const rules = [];
  clean.split('}').forEach((chunk) => {
    const i = chunk.indexOf('{');
    if (i < 0) return;
    const selector = chunk.slice(0, i).trim();
    if (!selector) return;
    const decls = {};
    chunk.slice(i + 1).split(';').forEach((d) => {
      const j = d.indexOf(':');
      if (j < 0) return;
      decls[d.slice(0, j).trim()] = d.slice(j + 1).trim();
    });
    rules.push({ selector, decls });
  });
  return rules;
}

const RULES = parseRules(CSS);
function rule(selector) {
  const hit = RULES.find((r) => r.selector === selector);
  return hit ? hit.decls : {};
}

test('通用表格：固定布局、行高 44px、省略号截断', () => {
  expect(rule('.datatable')['table-layout']).toBe('fixed');
  expect(rule('.datatable td')['height']).toBe('44px');
  expect(rule('.datatable .cell-text')['text-overflow']).toBe('ellipsis');
  expect(rule('.datatable .cell-text')['white-space']).toBe('nowrap');
  expect(rule('.datatable .cell-text')['overflow']).toBe('hidden');
});

test('通用表格表头与合同清单同款：浅灰底 + 细边框 + 吸顶', () => {
  const th = rule('.datatable thead th');
  expect(th['position']).toBe('sticky');
  expect(th['top']).toBe('0');
  expect(th['background-color']).toBe('var(--color-surface-muted)');
  expect(th['box-shadow']).toContain('var(--color-border)');
});

test('抽屉：560px 面板、蒙版用语义令牌', () => {
  expect(rule('.record-drawer-panel')['width']).toBe('560px');
  expect(rule('.record-drawer-overlay')['background']).toBe('var(--color-scrim)');
  expect(rule(':root')['--color-scrim']).toBeTruthy();
});

test('搜索框：宽 300px', () => {
  expect(rule('.search-input-wrap')['width']).toBe('300px');
});

test('新增样式段里没有裸 hex（只用语义令牌）', () => {
  const marker = CSS.indexOf('记录列表与详情抽屉改版');
  expect(marker).toBeGreaterThan(-1);
  const tail = CSS.slice(marker);
  const hexes = tail.match(/#[0-9a-fA-F]{3,8}/g) || [];
  expect(hexes).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/datatable-styles.test.jsx --runInBand`
Expected: FAIL —— 找不到 `.datatable` 等规则。

- [ ] **Step 3: 写样式**

在 `renderer/styles/global.css` **文件末尾追加**下面这段（既有规则一行不动）：

```css
/* ==========================================================================
   记录列表与详情抽屉改版（通用表格 / 抽屉 / 搜索框）
   --------------------------------------------------------------------------
   新增段落：只追加，不改既有规则。
   颜色 / 间距 / 圆角一律走 :root 语义令牌，不写裸 hex。
   ========================================================================== */

/* ---- 通用表格 ---- */
.datatable-wrap {
  overflow: auto;
  max-height: calc(100vh - var(--space-6) * 7);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}
.datatable {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: var(--text-sm);
}
.datatable th,
.datatable td {
  padding: var(--space-2) var(--space-3);
  vertical-align: middle;
  overflow: hidden;
}
.datatable td {
  height: 44px;
  color: var(--color-text);
}
/* 表头与合同清单一致：浅灰底、细边框、吸顶 */
.datatable thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  background-color: var(--color-surface-muted);
  color: var(--color-text-secondary);
  box-shadow: inset 0 -1px 0 0 var(--color-border);
}
.datatable tbody tr {
  cursor: pointer;
}
.datatable tbody tr:hover {
  background: var(--color-primary-soft);
}
.datatable tbody tr:focus-visible {
  outline: 2px solid var(--color-ring);
  outline-offset: -2px;
}
.datatable .cell-text {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.datatable .cell-muted {
  color: var(--color-text-muted);
}
.datatable .cell-strong {
  font-weight: 600;
}
.datatable th.col-check,
.datatable td.col-check {
  width: 56px;
  text-align: center;
}
.datatable th.col-right,
.datatable td.col-right {
  text-align: right;
}
.datatable-empty-row td {
  text-align: center;
  color: var(--color-text-muted);
}
/* 列宽拖拽热区：表头右侧 6px */
.datatable-resize-handle {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  user-select: none;
}
.datatable-resize-handle.is-resizing {
  background-color: var(--color-primary);
}

/* ---- 右侧只读抽屉 ---- */
.record-drawer-overlay {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: none;
  background: var(--color-scrim);
  overflow: hidden;
}
.record-drawer-overlay::backdrop {
  background: transparent;
}
.record-drawer-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 560px;
  max-width: 100%;
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  box-shadow: var(--shadow-lg);
}
.record-drawer-header {
  flex: none;
  padding: var(--space-4) var(--space-5);
  border-bottom: 1px solid var(--color-divider);
}
.record-drawer-title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text);
}
.record-drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-4) var(--space-5);
}
.record-drawer-footer {
  flex: none;
  padding: var(--space-3) var(--space-5) var(--space-4);
  border-top: 1px solid var(--color-divider);
}

/* ---- 共用搜索框 ---- */
.search-input-wrap {
  position: relative;
  width: 300px;
  max-width: 100%;
}
.search-input-icon {
  position: absolute;
  left: var(--space-2);
  top: 50%;
  transform: translateY(-50%);
  color: var(--color-text-muted);
  display: inline-flex;
  pointer-events: none;
}
.search-input {
  width: 100%;
  min-height: 32px;
  padding: 5px 28px 5px 32px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  font-size: var(--text-base);
  outline: none;
  transition: border-color var(--duration-fast) var(--ease),
    box-shadow var(--duration-fast) var(--ease);
}
.search-input:focus {
  border-color: var(--color-primary);
  box-shadow: var(--focus-ring-shadow);
}
.search-input-clear {
  position: absolute;
  right: var(--space-2);
  top: 50%;
  transform: translateY(-50%);
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}
.search-input-clear:hover {
  background: var(--color-surface-muted);
  color: var(--color-text);
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/datatable-styles.test.jsx --runInBand`
Expected: PASS，5 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add renderer/styles/global.css src/__tests__/datatable-styles.test.jsx
git commit -m "feat(ui): 新增通用表格 / 抽屉 / 搜索框样式（global.css 追加段）"
```

---

## Task 6: 发货记录页改造（ShipmentsTab）

**Phase B** · 前置条件：**拖拽修复合入 main 之后**（该分支改过 `ShipmentsTab.jsx` 的上传逻辑）。本任务之后不要再改本页的拖拽相关代码。

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx`
- Test: `src/__tests__/ShipmentsTab-export.test.jsx`（改）、`src/__tests__/ShipmentsTab.test.jsx`（改）、`src/__tests__/record-list-view.test.jsx`（改）

**Interfaces:**
- Consumes: Task 2 的 `DataTable({ tableId, columns, rows, rowKey, selectable, selection, onRowClick, rowClassName, testId })` 与 `TruncatedText({ text, className })`；Task 4 的 `RecordDrawer({ open, title, onClose, children, footer })`；拖拽修复的 `DropZone({ testId, label, accept, acceptLabel, invalidLabel, pickType, onFiles, onError })`（`onFiles` 收到 `[{ name, filePath, fileType, ext }]`）与 `{ IMAGE_EXTS, DOCUMENT_EXTS }`（从 `renderer/hooks/useDropImport.js` 导出）；既有 `RecordThumbnails({ images, onImageClick, max })`、`AttachmentCell({ attachments, sourceType, sourceId, readOnly, selection, onChanged })`、`useAttachmentSelection()`、`ImageViewer({ images, startIndex, visible, onClose })`、`ShipmentExpressModal({ express, items, usedQty, phoneTail, onClose, onSave })`、`Button({ variant, size, disabled, onClick, children })`。
- Produces（本页内部，不跨任务）: 状态 `drawerId` / `selectedIds` / `expressTargetId` / `pendingImages` / `pendingFiles`；选择器对象 `selection = { checked: Set, toggle(key, checked), toggleAll(keys) }`。

- [ ] **Step 1: 写失败测试**

改 `src/__tests__/ShipmentsTab-export.test.jsx`：删掉「选择发货记录」多选弹窗相关用例，改为下面两条（其余用例保留）：

```javascript
test('列表勾选后直接导出到货确认单，不再弹多选窗口', async () => {
  mockShipmentQueries();
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

  const table = await screen.findByTestId('shipment-table');
  // 没勾选时导出按钮禁用
  const exportBtn = screen.getByRole('button', { name: /导出到货确认单/ });
  expect(exportBtn).toBeDisabled();

  // 勾选第一行
  fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
  await waitFor(() => expect(screen.getByRole('button', { name: /导出到货确认单/ })).not.toBeDisabled());

  fireEvent.click(screen.getByRole('button', { name: /导出到货确认单/ }));
  await waitFor(() => {
    expect(window.api.word.generateConfirmation).toHaveBeenCalledWith({
      contractId: 1,
      shipmentIds: [1],
    });
  });
  // 不再出现多选弹窗
  expect(screen.queryByText(/选择发货记录/)).toBeNull();
});

test('操作列是 编辑 / 删除 / 回填快递单 / 请购单，点行打开只读抽屉', async () => {
  mockShipmentQueries();
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

  const table = await screen.findByTestId('shipment-table');
  const row = table.querySelectorAll('tbody tr')[0];
  expect(within(row).getByText('编辑')).toBeInTheDocument();
  expect(within(row).getByText('删除')).toBeInTheDocument();
  expect(within(row).getByText('回填快递单')).toBeInTheDocument();
  expect(within(row).getByText(/请购单/)).toBeInTheDocument();
  // 数量列、附件列下线
  expect(within(table).queryByText('数量')).toBeNull();
  expect(within(table).queryByText('附件')).toBeNull();

  fireEvent.click(row);
  const drawer = await screen.findByText(/发货详情/);
  const panel = drawer.closest('.record-drawer-panel');
  expect(panel).toBeTruthy();
  // 抽屉里没有删除 / 编辑
  expect(within(panel).queryByText('删除发货记录')).toBeNull();
  expect(within(panel).queryByText('编辑')).toBeNull();
});
```

⚠️ 该测试文件顶部需要补 `within`：把 import 行改成
```javascript
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/ShipmentsTab-export.test.jsx --runInBand`
Expected: FAIL —— 找不到「导出到货确认单」按钮的禁用态、找不到「回填快递单」按钮。

- [ ] **Step 3: 改 ShipmentsTab.jsx**

**3.1 换 import**（把旧的 RecordTable / ShipmentDetailModal 导入换掉）：

```javascript
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import DropZone from './DropZone';
import { IMAGE_EXTS, DOCUMENT_EXTS } from '../hooks/useDropImport';
```

并删除这两行：
```javascript
import ShipmentDetailModal from './ShipmentDetailModal';
import { RecordTable, TruncatedText } from './RecordTable';
```

**3.2 换状态**（把 `const [detailId, setDetailId] = useState(null);` 整段替换为）：

```javascript
  // 详情抽屉：点单行打开（只读）
  const [drawerId, setDrawerId] = useState(null);
  // 列表勾选：驱动批量导出
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // 回填快递单的目标发货单（操作列按钮直接用，不再依赖抽屉）
  const [expressTargetId, setExpressTargetId] = useState(null);
  // 新增/编辑弹窗里待上传的图片与附件（保存后挂到这条记录上）
  const [pendingImages, setPendingImages] = useState([]);
  const [pendingFiles, setPendingFiles] = useState([]);
```

**3.3 选���器对象**（放在 §3.2 的 state 之后）：

```javascript
  // DataTable 用的勾选状态
  const selection = {
    checked: selectedIds,
    toggle: (key, checked) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    toggleAll: (keys) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allOn = keys.length > 0 && keys.every((key) => next.has(key));
        keys.forEach((key) => {
          if (allOn) next.delete(key);
          else next.add(key);
        });
        return next;
      });
    },
  };
```

**3.4 运单目标改口径**：把 `const expressTargetShipmentId = detailId;` 改成
```javascript
  const expressTargetShipmentId = expressTargetId;
```

**3.5 列定义**：删掉模块级的 `SHIPMENT_COLUMNS`，改成组件内的常量（在组件函数体内，紧跟 §3.3 之后）：

```javascript
  /**
   * 发货记录列定义。
   * 宽度是百分比，合计 96% —— 剩下 4% 是 DataTable 自动加的复选框列（固定不可拖）。
   * 备注列固定放在操作列前一格；附件列、数量列已下线。
   */
  const shipmentColumns = [
    {
      key: 'date',
      title: '日期',
      width: 10,
      render: (s) => <TruncatedText text={s.record_date} />,
    },
    {
      key: 'items',
      title: '设备明细',
      width: 22,
      render: (s) => <TruncatedText text={formatDeviceLine(shipmentItems[s.id] || [])} />,
    },
    {
      key: 'express',
      title: '运单',
      width: 14,
      render: (s) => {
        const list = expressMap[s.id] || [];
        const text = list.length > 0
          ? list.length + ' 个运单 · ' + list.map((e) => e.express_no).join(' / ')
          : '未回填快递单号';
        return <TruncatedText text={text} className={list.length ? '' : 'cell-muted'} />;
      },
    },
    {
      key: 'images',
      title: '图片',
      width: 8,
      render: (s) => (
        <RecordThumbnails
          images={(attachmentsMap[s.id] || []).filter((a) => a.file_type === 'image')}
          onImageClick={handleImageClick}
        />
      ),
    },
    {
      key: 'status',
      title: '状态',
      width: 7,
      render: (s) => (s.customer_confirmed
        ? <span className="tag tag-green">已确认</span>
        : <span className="tag tag-yellow">待确认</span>),
    },
    {
      key: 'remark',
      title: '备注',
      width: 20,
      render: (s) => <TruncatedText text={s.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 15,
      resizable: false,
      render: (s) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => handleEdit(s.id)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => handleDelete(s.id)}>删除</Button>}
          {!readOnly && (
            <Button size="sm" onClick={() => { setExpressTargetId(s.id); setExpressModal({ express: null }); }}>
              回填快递单
            </Button>
          )}
          <button className="btn btn-sm" onClick={() => handleExportRequisition(s.id)}>📋 请购单</button>
        </div>
      ),
    },
  ];
```

**3.6 表格渲染**：把原来的 `<RecordTable columns={SHIPMENT_COLUMNS} testId="shipment-table"> ... </RecordTable>` 整块换成：

```jsx
      {/* 记录列表：通用表格（可拖拽列宽 / 复选框勾选）· 每行一条记录 */}
      <DataTable
        tableId="shipments"
        columns={shipmentColumns}
        rows={shipments}
        rowKey="id"
        selectable
        selection={selection}
        onRowClick={(s) => setDrawerId(s.id)}
        rowClassName={(s) => (s.id === flashShipmentId ? 'row-flash' : undefined)}
        testId="shipment-table"
      />
```

**3.7 抽屉**：把原来渲染 `ShipmentDetailModal` 的那段（`{detailId !== null && (() => { ... })()}`）整块换成：

```jsx
      {drawerShipment && (
        <RecordDrawer
          open
          title={
            '发货详情 · ' + drawerShipment.record_date +
            (drawerShipment.remark ? ' · ' + drawerShipment.remark : '')
          }
          onClose={() => setDrawerId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>发货日期</td><td>{drawerShipment.record_date}</td></tr>
                <tr><td>到货日期</td><td>{drawerShipment.delivery_date || '-'}</td></tr>
                <tr><td>进场日期</td><td>{drawerShipment.service_entry_date || '-'}</td></tr>
                <tr><td>备注</td><td>{drawerShipment.remark || '-'}</td></tr>
                <tr>
                  <td>确认状态</td>
                  <td>{drawerShipment.customer_confirmed ? '已确认' : '待确认'}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">设备明细 ({drawerItems.length} 项)</h4>
            <table className="detail-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>设备</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>合同量</th>
                  <th style={{ textAlign: 'right' }}>累计已发</th>
                  <th style={{ textAlign: 'right' }}>本次</th>
                </tr>
              </thead>
              <tbody>
                {drawerItems.map((it) => (
                  <tr key={it.id}>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec || ''}</td>
                    <td className="col-right num">{it.contract_qty ?? '-'}</td>
                    <td className="col-right num">{it.cumulative ?? '-'}</td>
                    <td className="col-right num cell-strong">{it.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">快递与物流 ({drawerExpresses.length} 个运单)</h4>
            {drawerExpresses.length > 0 ? (
              <div className="express-row-list">
                {drawerExpresses.map((ex) => (
                  <div className="express-row" key={ex.id}>
                    <span className="express-no">{ex.express_no}</span>
                    {ex.carrier
                      ? <span className="tag tag-blue">{ex.carrier}</span>
                      : <span className="tag tag-gray">自动识别</span>}
                    <span className="express-goods" title={ex.goodsSummary}>
                      {ex.goodsSummary || '未关联货物'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="cell-muted">未回填快递单号</div>
            )}
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">图片 ({drawerImages.length})</h4>
            <RecordThumbnails images={drawerImages} onImageClick={handleImageClick} max={6} />
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">附件 ({drawerAttachments.length})</h4>
            <AttachmentCell
              attachments={drawerAttachments}
              sourceType="shipment"
              sourceId={drawerShipment.id}
              readOnly
              selection={attachmentSelection}
              onChanged={handleAttachmentChanged}
            />
            <Button
              size="sm"
              disabled={attachmentSelection.count === 0}
              onClick={handleDownloadZip}
            >
              打包下载 ({attachmentSelection.count})
            </Button>
          </section>
        </RecordDrawer>
      )}
```

**3.8 抽屉取数**：在 §3.2 的 state 之后加：

```javascript
  const drawerShipment = shipments.find((s) => s.id === drawerId) || null;
  const drawerItems = drawerShipment ? (shipmentItems[drawerShipment.id] || []) : [];
  const drawerAttachments = drawerShipment ? (attachmentsMap[drawerShipment.id] || []) : [];
  const drawerImages = drawerAttachments.filter((a) => a.file_type === 'image');
  const drawerExpresses = drawerShipment ? (expressMap[drawerShipment.id] || []) : [];
```

**3.9 导出改勾选**：把 `handleExportConfirmation` 改成：

```javascript
  const handleExportConfirmation = async () => {
    const shipmentIds = Array.from(selectedIds);
    if (shipmentIds.length === 0) return;
    try {
      await window.api.word.generateConfirmation({ contractId, shipmentIds });
    } catch (e) {
      alert('导出到货确认单失败: ' + (e.message || e));
    }
  };
```

并删除：`const [showConfirmModal, setShowConfirmModal] = useState(false);`、`const [confirmSelected, setConfirmSelected] = useState({});`、`const openConfirmExport = () => { ... };`、整个 `renderConfirmModal()` 函数，以及 JSX 里的 `{showConfirmModal && renderConfirmModal()}`；空态守卫改成
```javascript
  if (shipments.length === 0 && !showModal && !showImportPreview) {
```

**3.10 工具栏**：把工具栏右侧改成（去掉「打包下载」，导出按钮按勾选禁用）：

```jsx
        <div className="toolbar-right">
          <Button onClick={handleDownloadTemplate}>📥 下载模板</Button>
          {!readOnly && <Button onClick={handleImportExcel}>📤 从Excel导入</Button>}
          <Button onClick={handleExportConfirmation} disabled={selectedIds.size === 0}>
            📋 导出到货确认单
          </Button>
        </div>
```

**3.11 上传入口搬家（硬约束）**：在 `renderModal()` 的明细表之后、`</Modal>` 之前插入：

```jsx
          {/* 上传入口：新增/编辑弹窗是唯一的图片与附件上传入口（抽屉只读） */}
          <div className="form-row">
            <div className="form-group">
              <label>现场图片</label>
              <DropZone
                testId="shipment-image-drop-zone"
                label="拖拽图片到此处或点击上传"
                accept={IMAGE_EXTS}
                acceptLabel="图片文件"
                invalidLabel="图片文件"
                pickType="image"
                onFiles={(files) => setPendingImages((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingImages.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingImages.map((f, i) => <li key={f.filePath + i}>{f.name}</li>)}
                </ul>
              )}
            </div>
            <div className="form-group">
              <label>附件</label>
              <DropZone
                testId="shipment-file-drop-zone"
                label="拖拽文件到此处或点击上传"
                accept={DOCUMENT_EXTS}
                acceptLabel="文档文件"
                invalidLabel="文档文件"
                pickType="document"
                onFiles={(files) => setPendingFiles((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingFiles.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingFiles.map((f, i) => <li key={f.filePath + i}>{f.name}</li>)}
                </ul>
              )}
            </div>
          </div>

          {editingId && (attachmentsMap[editingId] || []).length > 0 && (
            <div className="form-group">
              <label>已有图片与附件</label>
              <div className="pending-upload-list">
                {(attachmentsMap[editingId] || []).map((att) => (
                  <div key={att.id} className="pending-upload-item">
                    <span>{att.original_name}</span>
                    <Button size="sm" variant="danger" onClick={() => handleDeleteAttachment(att)}>
                      移除
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
```

**3.12 保存时挂附件**：在组件里加辅助函数（放在 `handleSave` 之前）：

```javascript
  /** 附件类型（与 attachments.file_type 枚举一致：image / pdf / word） */
  function guessFileType(name) {
    const ext = (name || '').split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    return 'word';
  }

  /**
   * 把弹窗里待上传的文件挂到刚保存的记录上。
   * filePath 已经是 data/files 下的相对路径（file.importFiles 复制过），不再走 file.saveFile。
   */
  const uploadPendingFiles = async (shipmentId, images, files) => {
    const pending = [
      ...images.map((f) => ({ ...f, fileType: 'image' })),
      ...files.map((f) => ({ ...f, fileType: guessFileType(f.name) })),
    ];
    for (const file of pending) {
      try {
        await window.api.attachment.create({
          sourceType: 'shipment',
          sourceId: shipmentId,
          fileType: file.fileType,
          filePath: file.filePath,
          originalName: file.name,
        });
      } catch (e) {
        alert('上传 ' + file.name + ' 失败: ' + (e.message || e));
      }
    }
  };
```

在 `handleSave` 里，把

```javascript
    // 模块级先备份一份：父组件随后刷新会把本组件卸载重挂，组件 state 会丢
    pendingFlashId = targetShipmentId;
```

改成

```javascript
    // 保存成功后，把弹窗里待上传的图片 / 附件挂到这条记录上
    if (targetShipmentId) {
      await uploadPendingFiles(targetShipmentId, pendingImages, pendingFiles);
    }

    // 模块级先备份一份：父组件随后刷新会把本组件卸载重挂，组件 state 会丢
    pendingFlashId = targetShipmentId;
```

并在 `resetForm()` 里追加两行（清空待上传队列）：

```javascript
    setPendingImages([]);
    setPendingFiles([]);
```

**3.13 详情弹窗残留清理**：把 `handleEdit` / `handleDelete` 里的 `setDetailId(null);` 全改成 `setDrawerId(null);`，并删掉所有对 `ShipmentDetailModal` 的渲染与 import。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/ShipmentsTab-export.test.jsx src/__tests__/ShipmentsTab.test.jsx src/__tests__/record-list-view.test.jsx --runInBand`
Expected: PASS。`record-list-view.test.jsx` 里断言 `.record-table` 的三条 CSS 契约要改成断言 `.datatable`：

```javascript
    expect(rule('.datatable')['table-layout']).toBe('fixed');
    expect(rule('.datatable .cell-text')['text-overflow']).toBe('ellipsis');
    expect(rule('.datatable .cell-text')['white-space']).toBe('nowrap');
    expect(rule('.datatable .cell-text')['overflow']).toBe('hidden');
    expect(rule('.datatable td')['height']).toBe('44px');
```

**3.5 提交**

```bash
git add renderer/components/ShipmentsTab.jsx src/__tests__/ShipmentsTab-export.test.jsx src/__tests__/ShipmentsTab.test.jsx src/__tests__/record-list-view.test.jsx
git commit -m "feat(ui): 发货记录改通用表格 + 只读抽屉 + 勾选导出，上传入口搬进录入弹窗"
```

---

## Task 7: 安装记录页改造（InstallationsTab）

**Phase B** · 前置条件：Task 6 已合入；**拖拽修复合入 main 之后**。

**Files:**
- Modify: `renderer/components/InstallationsTab.jsx`
- Test: `src/__tests__/InstallationsTab.test.jsx`（改）

**Interfaces:**
- Consumes: Task 2 / Task 4 的 `DataTable` / `RecordDrawer` / `TruncatedText`；拖拽修复的 `DropZone` 与 `{ IMAGE_EXTS, DOCUMENT_EXTS }`；既有 `RecordThumbnails` / `AttachmentCell` / `useAttachmentSelection` / `ImageViewer` / `Button`。
- Produces: 与 Task 6 同构的本页状态（`drawerId` / `selectedIds` / `pendingImages` / `pendingFiles`）与 `selection` 对象。

- [ ] **Step 1: 写失败测试**

在 `src/__tests__/InstallationsTab.test.jsx` 里删掉「选择安装记录」多选弹窗相关用例，新增：

```javascript
test('安装记录：勾选后直接导出项目验收单，操作列是 编辑 / 删除', async () => {
  mockInstallationQueries();
  render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

  const table = await screen.findByTestId('installation-table');
  const exportBtn = screen.getByRole('button', { name: /导出项目验收单/ });
  expect(exportBtn).toBeDisabled();

  fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
  await waitFor(() => expect(screen.getByRole('button', { name: /导出项目验收单/ })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: /导出项目验收单/ }));

  await waitFor(() => {
    expect(window.api.word.generateAcceptance).toHaveBeenCalledWith({
      contractId: 1,
      installationIds: [1],
    });
  });
  expect(screen.queryByText(/选择安装记录/)).toBeNull();
});

test('安装记录：点行打开只读抽屉，数量列保留、附件列下线', async () => {
  mockInstallationQueries();
  render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

  const table = await screen.findByTestId('installation-table');
  expect(within(table).getByText('数量')).toBeInTheDocument();
  expect(within(table).queryByText('附件')).toBeNull();

  fireEvent.click(table.querySelectorAll('tbody tr')[0]);
  const drawer = await screen.findByText(/安装详情/);
  const panel = drawer.closest('.record-drawer-panel');
  expect(within(panel).queryByText('删除安装记录')).toBeNull();
  expect(within(panel).queryByText('编辑')).toBeNull();
});
```

（`mockInstallationQueries()` 沿用该文件里已有的 mock 函数名；若原文件没有这个函数，就沿用它原来查询 mock 的写法。）

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/InstallationsTab.test.jsx --runInBand`
Expected: FAIL —— 导出按钮没有禁用态、找不到抽屉。

- [ ] **Step 3: 改 InstallationsTab.jsx**

**3.1 import**：删掉 `import InstallationDetailModal from './InstallationDetailModal';` 与 `import { RecordTable, TruncatedText } from './RecordTable';`，加上：

```javascript
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import DropZone from './DropZone';
import { IMAGE_EXTS, DOCUMENT_EXTS } from '../hooks/useDropImport';
```

**3.2 state**：把 `const [detailId, setDetailId] = useState(null);` 换成

```javascript
  const [drawerId, setDrawerId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [pendingImages, setPendingImages] = useState([]);
  const [pendingFiles, setPendingFiles] = useState([]);
```

并加勾选器（与 Task 6 §3.3 同一段代码，直接复制）：

```javascript
  const selection = {
    checked: selectedIds,
    toggle: (key, checked) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    toggleAll: (keys) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allOn = keys.length > 0 && keys.every((key) => next.has(key));
        keys.forEach((key) => {
          if (allOn) next.delete(key);
          else next.add(key);
        });
        return next;
      });
    },
  };
```

**3.3 列定义**（组件内常量；宽度合计 80% + 复选框 4% + 操作 16% = 100%）：

```javascript
  /**
   * 安装记录列定义。数量列保留；附件列下线；备注列固定在操作列前一格。
   */
  const installationColumns = [
    {
      key: 'date',
      title: '日期',
      width: 10,
      render: (r) => <TruncatedText text={r.record_date} />,
    },
    {
      key: 'items',
      title: '设备明细',
      width: 24,
      render: (r) => <TruncatedText text={formatDeviceLine(recordItems[r.id] || [])} />,
    },
    {
      key: 'qty',
      title: '数量',
      width: 9,
      align: 'right',
      render: (r) => {
        const list = recordItems[r.id] || [];
        const total = list.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
        return list.length + ' 项 / ' + total + ' 件';
      },
    },
    {
      key: 'images',
      title: '图片',
      width: 8,
      render: (r) => (
        <RecordThumbnails
          images={(attachmentsMap[r.id] || []).filter((a) => a.file_type === 'image')}
          onImageClick={handleImageClick}
        />
      ),
    },
    {
      key: 'status',
      title: '状态',
      width: 7,
      render: (r) => (r.customer_confirmed
        ? <span className="tag tag-green">已确认</span>
        : <span className="tag tag-yellow">待确认</span>),
    },
    {
      key: 'remark',
      title: '备注',
      width: 22,
      render: (r) => <TruncatedText text={r.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 16,
      resizable: false,
      render: (r) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => handleEdit(r.id)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => handleDelete(r.id)}>删除</Button>}
        </div>
      ),
    },
  ];
```

**3.4 表格**：把 `<RecordTable columns={INSTALLATION_COLUMNS} testId="installation-table"> ... </RecordTable>` 换成

```jsx
      <DataTable
        tableId="installations"
        columns={installationColumns}
        rows={records}
        rowKey="id"
        selectable
        selection={selection}
        onRowClick={(r) => setDrawerId(r.id)}
        rowClassName={(r) => (r.id === flashRecordId ? 'row-flash' : undefined)}
        testId="installation-table"
      />
```

**3.5 抽屉**：把渲染 `InstallationDetailModal` 的那段换成

```jsx
      {drawerRecord && (
        <RecordDrawer
          open
          title={'安装详情 · ' + drawerRecord.record_date + (drawerRecord.remark ? ' · ' + drawerRecord.remark : '')}
          onClose={() => setDrawerId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>安装日期</td><td>{drawerRecord.record_date}</td></tr>
                <tr><td>备注</td><td>{drawerRecord.remark || '-'}</td></tr>
                <tr>
                  <td>确认状态</td>
                  <td>{drawerRecord.customer_confirmed ? '已确认' : '待确认'}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">设备明细 ({drawerItems.length} 项)</h4>
            <table className="detail-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>设备</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>合同量</th>
                  <th style={{ textAlign: 'right' }}>累计已装</th>
                  <th style={{ textAlign: 'right' }}>本次</th>
                </tr>
              </thead>
              <tbody>
                {drawerItems.map((it) => (
                  <tr key={it.id}>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec || ''}</td>
                    <td className="col-right num">{it.contract_qty ?? '-'}</td>
                    <td className="col-right num">{it.cumulative ?? '-'}</td>
                    <td className="col-right num cell-strong">{it.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">图片 ({drawerImages.length})</h4>
            <RecordThumbnails images={drawerImages} onImageClick={handleImageClick} max={6} />
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">附件 ({drawerAttachments.length})</h4>
            <AttachmentCell
              attachments={drawerAttachments}
              sourceType="installation"
              sourceId={drawerRecord.id}
              readOnly
              selection={attachmentSelection}
              onChanged={handleAttachmentChanged}
            />
            <Button size="sm" disabled={attachmentSelection.count === 0} onClick={handleDownloadZip}>
              打包下载 ({attachmentSelection.count})
            </Button>
          </section>
        </RecordDrawer>
      )}
```

取数（放在 state 之后）：

```javascript
  const drawerRecord = records.find((r) => r.id === drawerId) || null;
  const drawerItems = drawerRecord ? (recordItems[drawerRecord.id] || []) : [];
  const drawerAttachments = drawerRecord ? (attachmentsMap[drawerRecord.id] || []) : [];
  const drawerImages = drawerAttachments.filter((a) => a.file_type === 'image');
```

**3.6 导出改勾选**：把 `handleExportAcceptance` 改成

```javascript
  const handleExportAcceptance = async () => {
    const installationIds = Array.from(selectedIds);
    if (installationIds.length === 0) return;
    try {
      await window.api.word.generateAcceptance({ contractId, installationIds });
    } catch (e) {
      alert('导出项目验收单失败: ' + (e.message || e));
    }
  };
```

并删除：`const [showAcceptanceModal, setShowAcceptanceModal] = useState(false);`、`const [acceptanceSelected, setAcceptanceSelected] = useState({});`、`const openAcceptanceExport = () => { ... };`、整个 `renderAcceptanceModal()` 函数、JSX 里的 `{showAcceptanceModal && renderAcceptanceModal()}`。

**3.7 工具栏**：把工具栏右侧改成

```jsx
        <div className="toolbar-right">
          <Button onClick={handleDownloadTemplate}>📥 下载模板</Button>
          {!readOnly && <Button onClick={handleImportExcel}>📤 从Excel导入</Button>}
          <Button onClick={handleExportAcceptance} disabled={selectedIds.size === 0}>
            📋 导出项目验收单
          </Button>
        </div>
```

**3.8 上传入口搬家**：在 `renderModal()` 的明细表之后、`</Modal>` 之前插入：

```jsx
          {/* 上传入口：新增/编辑弹窗是唯一的图片与附件上传入口（抽屉只读） */}
          <div className="form-row">
            <div className="form-group">
              <label>现场图片</label>
              <DropZone
                testId="installation-image-drop-zone"
                label="拖拽图片到此处或点击上传"
                accept={IMAGE_EXTS}
                acceptLabel="图片文件"
                invalidLabel="图片文件"
                pickType="image"
                onFiles={(files) => setPendingImages((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingImages.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingImages.map((f, i) => <li key={f.filePath + i}>{f.name}</li>)}
                </ul>
              )}
            </div>
            <div className="form-group">
              <label>附件</label>
              <DropZone
                testId="installation-file-drop-zone"
                label="拖拽文件到此处或点击上传"
                accept={DOCUMENT_EXTS}
                acceptLabel="文档文件"
                invalidLabel="文档文件"
                pickType="document"
                onFiles={(files) => setPendingFiles((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingFiles.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingFiles.map((f, i) => <li key={f.filePath + i}>{f.name}</li>)}
                </ul>
              )}
            </div>
          </div>

          {editingId && (attachmentsMap[editingId] || []).length > 0 && (
            <div className="form-group">
              <label>已有图片与附件</label>
              <div className="pending-upload-list">
                {(attachmentsMap[editingId] || []).map((att) => (
                  <div key={att.id} className="pending-upload-item">
                    <span>{att.original_name}</span>
                    <Button size="sm" variant="danger" onClick={() => handleDeleteAttachment(att)}>
                      移除
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
```

并在 `handleSave` 里把

```javascript
    // 模块级先备份一份：父组件随后刷新会把本组件卸载重挂，组件 state 会丢
    pendingFlashId = targetRecordId;
```

改成

```javascript
    if (targetRecordId) {
      await uploadPendingFiles(targetRecordId, pendingImages, pendingFiles);
    }

    // 模块级先备份一份：父组件随后刷新会把本组件卸载重挂，组件 state 会丢
    pendingFlashId = targetRecordId;
```

`uploadPendingFiles` 用下面这版（sourceType 为 installation）：

```javascript
  const uploadPendingFiles = async (recordId, images, files) => {
    const pending = [
      ...images.map((f) => ({ ...f, fileType: 'image' })),
      ...files.map((f) => ({ ...f, fileType: guessFileType(f.name) })),
    ];
    for (const file of pending) {
      try {
        await window.api.attachment.create({
          sourceType: 'installation',
          sourceId: recordId,
          fileType: file.fileType,
          filePath: file.filePath,
          originalName: file.name,
        });
      } catch (e) {
        alert('上传 ' + file.name + ' 失败: ' + (e.message || e));
      }
    }
  };
```

附件类型判断函数（与 Task 6 §3.12 同一份实现）：

```javascript
  /** 附件类型（与 attachments.file_type 枚举一致：image / pdf / word） */
  function guessFileType(name) {
    const ext = (name || '').split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    return 'word';
  }
```

`resetForm()` 里同样追加这两行：

```javascript
    setPendingImages([]);
    setPendingFiles([]);
```

**3.9 清理详情弹窗残留**：`handleEdit` / `handleDelete` 里的 `setDetailId(null);` 改成 `setDrawerId(null);`，删掉对 `InstallationDetailModal` 的 import 与渲染。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/InstallationsTab.test.jsx --runInBand`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add renderer/components/InstallationsTab.jsx src/__tests__/InstallationsTab.test.jsx
git commit -m "feat(ui): 安装记录改通用表格 + 只读抽屉 + 勾选导出，上传入口搬进录入弹窗"
```

---

## Task 8: 外协记录页改造（OutsourceTab）

**Phase B** · 前置条件：Task 7 已合入；**拖拽修复合入 main 之后**。

**Files:**
- Modify: `renderer/components/OutsourceTab.jsx`
- Test: `src/__tests__/OutsourceTab.test.jsx`（改）

**Interfaces:**
- Consumes: Task 2 / Task 4 的 `DataTable` / `RecordDrawer` / `TruncatedText`；拖拽修复的 `DropZone` 与 `{ IMAGE_EXTS, DOCUMENT_EXTS }`；既有 `RecordThumbnails` / `AttachmentCell` / `useAttachmentSelection` / `ImageViewer` / `Button`。
- Produces: 本页状态（`drawerId` / `selectedIds` / `pendingImages` / `pendingFiles`）与 `selection` 对象。

- [ ] **Step 1: 写失败测试**

在 `src/__tests__/OutsourceTab.test.jsx` 里删掉「选择外协记录」多选弹窗相关用例，新增：

```javascript
test('外协记录：勾选后直接导出外协明细表', async () => {
  mockOutsourceQueries();
  render(<OutsourceTab contractId={1} items={mockItems} onDataChange={() => {}} />);

  const table = await screen.findByTestId('outsource-table');
  const exportBtn = screen.getByRole('button', { name: /导出外协明细表/ });
  expect(exportBtn).toBeDisabled();

  fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
  await waitFor(() => expect(screen.getByRole('button', { name: /导出外协明细表/ })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: /导出外协明细表/ }));

  await waitFor(() => {
    expect(window.api.excel.generateOutsourceDetail).toHaveBeenCalledWith({
      contractId: 1,
      orderIds: [1],
    });
  });
  expect(screen.queryByText(/选择外协记录/)).toBeNull();
});

test('外协记录：点行打开只读抽屉，操作列只有 编辑 / 删除', async () => {
  mockOutsourceQueries();
  render(<OutsourceTab contractId={1} items={mockItems} onDataChange={() => {}} />);

  const table = await screen.findByTestId('outsource-table');
  const row = table.querySelectorAll('tbody tr')[0];
  expect(within(row).getByText('编辑')).toBeInTheDocument();
  expect(within(row).getByText('删除')).toBeInTheDocument();
  expect(within(table).queryByText('附件')).toBeNull();

  fireEvent.click(row);
  const drawer = await screen.findByText(/外协详情/);
  const panel = drawer.closest('.record-drawer-panel');
  expect(within(panel).queryByText('删除外协记录')).toBeNull();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/OutsourceTab.test.jsx --runInBand`
Expected: FAIL —— 导出按钮没有禁用态、找不到抽屉。

- [ ] **Step 3: 改 OutsourceTab.jsx**

**3.1 import**：删掉 `import OutsourceDetailModal from './OutsourceDetailModal';` 与 `import { RecordTable, TruncatedText } from './RecordTable';`，加上：

```javascript
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
import DropZone from './DropZone';
import { IMAGE_EXTS, DOCUMENT_EXTS } from '../hooks/useDropImport';
```

**3.2 state**：把 `const [detailId, setDetailId] = useState(null);` 换成

```javascript
  const [drawerId, setDrawerId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [pendingImages, setPendingImages] = useState([]);
  const [pendingFiles, setPendingFiles] = useState([]);
```

并加上这个勾选器对象：

```javascript
  const selection = {
    checked: selectedIds,
    toggle: (key, checked) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    toggleAll: (keys) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allOn = keys.length > 0 && keys.every((key) => next.has(key));
        keys.forEach((key) => {
          if (allOn) next.delete(key);
          else next.add(key);
        });
        return next;
      });
    },
  };
```


**3.3 列定义**（组件内常量；合计 81% + 复选框 4% + 操作 15% = 100%）：

```javascript
  /**
   * 外协记录列定义。附件列下线；备注列固定在操作列前一格。
   */
  const outsourceColumns = [
    {
      key: 'date',
      title: '日期',
      width: 9,
      render: (o) => <TruncatedText text={o.order_date} />,
    },
    {
      key: 'outsourcer',
      title: '外协单位',
      width: 12,
      render: (o) => <TruncatedText text={o.outsourcer} className="cell-strong" />,
    },
    {
      key: 'items',
      title: '明细',
      width: 8,
      align: 'right',
      render: (o) => (orderItems[o.id] || []).length + ' 项',
    },
    {
      key: 'amount',
      title: '金额',
      width: 10,
      align: 'right',
      render: (o) => '¥' + formatCurrency(o.total_amount),
    },
    {
      key: 'installation',
      title: '关联安装',
      width: 11,
      render: (o) => (
        <TruncatedText
          text={o.installation_date || ''}
          className={o.installation_date ? '' : 'cell-muted'}
        />
      ),
    },
    {
      key: 'images',
      title: '图片',
      width: 8,
      render: (o) => (
        <RecordThumbnails
          images={(attachmentsMap[o.id] || []).filter((a) => a.file_type === 'image')}
          onImageClick={handleImageClick}
        />
      ),
    },
    {
      key: 'status',
      title: '状态',
      width: 7,
      render: (o) => (o.is_settled
        ? <span className="tag tag-green">已结算</span>
        : <span className="tag tag-yellow">未结算</span>),
    },
    {
      key: 'remark',
      title: '备注',
      width: 16,
      render: (o) => <TruncatedText text={o.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 15,
      resizable: false,
      render: (o) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => handleEdit(o.id)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => handleDelete(o.id)}>删除</Button>}
        </div>
      ),
    },
  ];
```

**3.4 表格**：把 `<RecordTable columns={OUTSOURCE_COLUMNS} testId="outsource-table"> ... </RecordTable>` 换成

```jsx
      <DataTable
        tableId="outsource"
        columns={outsourceColumns}
        rows={orders}
        rowKey="id"
        selectable
        selection={selection}
        onRowClick={(o) => setDrawerId(o.id)}
        rowClassName={(o) => (o.id === flashOrderId ? 'row-flash' : undefined)}
        testId="outsource-table"
      />
```

**3.5 抽屉**：把渲染 `OutsourceDetailModal` 的那段换成

```jsx
      {drawerOrder && (
        <RecordDrawer
          open
          title={'外协详情 · ' + drawerOrder.order_date + ' · ' + drawerOrder.outsourcer}
          onClose={() => setDrawerId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>施工日期</td><td>{drawerOrder.order_date}</td></tr>
                <tr><td>外协单位</td><td>{drawerOrder.outsourcer}</td></tr>
                <tr><td>金额</td><td>¥{formatCurrency(drawerOrder.total_amount)}</td></tr>
                <tr><td>备注</td><td>{drawerOrder.remark || '-'}</td></tr>
                <tr>
                  <td>结算状态</td>
                  <td>{drawerOrder.is_settled ? '已结算' : '未结算'}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">设备明细 ({drawerItems.length} 项)</h4>
            <table className="detail-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>设备</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>数量</th>
                  <th style={{ textAlign: 'right' }}>单价</th>
                </tr>
              </thead>
              <tbody>
                {drawerItems.map((it) => (
                  <tr key={it.id}>
                    <td className="cell-ellipsis" title={it.name}>{it.name}</td>
                    <td className="cell-muted cell-ellipsis" title={it.spec || ''}>{it.spec || ''}</td>
                    <td className="col-right num">{it.quantity}</td>
                    <td className="col-right num">{formatCurrency(it.unit_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Button size="sm" onClick={() => handleExportItems(drawerOrder.id)}>导出Excel</Button>
          </section>

          {linkedInstallDetail && (
            <section className="record-drawer-section">
              <h4 className="record-drawer-section-title">关联安装记录</h4>
              <div className="cell-muted">
                安装日期 {linkedInstallDetail.record_date || '-'} ·{' '}
                {(linkedInstallDetail.items || []).length} 项
              </div>
            </section>
          )}

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">图片 ({drawerImages.length})</h4>
            <RecordThumbnails images={drawerImages} onImageClick={handleImageClick} max={6} />
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">附件 ({drawerAttachments.length})</h4>
            <AttachmentCell
              attachments={drawerAttachments}
              sourceType="outsource"
              sourceId={drawerOrder.id}
              readOnly
              selection={attachmentSelection}
              onChanged={handleAttachmentChanged}
            />
            <Button size="sm" disabled={attachmentSelection.count === 0} onClick={handleDownloadZip}>
              打包下载 ({attachmentSelection.count})
            </Button>
          </section>
        </RecordDrawer>
      )}
```

取数（放在 state 之后）：

```javascript
  const drawerOrder = orders.find((o) => o.id === drawerId) || null;
  const drawerItems = drawerOrder ? (orderItems[drawerOrder.id] || []) : [];
  const drawerAttachments = drawerOrder ? (attachmentsMap[drawerOrder.id] || []) : [];
  const drawerImages = drawerAttachments.filter((a) => a.file_type === 'image');
```

**3.6 导出改勾选**：把 `handleBatchExport` 改成

```javascript
  const handleBatchExport = async () => {
    const orderIds = Array.from(selectedIds);
    if (orderIds.length === 0) return;
    try {
      await window.api.excel.generateOutsourceDetail({ contractId, orderIds });
    } catch (e) {
      alert('导出外协明细表失败: ' + (e.message || e));
    }
  };
```

并删除：`const [showBatchExportModal, setShowBatchExportModal] = useState(false);`、`const [batchExportSelected, setBatchExportSelected] = useState({});`、整个 `renderBatchExportModal()` 函数、JSX 里的 `{showBatchExportModal && renderBatchExportModal()}`。

**3.7 工具栏**：把「导出外协明细表」按钮改成按勾选禁用：

```jsx
          <Button onClick={handleBatchExport} disabled={selectedIds.size === 0} style={{ marginRight: 8 }}>
            导出外协明细表
          </Button>
```

**3.8 上传入口搬家**：在 `renderModal()` 的明细表之后、`</Modal>` 之前插入：

```jsx
          {/* 上传入口：新增/编辑弹窗是唯一的图片与附件上传入口（抽屉只读） */}
          <div className="form-row">
            <div className="form-group">
              <label>现场图片</label>
              <DropZone
                testId="outsource-image-drop-zone"
                label="拖拽图片到此处或点击上传"
                accept={IMAGE_EXTS}
                acceptLabel="图片文件"
                invalidLabel="图片文件"
                pickType="image"
                onFiles={(files) => setPendingImages((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingImages.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingImages.map((f, i) => <li key={f.filePath + i}>{f.name}</li>)}
                </ul>
              )}
            </div>
            <div className="form-group">
              <label>附件</label>
              <DropZone
                testId="outsource-file-drop-zone"
                label="拖拽文件到此处或点击上传"
                accept={DOCUMENT_EXTS}
                acceptLabel="文档文件"
                invalidLabel="文档文件"
                pickType="document"
                onFiles={(files) => setPendingFiles((prev) => [...prev, ...files])}
                onError={(msg) => alert(msg)}
              />
              {pendingFiles.length > 0 && (
                <ul className="pending-upload-list">
                  {pendingFiles.map((f, i) => <li key={f.filePath + i}>{f.name}</li>)}
                </ul>
              )}
            </div>
          </div>

          {editingId && (attachmentsMap[editingId] || []).length > 0 && (
            <div className="form-group">
              <label>已有图片与附件</label>
              <div className="pending-upload-list">
                {(attachmentsMap[editingId] || []).map((att) => (
                  <div key={att.id} className="pending-upload-item">
                    <span>{att.original_name}</span>
                    <Button size="sm" variant="danger" onClick={() => handleDeleteAttachment(att)}>
                      移除
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
```

`uploadPendingFiles` 用 sourceType 为 outsource 的版本：

```javascript
  const uploadPendingFiles = async (orderId, images, files) => {
    const pending = [
      ...images.map((f) => ({ ...f, fileType: 'image' })),
      ...files.map((f) => ({ ...f, fileType: guessFileType(f.name) })),
    ];
    for (const file of pending) {
      try {
        await window.api.attachment.create({
          sourceType: 'outsource',
          sourceId: orderId,
          fileType: file.fileType,
          filePath: file.filePath,
          originalName: file.name,
        });
      } catch (e) {
        alert('上传 ' + file.name + ' 失败: ' + (e.message || e));
      }
    }
  };
```

并在 `handleSave` 的 `pendingFlashId = targetOrderId;` 之前插入

```javascript
    if (targetOrderId) {
      await uploadPendingFiles(targetOrderId, pendingImages, pendingFiles);
    }
```

`resetForm()` 里同样追加 `setPendingImages([]); setPendingFiles([]);`。

**3.9 清理详情弹窗残留**：`handleEdit` / `handleDelete` 里的 `setDetailId(null);` 改成 `setDrawerId(null);`，删掉对 `OutsourceDetailModal` 的 import 与渲染。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/OutsourceTab.test.jsx --runInBand`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add renderer/components/OutsourceTab.jsx src/__tests__/OutsourceTab.test.jsx
git commit -m "feat(ui): 外协记录改通用表格 + 只读抽屉 + 勾选导出，上传入口搬进录入弹窗"
```

---

## Task 9: 验收上传工作台改造（AcceptanceWorkbench）

**Phase B** · 前置条件：Task 6 已合入；**拖拽修复合入 main 之后**（该分支改过 `AcceptanceUploadModal.jsx` 与 `file.importFiles`）。

**Files:**
- Modify: `renderer/components/AcceptanceWorkbench.jsx`
- Test: `src/__tests__/acceptance-workbench.test.jsx`（改）

**Interfaces:**
- Consumes: Task 2 的 `DataTable` / `TruncatedText`；Task 4 的 `RecordDrawer`；既有 `AttachmentCell` / `useAttachmentSelection` / `AcceptanceUploadModal` / `Button` / `EmptyState`。
- Produces: 本页状态（`drawerUploadId` / `selectedIds`）与 `selection` 对象。

- [ ] **Step 1: 写失败测试**

改 `src/__tests__/acceptance-workbench.test.jsx`：把「附件列逐个列出附件…」「操作列有 查看附件 / 编辑 / 删除」「点查看附件打开只读弹窗」三条换成下面三条：

```javascript
test('列表没有附件列、没有「查看附件」按钮，点行打开抽屉', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

  const table = screen.getByTestId('acceptance-table');
  const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
  expect(headers).not.toContain('附件');
  expect(screen.queryByText('查看附件')).toBeNull();

  fireEvent.click(table.querySelectorAll('tbody tr')[0]);
  const drawer = await screen.findByText(/验收单详情/);
  const panel = drawer.closest('.record-drawer-panel');
  expect(within(panel).getByText('到货确认单.pdf')).toBeInTheDocument();
  expect(within(panel).getByText('扫描件.jpg')).toBeInTheDocument();
  // 抽屉只读：没有上传 / 删除入口
  expect(within(panel).queryByLabelText('上传附件')).toBeNull();
});

test('抽屉里附件可单个下载、可勾选打包下载', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  fireEvent.click(screen.getByTestId('acceptance-table').querySelectorAll('tbody tr')[0]);

  const panel = (await screen.findByText(/验收单详情/)).closest('.record-drawer-panel');
  expect(within(panel).getByLabelText('下载 到货确认单.pdf')).toBeTruthy();
  const boxes = panel.querySelectorAll('.record-attachment-chip input[type="checkbox"]');
  expect(boxes.length).toBe(2);
  fireEvent.click(boxes[0]);
  expect(within(panel).getByText(/打包下载/)).toBeInTheDocument();
});

test('表头有全选复选框', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  const head = screen.getByTestId('acceptance-table').querySelector('thead input[type="checkbox"]');
  expect(head).toBeTruthy();
});
```

（`within` 若未导入，把 import 行改成 `import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';`）

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/acceptance-workbench.test.jsx --runInBand`
Expected: FAIL —— 找不到 `acceptance-table` 与「验收单详情」。

- [ ] **Step 3: 改 AcceptanceWorkbench.jsx**

**3.1 import**：删掉 `import AttachmentViewerModal from './AttachmentViewerModal';`，把 `import { TruncatedText } from './RecordTable';` 改成：

```javascript
import DataTable, { TruncatedText } from './DataTable';
import RecordDrawer from './RecordDrawer';
```

**3.2 state**：把 `const [viewing, setViewing] = useState(null);` 换成：

```javascript
  // 详情抽屉（点单行打开，只读）
  const [drawerUploadId, setDrawerUploadId] = useState(null);
  // 列表勾选（设计稿要求验收上传页也带复选框列与全选）
  const [selectedIds, setSelectedIds] = useState(() => new Set());
```

并加勾选器：

```javascript
  const selection = {
    checked: selectedIds,
    toggle: (key, checked) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    toggleAll: (keys) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allOn = keys.length > 0 && keys.every((key) => next.has(key));
        keys.forEach((key) => {
          if (allOn) next.delete(key);
          else next.add(key);
        });
        return next;
      });
    },
  };
```

**3.3 列定义**（组件内常量；合计 80% + 复选框 4% + 操作 16% = 100%）：

```javascript
  /**
   * 验收上传单列定义。附件列下线（附件在抽屉里看）；备注列固定在操作列前一格。
   */
  const uploadColumns = [
    {
      key: 'upload_date',
      title: '上传日期',
      width: 16,
      render: (u) => u.upload_date,
    },
    {
      key: 'total_amount',
      title: '关联金额',
      width: 16,
      align: 'right',
      render: (u) => <span className="num">{formatCurrency(u.total_amount)}</span>,
    },
    {
      key: 'date_range',
      title: '关联日期',
      width: 20,
      render: (u) => formatRange(u.date_from, u.date_to),
    },
    {
      key: 'remark',
      title: '备注',
      width: 28,
      render: (u) => <TruncatedText text={u.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 16,
      resizable: false,
      render: (u) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => openEdit(u)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => handleDelete(u)}>删除</Button>}
        </div>
      ),
    },
  ];
```

**3.4 表格**：把 `<div className="table-wrap table-wrap-scroll"><table className="matrix-table"> … </table></div>` 整块换成：

```jsx
        <DataTable
          tableId="acceptance-uploads"
          columns={uploadColumns}
          rows={uploads}
          rowKey="id"
          selectable
          selection={selection}
          onRowClick={(u) => setDrawerUploadId(u.id)}
          testId="acceptance-table"
        />
```

**3.5 抽屉**：把 `{viewing && (<AttachmentViewerModal … />)}` 换成：

```jsx
      {drawerUpload && (
        <RecordDrawer
          open
          title={'验收单详情 · ' + drawerUpload.upload_date}
          onClose={() => setDrawerUploadId(null)}
        >
          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">基本信息</h4>
            <table className="detail-table">
              <tbody>
                <tr><td>上传日期</td><td>{drawerUpload.upload_date}</td></tr>
                <tr><td>关联金额</td><td>{formatCurrency(drawerUpload.total_amount)}</td></tr>
                <tr><td>关联日期</td><td>{formatRange(drawerUpload.date_from, drawerUpload.date_to)}</td></tr>
                <tr><td>备注</td><td>{drawerUpload.remark || '-'}</td></tr>
                <tr>
                  <td>关联记录</td>
                  <td>{(drawerUpload.record_ids || []).length} 条</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="record-drawer-section">
            <h4 className="record-drawer-section-title">附件 ({drawerAttachments.length})</h4>
            <AttachmentCell
              attachments={drawerAttachments}
              sourceType="acceptance_upload"
              sourceId={drawerUpload.id}
              readOnly
              selection={attachmentSelection}
              onChanged={handleAttachmentChanged}
            />
            <Button size="sm" disabled={attachmentSelection.count === 0} onClick={handleDownloadZip}>
              打包下载 ({attachmentSelection.count})
            </Button>
          </section>
        </RecordDrawer>
      )}
```

取数（放在 state 之后）：

```javascript
  const drawerUpload = uploads.find((u) => u.id === drawerUploadId) || null;
  const drawerAttachments = drawerUpload ? (drawerUpload.attachments || []) : [];
```

**3.6 工具栏**：把工具栏右侧改成（去掉工具栏上的「打包下载」——附件已下线，入口在抽屉里）：

```jsx
        <div className="toolbar-right">
          <span className="cell-muted matrix-export-scope">
            已选 {selectedIds.size} 条
          </span>
        </div>
```

⚠️ 验收上传页**目前没有批量导出接口**（导出入口在发货 / 安装 / 外协记录页）。设计稿要求这里带复选框列与全选，本任务实现选择状态并在工具栏显示已选条数，**不新增任何 IPC**；批量导出的缺口记在文末「已知缺口」。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/acceptance-workbench.test.jsx --runInBand`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add renderer/components/AcceptanceWorkbench.jsx src/__tests__/acceptance-workbench.test.jsx
git commit -m "feat(ui): 验收上传工作台改通用表格 + 只读抽屉，去掉附件列与查看附件"
```

---

## Task 10: 搜索框统一 + 计数文字删除

**Phase B** · 前置条件：Task 3（SearchInput）与 Task 5（样式）已合入。

**Files:**
- Modify: `renderer/components/CredentialsTab.jsx`、`renderer/components/ShipmentReport.jsx`、`renderer/components/InstallReport.jsx`
- Test: `src/__tests__/credentials-search.test.jsx`（新建）、`src/__tests__/ShipmentReport.test.jsx`（改）、`src/__tests__/InstallReport.test.jsx`（改）

**Interfaces:**
- Consumes: Task 3 的 `SearchInput({ value, onChange, placeholder, label })`。
- Produces: 无（纯渲染层改造）。

- [ ] **Step 1: 写失败测试**

新建 `src/__tests__/credentials-search.test.jsx`：

```javascript
/**
 * @jest-environment jsdom
 *
 * 账号管理：统一搜索框 + 删除计数文字
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import CredentialsTab from '../../renderer/components/CredentialsTab';

beforeEach(() => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation(() => Promise.resolve([]));
  global.resetWriteMocks();
});

test('搜索框是共用的 SearchInput（框内放大镜 + 300px 宽）', async () => {
  render(<CredentialsTab contractId={1} />);
  const input = await screen.findByPlaceholderText('搜索平台/网址/账号/备注...');
  expect(input).toBeInTheDocument();
  expect(input.closest('.search-input-wrap')).toBeTruthy();
  expect(document.querySelector('.search-input-icon')).toBeTruthy();
});

test('不再显示「共 N 个平台 · M 个账号」计数文字', async () => {
  render(<CredentialsTab contractId={1} />);
  await screen.findByPlaceholderText('搜索平台/网址/账号/备注...');
  expect(screen.queryByText(/共 d+ 个平台/)).toBeNull();
  expect(document.querySelector('.credential-count')).toBeNull();
});
```

在 `src/__tests__/ShipmentReport.test.jsx` 与 `src/__tests__/InstallReport.test.jsx` 各加一条：

```javascript
test('筛选框统一为 SearchInput，且没有计数文字', async () => {
  render(<ShipmentReport contractId={1} items={items} />);
  const input = await screen.findByLabelText('按设备名称筛选');
  expect(input.closest('.search-input-wrap')).toBeTruthy();
  expect(screen.queryByText(/显示 d+ / d+ 项/)).toBeNull();
  expect(screen.queryByText(/导出范围/)).toBeNull();
});
```

（安装报表那条把 `ShipmentReport` 换成 `InstallReport`。）

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/credentials-search.test.jsx src/__tests__/ShipmentReport.test.jsx src/__tests__/InstallReport.test.jsx --runInBand`
Expected: FAIL —— 找不到 SearchInput 结构、计数文字仍在。

- [ ] **Step 3: 改三个页面**

**3.1 CredentialsTab.jsx**：把**两处**搜索框整块替换为

```jsx
          <SearchInput
            value={searchText}
            onChange={setSearchText}
            placeholder="搜索平台/网址/账号/备注..."
            label="搜索平台/网址/账号/备注"
          />
```

（被替换的原块是）

```jsx
          <div className="credential-search-wrap">
            <span className="credential-search-icon"><IconSearch size={16} /></span>
            <input
              className="credential-search-input"
              type="text"
              placeholder="搜索平台/网址/账号/备注..."
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
            />
          </div>
```

并**删除两处**计数文字：

```jsx
          <span className="credential-count">共 0 个平台 · 0 个账号</span>
```

```jsx
        <span className="credential-count">共 {platforms.length} 个平台 · {totalAccountCount} 个账号</span>
```

import 段加 `import SearchInput from './SearchInput';`；`IconSearch` 若不再被引用就删掉它的 import。

**3.2 ShipmentReport.jsx / InstallReport.jsx**：把筛选块整块替换为

```jsx
          <SearchInput
            value={filter}
            onChange={setFilter}
            placeholder="按设备名称筛选"
            label="按设备名称筛选"
          />
```

（被替换的原块是）

```jsx
          <div className="matrix-filter">
            <IconSearch size={14} />
            <TextField
              label="按设备名称筛选"
              hideLabel
              className="matrix-filter-input"
              placeholder="按设备名称筛选"
              value={filter}
              onChange={e => setFilter(e.target.value)}
            />
            {filter ? (
              <Button size="sm" className="matrix-filter-clear" onClick={() => setFilter('')}>
                清空
              </Button>
            ) : null}
          </div>
          {filter.trim() ? (
            <span className="cell-muted matrix-filter-count">
              显示 {visibleItems.length} / {items.length} 项
            </span>
          ) : null}
```

并删除工具栏右侧的导出范围文字：

```jsx
          <span className="cell-muted matrix-export-scope">
            导出范围：{filter.trim() ? `当前筛选（`{visibleItems.length} 项）` : `全部（`{items.length} 项）`}
          </span>
```

import 段加 `import SearchInput from './SearchInput';`；删掉不再使用的 `import TextField from './ui/TextField';` 与 `import { IconSearch } from './Icons';`（确认这两个文件里没有别处再用）。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/credentials-search.test.jsx src/__tests__/ShipmentReport.test.jsx src/__tests__/InstallReport.test.jsx --runInBand`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add renderer/components/CredentialsTab.jsx renderer/components/ShipmentReport.jsx renderer/components/InstallReport.jsx src/__tests__/credentials-search.test.jsx src/__tests__/ShipmentReport.test.jsx src/__tests__/InstallReport.test.jsx
git commit -m "feat(ui): 搜索框三处统一为 SearchInput，删除计数文字"
```

---

## Task 11: 表头统一到合同清单标准

**Phase B** · 前置条件：Task 6 / 7 / 8 / 9 已合入（记录页与验收上传页已改用 DataTable）。

**Files:**
- Modify: `renderer/styles/global.css`
- Test: `src/__tests__/datatable-styles.test.jsx`（补断言）

**Interfaces:**
- Consumes: Task 5 的 `.datatable thead th`；既有 `.matrix-wrap .matrix-table`（报表）。
- Produces: 报表表头与合同清单 / DataTable 同底色（同为 `var(--color-surface-muted)`）。

**背景**：合同清单（`.table-wrap.table-wrap-scroll` + `.item-table`）的表头走全局 th 规则 + `.table-wrap-scroll thead th`，底色是 `var(--color-surface-muted)`（浅灰）+ 细边框 + 吸顶 —— 这就是「合同清单标准」。DataTable 在 Task 5 里已对齐同一套。剩下没对齐的是**报表表头**（`.matrix-table th` 仍是蓝底 info-soft）。

- [ ] **Step 1: 写失败测试**

在 `src/__tests__/datatable-styles.test.jsx` 末尾追加：

```javascript
test('报表表头与合同清单 / 通用表格同底色（浅灰）', () => {
  const reportTh = rule('.matrix-wrap .matrix-table thead th');
  expect(reportTh['background']).toBe('var(--color-surface-muted)');
  expect(reportTh['color']).toBe('var(--color-text-secondary)');
  // 通用表格表头底色与合同清单表头底色是同一个令牌
  expect(rule('.datatable thead th')['background-color'])
    .toBe(rule('.table-wrap-scroll thead th')['background-color']);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/datatable-styles.test.jsx --runInBand`
Expected: FAIL —— 报表表头还是 info-soft 蓝底。

- [ ] **Step 3: 改 global.css**

在 `Task 5 追加段` 的末尾（`.datatable-empty-row td` 之前）插入下面这条规则：

```css
/* 报表表头统一到合同清单标准（浅灰底 + 细边框 + 吸顶）。
   只作用于 .matrix-wrap 下的报表表；弹窗里的 .matrix-table（选择记录弹窗）
   保持原配色不动，避免影响既有弹窗用例。 */
.matrix-wrap .matrix-table thead th {
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
}
```

⚠️ 合同清单表（`renderer/pages/ContractDetail.jsx` 的 `.item-table`）**不改 DOM**：它已经是标准表头，且 tfoot 三行小计与被 `scenario-3.6` 钉死的行内背景色必须原样保留。本任务只保证「视觉一致」。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest src/__tests__/datatable-styles.test.jsx src/__tests__/report-filter-sticky.test.jsx src/__tests__/sticky-thead.test.jsx --runInBand`
Expected: PASS（`report-filter-sticky` 断言的是冻结列与吸顶，不涉及底色；`sticky-thead` 断言表头不透明，浅灰底同样不透明）。

- [ ] **Step 5: 提交**

```bash
git add renderer/styles/global.css src/__tests__/datatable-styles.test.jsx
git commit -m "style(ui): 报表表头统一到合同清单标准（浅灰表头）"
```

---

## Task 12: 清理旧组件 + 全量回归

**Phase B** · 前置条件：Task 6 / 7 / 8 / 9 / 10 / 11 全部合入。

**Files:**
- Delete: `renderer/components/RecordTable.jsx`、`renderer/components/ShipmentDetailModal.jsx`、`renderer/components/InstallationDetailModal.jsx`、`renderer/components/OutsourceDetailModal.jsx`、`renderer/components/AttachmentViewerModal.jsx`
- Modify: `renderer/styles/global.css`（删掉 `.record-table` 死样式）
- Test: 受影响用例同步更新（清单见 §12.3）

**Interfaces:**
- Consumes: 前面所有 Task 的产出。
- Produces: 只剩一套表格实现与一套详情实现；仓库里不再有第二个「记录表格」与第二个「详情弹窗」。

- [ ] **Step 1: 找出所有残留引用**

Run:
```bash
npx jest --runInBand 2>&1 | tail -40
grep -rn "RecordTable\|ShipmentDetailModal\|InstallationDetailModal\|OutsourceDetailModal\|AttachmentViewerModal" renderer src --include=*.jsx --include=*.js
```

Expected: grep 只应命中 `src/__tests__/` 下的旧用例（以及本任务要删的组件文件本身），不应再有 `renderer/` 侧的引用。

- [ ] **Step 2: 删除组件与死样式**

Run:
```bash
git rm renderer/components/RecordTable.jsx renderer/components/ShipmentDetailModal.jsx renderer/components/InstallationDetailModal.jsx renderer/components/OutsourceDetailModal.jsx renderer/components/AttachmentViewerModal.jsx
```

再从 `renderer/styles/global.css` 里删掉整段 `.record-table-wrap` / `.record-table` 规则（从注释块「记录列表（发货 / 安装 / 外协 的表格版）」到 `.record-table .cell-strong` 结束），并把 `.record-table .cell-text` 里的省略号规则保留给 `.datatable`（Task 5 已单独写过一份）。

- [ ] **Step 3: 同步更新受影响的旧用例**

按下表逐个改（改法都是同一类：详情弹窗 → 抽屉；上传入口 → 新增/编辑弹窗）：

| 测试文件 | 改法 |
|---|---|
| `src/__tests__/ShipmentDetailModal.test.jsx` | **整文件删除**（组件已删）；其中「详情内容」的断言迁移到 `src/__tests__/record-drawer.test.jsx` 与 Task 6 的用例里 |
| `src/__tests__/scenario-shipment-detail-modal.test.jsx` | 断言目标从 `.modal-content` 改成 `.record-drawer-panel`；「删除发货记录」按钮改成在列表操作列里找 |
| `src/__tests__/detail-modal-image-paths.test.jsx` | 同上：抽屉里图片仍走 AttachmentImage / useImageDataUrl，断言改为在 `.record-drawer-panel` 内查 |
| `src/__tests__/scenario-4.3.test.jsx` / §4.5` / §5.1` / §5.3` / §5.6` / §6.1` / §6.4` / §11.1` / §12.1` | 详情弹窗 → 抽屉；「删除 / 编辑」按钮的位置断言改到列表操作列 |
| `src/__tests__/scenario-outsource-tab.test.jsx` | 同上（外协详情 → 抽屉） |
| `src/__tests__/scenario-image-upload.test.jsx` | 上传入口改到「发货录入 / 编辑发货」弹窗：先点工具栏「记录发货」打开弹窗，再断言 `[data-testid="shipment-image-drop-zone"]` 存在并可拖入 |
| `src/__tests__/shipment-remark.test.jsx` | 详情弹窗里的备注断言 → 抽屉里的备注 |
| `src/__tests__/qa-upload-express.test.jsx` | `drop-zone` / `acc-drop-zone` 断言改到新增/编辑弹窗内 |
| `src/__tests__/InstallationsTab.test.jsx` / `OutsourceTab.test.jsx` / `ShipmentsTab.test.jsx` | 已在前面的 Task 更新，本步只补漏 |
| `src/__tests__/modal-picker-visual.test.jsx` / `modal-picker-scroll.test.jsx` | RecordPickerModal 保留不动，**不应受影响**；若失败说明误改了弹窗内的矩阵表配色，回退 Task 11 的作用域 |

统一的改法示例（详情弹窗 → 抽屉）：

```javascript
// 改前
const modal = screen.getByText(/发货详情/).closest('.modal-content');
expect(within(modal).getByText('枪机')).toBeInTheDocument();

// 改后
const drawer = await screen.findByText(/发货详情/);
const panel = drawer.closest('.record-drawer-panel');
expect(within(panel).getByText('枪机')).toBeInTheDocument();
```

- [ ] **Step 4: 跑全量测试**

Run: `npx jest --runInBand`
Expected: 全绿（基线：拖拽修复合入 main 后是 110 套件 / 1064 用例；本轮新增用例后总数只增不减）。

- [ ] **Step 5: 构建**

Run: `npm run build`
Expected: 三段编译（main / preload / renderer）全部成功。

- [ ] **Step 6: 提交**

```bash
git add -A renderer src
git commit -m "refactor(ui): 删除旧记录表格与详情弹窗，同步更新受影响用例"
```

---

---

## 执行顺序与并行说明

### 两个阶段

| 阶段 | Task | 文件性质 | 前置条件 |
|---|---|---|---|
| **Phase A** | 1、2、3、4、5 | **纯新增**（四个组件 + 一个 hook + 五份测试）+ global.css **纯追加**一段 | 无 |
| **Phase B** | 6、7、8、9、10、11、12 | 改动既有页面 + 改 global.css 既有规则 + 删旧组件 + 更新旧用例 | **拖拽修复合入 main 之后** |

### 为什么这样切

- Phase A 触及的路径：`renderer/hooks/useColumnWidths.js`、`renderer/components/DataTable.jsx`、`renderer/components/SearchInput.jsx`、`renderer/components/RecordDrawer.jsx`、`renderer/styles/global.css`（追加段）、五份新测试。
- 拖拽修复分支（`feat/auto-20261212-ffb37544`，提交 1625921）触及的路径：三个记录页、三个详情弹窗、`AcceptanceUploadModal.jsx`、`App.jsx`、`preload.js`、`renderer/hooks/useDropImport.js`、`renderer/hooks/useImageDataUrl.js`、`renderer/utils/imageCache.js`、`renderer/components/DropZone.jsx`、`renderer/components/DragDropGuard.jsx`、`renderer/components/RecordThumbnails.jsx`、`renderer/components/AttachmentImage.jsx`、`renderer/components/ImageViewer.jsx` 等。
- **两者零文件重叠**（global.css 不在拖拽修复分支的改动清单里），所以 Phase A 可以在拖拽修复合入 main 之前并行推进、单独评审、单独合入。
- Phase B 要改的正是拖拽修复改过的那批文件，**必须串行**：先合入拖拽修复（主进程 IPC、preload、DropZone 等就位），Phase B 再在其之上改造页面。

### Phase B 内部的推荐顺序

1. Task 6（发货）→ Task 7（安装）→ Task 8（外协）：三个记录页结构同构，先把一个做透（列宽、勾选、抽屉、上传入口），后两个照着同一套写法推进。
2. Task 9（验收上传工作台）：复用 Task 6 的抽屉与附件只读写法。
3. Task 10（搜索框与计数文字）：与表格无关，可与 Task 6 并行。
4. Task 11（表头统一）：等三个记录页与验收上传页都换完再统一表头，最后做一次视觉收口。
5. Task 12（清理 + 全量回归）：最后做，负责删旧组件与把旧用例迁移完。

### 合并到 main 的注意事项

- 拖拽修复合入 main 后，main 上的相关文件与本计划 `Phase B 步骤里的「当前代码」可能不完全一致（例如 `handleUploadImages` 已经改成直接用 `item.filePath`）。**以合入后的实际文件为准**，本计划里给出的代码块是要写入的目标形态，不是对旧文件的逐字补丁。`
- Phase A 合入 main 时如果与拖拽修复产生同路径冲突，只可能是 `renderer/hooks/` 目录（两边都会新建该目录，但文件名不同：`useColumnWidths.js` vs `useDropImport.js` / `useImageDataUrl.js`）—— **同目录不同文件，git 可自动合并**。
- 每完成一个 Task 单独提交，便于出问题时精确回退。

---

## 验收清单

### 自动（跑全量单测 + 构建）

- [ ] DataTable：表头按列定义渲染；复选框列在最左且表头带全选；colgroup 百分比合计 100%；操作列无拖拽手柄、其余列有。
- [ ] 列宽：拖动相邻列宽守恒；最小 6%；快照存进 `datatable.columns.<tableId>`；缺列 / 多列 / 值非法 / 合计超 100 一律回落默认。
- [ ] 三个记录页：备注列在操作列前一格；发货无数量列、安装有数量列；三页都无附件列。
- [ ] 三个记录页 + 验收上传页：点行打开抽屉；抽屉内无「编辑 / 删除」按钮；抽屉内图片可点开大图预览；附件可单个下载、可勾选打包 zip。
- [ ] 导出：列表勾选后直接调用 `word.generateConfirmation` / `word.generateAcceptance` / `excel.generateOutsourceDetail`，参数不变；未勾选时按钮禁用；三处多选弹窗消失。
- [ ] 上传入口：新增/编辑弹窗里有 DropZone（图片 / 附件各一），抽屉里没有上传入口。
- [ ] 搜索框三处都是 SearchInput 结构（框内放大镜 + 清空按钮）；账号管理与两个报表里不再出现计数文字。
- [ ] 表头：合同清单 / DataTable / 报表三处表头底色同为 `var(--color-surface-muted)`。
- [ ] `npx jest --runInBand` 全绿；`npm run build` 成功。

### 手动（需要用户过一眼）

1. 十个表格逐个看表头是否一致（合同清单 / 发货 / 安装 / 外协 / 三个验收上传 / 发货报表 / 安装报表 / 账号管理）。
2. 拖动列宽 → 关掉应用重开 → 宽度是否还在；复选框列与操作列拖不动。
3. 点行 → 抽屉 → 点蒙版退出 → Esc 退出 → 底部「关闭」按钮退出。
4. 勾选几行 → 导出 → 检查导出的单据就是勾的那几条。
5. **新增/编辑弹窗里拖图片 / 文档进来，确认不卡死**（拖拽修复的共用实现必须仍然生效）。
6. 抽屉里逐个下载附件、勾选后打包下载 zip，确认能拿到文件。
7. 归档项目：操作列的编辑 / 删除消失，抽屉仍可只读查看。

---

## 设计稿 §3 十五条决策 → Task 对照表

| # | §3 决策 | 落在哪个 Task |
|---|---|---|
| 1 | 操作列：文字按钮平铺；发货 = 编辑 / 删除 / 回填快递单，安装与外协 = 编辑 / 删除 | Task 6 §3.5、Task 7 §3.3、Task 8 §3.3 |
| 2 | 详情载体：右侧抽屉 560px / 半透明蒙版 / 单栏 / 底部一个「关闭」/ 点蒙版退出 | Task 4（组件）+ Task 6 §3.7、Task 7 §3.5、Task 8 §3.5、Task 9 §3.5 |
| 3 | 详情内容：只读；图片可预览；附件可单个下载、可勾选打包 zip | Task 4 + Task 6 §3.7、Task 7 §3.5、Task 8 §3.5、Task 9 §3.5 |
| 4 | 查看入口：点单行打开抽屉；操作列不再有「查看」按钮 | Task 6 §3.6、Task 7 §3.4、Task 8 §3.4、Task 9 §3.4 |
| 5 | 新增/编辑仍用居中弹窗；拖拽上传留在编辑弹窗内 | Task 6 §3.11、Task 7 §3.8、Task 8 §3.8（验收上传单本来就自带上传区，Task 9 保留） |
| 6 | 标题行全部以合同清单为标准 | Task 5（.datatable 表头）+ Task 11（报表表头） |
| 7 | 列宽：拖分隔线、百分比、存本地、不双击恢复默认 | Task 1（计算与持久化）+ Task 2（拖拽手柄） |
| 8 | 复选框：每张表左侧一列，表头带全选 | Task 2 `selectable + Task 6/7/8/9` |
| 9 | 导出：列表勾选直接导出，删多选弹窗，外协明细表一并改造 | Task 6 §3.9/3.10、Task 7 §3.6/3.7、Task 8 §3.6/3.7 |
| 10 | 附件列：列表不显示，附件在抽屉里看 | Task 6/7/8/9 的列定义与抽屉附件段 |
| 11 | 数量列：发货记录去掉 | Task 6 §3.5（安装保留，Task 7 §3.3） |
| 12 | 备注列固定放在操作列前一格 | Task 6/7/8/9 的列定义 |
| 13 | 计数文字全删 | Task 10 §3.1 / §3.2 |
| 14 | 搜索框三处统一（放大镜 + 可清空，300px） | Task 3（组件）+ Task 10 §3.1 / §3.2 |
| 15 | 技术路线：抽通用表格组件，所有列表共用 | Task 2 + Task 6/7/8/9 + Task 11 |

### 用户补充的三条硬约束 → 落点

| 硬约束 | 落点 |
|---|---|
| 上传入口搬家是硬约束（新增/编辑弹窗 = 唯一上传入口，抽屉 = 只读） | Global Constraints；Task 6 §3.11 / §3.12、Task 7 §3.8、Task 8 §3.8；验收清单手动第 5、6 条 |
| Phase B 必须复用拖拽修复的共用实现（DropZone / DragDropGuard / useDropImport / useImageDataUrl / imageCache），不新写拖拽、不新造缓存 | Global Constraints；Task 6 §3.1（import 路径）、§3.11（DropZone 用法）、§3.12（直接用 importFiles 的 filePath，不调 file.saveFile） |
| 拖拽修复合入 main 之后 Phase B 才能开工；Phase A 的图片预览直接用 imageCache / useImageDataUrl 现有 API | 每个 Task 顶部的 Phase 与前置条件；Task 6/7/8 的抽屉图片段直接用 RecordThumbnails（拖拽修复分支已改为走 useImageDataUrl） |

---

## 冲突裁决（设计与原始诉求不一致的地方，本计划直接定案）

| # | 冲突 | 裁决 | 理由 |
|---|---|---|---|
| 1 | 设计稿 §3「查看入口」写「点单行打开抽屉；操作列不再有『查看』按钮」，而原始诉求是「取消点单行直接查看，统一通过『查看』」 | **以设计稿为准**：点单行开抽屉，操作列无「查看」按钮 | 设计稿是「已与用户逐项对齐」的最终口径；入口只有一个，列表与操作列不重复 |
| 2 | 设计稿 §3 操作列只列了「编辑 / 删除 / 回填快递单」，但发货操作列原本还有「📋 请购单」 | **保留「📋 请购单」** | 该文案被既有测试钉死；它是导出动作（只读），与「操作列收敛」不冲突 |
| 3 | 设计稿 §4.1 把「合同清单」「发货 / 安装报表」列入 DataTable 改造范围 | **合同清单与两个报表不整体迁移 DataTable**：合同清单只保证表头一致（保留 tfoot 三行小计与被 scenario-3.6 钉死的行内背景）；报表保留 `.matrix-table` 冻结列与被 report-filter-sticky 钉死的内联样式，只统一表头色与搜索框 | 两处都有既有测试钉死的结构与行内样式，整体迁移会连带破坏吸顶与冻结列行为，收益低于风险 |
| 4 | 「计数文字全删」具体删哪些 | 删四类：账号管理「共 N 个平台 · M 个账号」（空态 + 正常态两处）、两个报表的「显示 N / M 项」、两个报表的「导出范围：…」 | 「导出范围：…」与「显示 N / M 项」同属统计计数，一并删；不改「已选 N 条」这类操作状态提示 |
| 5 | 「数量列去掉」是只发货还是三页都去 | **只发货记录去掉**，安装保留 | 设计稿 §3 原文只点名发货记录；安装页的数量（项数 / 件数）是现场对账常用信息 |
| 6 | 用户以为拖拽修复分支已改 global.css | **实际没有**（`git diff --stat 4c6f87f feat/auto-20261212-ffb37544` 不含 global.css） | 表头统一本来就由本轮的 Task 5 + Task 11 负责，结论不变，但实施时不要指望拖拽分支已经铺好样式 |
| 7 | 验收上传页的复选框列驱动什么 | **只做选择状态与全选**，工具栏显示「已选 N 条」；不新增任何 IPC | 验收上传页目前没有批量导出接口，凭空造接口会违反「不改 IPC 通道」 |

---

## 已知缺口（实施完成后仍然存在，不在本轮范围）

- 验收上传页的复选框列没有批量动作入口（无现成接口），只做全选 / 取消全选。
- 三个记录页工具栏上的「打包下载」入口下线后，附件的批量下载只在抽屉内可用；跨行批量下载需要在列表页保留附件勾选列，与「附件列下线」冲突，故本轮不保留。
- 外协详情的「导出Excel」（单条明细）从弹窗搬进抽屉；单条导出入口在操作列之外，抽屉内提供。
- 列宽只存在本地 localStorage，换机器 / 清缓存回到默认，属设计稿预期。

---

## 执行前自查（执行者开工前先过一遍）

- [ ] 当前分支已含拖拽修复（`git log --oneline --all | grep ff b37544` 可见 1625921，且已合入 main）——否则 Phase B 不能开工。
- [ ] `renderer/hooks/useColumnWidths.js` 是**唯一**的列宽实现，没有第二套。
- [ ] `renderer/components/RecordDrawer.jsx` 是**唯一**的详情载体，三个记录页与验收上传页里不再出现 `ShipmentDetailModal` / `InstallationDetailModal` / `OutsourceDetailModal` / `AttachmentViewerModal`。
- [ ] 上传入口只在新增/编辑弹窗里；抽屉里没有任何上传 / 删除入口。
- [ ] 三个多选弹窗（选择发货记录 / 选择安装记录 / 选择外协记录）与对应 state 已删干净。
- [ ] 全量 `npx jest --runInBand` 与 `npm run build` 均通过。
