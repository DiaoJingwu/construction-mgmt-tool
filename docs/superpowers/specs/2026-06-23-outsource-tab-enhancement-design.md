# OutsourceTab Enhancement Design

Date: 2026-06-23

## Requirements

1. **Excel import/export** — export single outsource record items; import Excel to populate line items in the entry modal
2. **Column reorder + remark** — reorder 费用明细 columns to match reference Excel (`类别 → 项目名称 → 规格型号 → 单位 → 数量 → 单价 → 金额 → 备注`); add `remark` column
3. **Image & PDF uploads** — follow ShipmentsTab's attachment pattern (detail modal with image gallery + PDF section)
4. **Settlement toggle** — button to mark an outsource order as settled/paid

## Design Decisions

- **Simple toggle for settlement**: `is_settled` boolean, no date tracking
- **Detail modal pattern**: click card → OutsourceDetailModal (following ShipmentDetailModal)
- **Excel**: export single order's items from detail modal; import in entry modal to **append** to existing formLines
- **Settlement is decoupled from PDF**: unlike ShipmentsTab where PDF upload sets `customer_confirmed`, settlement and PDF are independent. This is intentional — settlement is a payment concept, not a delivery confirmation.
- **Order-level remark**: set during entry only; displayed in detail modal header. Not editable after creation (consistent with other tabs).
- **Fix existing bug**: `forEach(async ...)` in current `handleSave` will be corrected to `for...of` (matching ShipmentsTab pattern)

## Database Migration

```sql
ALTER TABLE outsource_items ADD COLUMN remark TEXT;
ALTER TABLE outsource_orders ADD COLUMN is_settled INTEGER NOT NULL DEFAULT 0;
```

Migration must be idempotent: check `PRAGMA table_info` before adding columns. Increment `db_version`.

## File Changes

### New Files
| File | Purpose |
|------|---------|
| `renderer/components/OutsourceCard.jsx` | Card component: props `{ order, summary: {itemCount}, onClick }`. Displays outsourcer, date, total amount, settlement badge. |
| `renderer/components/OutsourceDetailModal.jsx` | Detail modal: items table, settlement toggle, PDF section, image gallery, delete. Props mirror ShipmentDetailModal. |

### Modified Files
| File | Changes |
|------|---------|
| `renderer/components/OutsourceTab.jsx` | Refactor to card+modal pattern; Excel import/export; reorder columns + remark; attachment & settlement handlers; fix `forEach` bug |
| `src/main/init.sql` | Add `remark` to `outsource_items`, `is_settled` to `outsource_orders` |

## Component Architecture

```
OutsourceTab
├── Toolbar: "记录外协" | "导出汇总" (existing stub, out of scope — kept as-is)
├── OutsourceCard[] (click → detail)
│   └── Displays: outsourcer, date, total, settled badge (绿色: 已结算 / 默认: 未结算)
├── Modal (录入弹窗)
│   ├── Form: date, outsourcer, remark (order-level)
│   ├── Line items table (reordered columns + remark)
│   ├── "从Excel导入" button → appends to formLines
│   └── Save/Cancel
└── OutsourceDetailModal (click card)
    ├── Header: 外协详情 · date · outsourcer (order-level remark shown here)
    ├── Items table (read-only view) + "导出Excel"
    ├── Settlement toggle
    ├── PDF upload section
    ├── Image gallery + drag-drop
    └── Delete button (with attachment cleanup)
```

## Detail Modal Layout

```
┌─────────────────────────────────────────┐
│ 外协详情 · YYYY-MM-DD · outsourcer      │
│ 备注: order-level remark                 │
├─────────────────────────────────────────┤
│ § 费用明细 (N项)                 [导出]  │
│ [表格: 类别|名称|规格|单位|数量|单价|金额|备注] │
├─────────────────────────────────────────┤
│ § 结算状态                               │
│ [✓ 已结算] / [确认结算] 按钮             │
├─────────────────────────────────────────┤
│ § 确认单 PDF                             │
│ 上传/查看/删除                           │
├─────────────────────────────────────────┤
│ § 图片库                                 │
│ [缩略图网格] [+ 上传图片] [拖拽区域]      │
├─────────────────────────────────────────┤
│ [关闭]                    [删除外协记录]  │
└─────────────────────────────────────────┘
```

## Excel Format

Columns (matching `上报预算-设备安装与辅材费用明细.xlsx`):
`类别 | 项目名称 | 规格型号 | 单位 | 数量 | 单价 | 金额 | 备注`

Row 1 = header. Data starts from row 2.

### Export Behavior
- Triggered from detail modal "导出Excel" button
- Exports that order's items only (not all orders)
- `金额` column = stored `total_price`
- Filename: `{outsourcer}_{order_date}_外协明细.xlsx`
- Uses `window.api.excel.generateWorkbook` (same as contract export)

### Import Behavior
- Triggered from entry modal "从Excel导入" button
- Reads first sheet, skips header row (row 0)
- **Appends** parsed rows to existing `formLines` (does not replace)
- Maps columns by position: 0=类别, 1=项目名称, 2=规格型号, 3=单位, 4=数量, 5=单价, (6=金额 ignored — recalculated), 7=备注
- Skips rows where column 1 (项目名称) is empty
- Non-numeric quantity/price → treated as 0 (no error popup)
- Shows alert with count of imported rows on success

## Data Flow

### loadData
```
outsource_orders (WHERE contract_id)
  → outsource_items (WHERE order_id)
  → attachments (WHERE source_type='outsource' AND source_id)
```

### Save (new record)
```
INSERT outsource_orders → for...of INSERT outsource_items[] (with remark) → refresh
```
Uses `for...of` (NOT `forEach`) to ensure all items are inserted before refresh.
Error handling: wrap in try/catch with alert, matching ShipmentsTab pattern.

### Settlement toggle
```
UPDATE outsource_orders SET is_settled = ?, updated_at = datetime('now','localtime') WHERE id = ?
```
Updates `updated_at` when toggling settlement.

### Attachments
```
INSERT attachments (source_type='outsource', source_id, file_type, file_path, original_name)
```
source_type = `'outsource'`

### Delete
```
1. Query attachments WHERE source_type='outsource' AND source_id=?
2. For each: window.api.file.deleteFile(path), DELETE FROM attachments WHERE id=?
3. DELETE FROM outsource_orders WHERE id=?
4. Refresh (with try/catch)
```
Files and DB rows must be cleaned up BEFORE deleting the order to avoid orphaned files.

## CSS Changes

Add to `renderer/styles/global.css`:
- `.badge-settled` — green badge for 已结算 (use existing `.badge` base + green background)
- These classes likely already exist; verify and reuse before creating new ones.

## Testing

Add scenarios to `src/__tests__/` covering:
- **Entry modal**: column layout order, remark field per line, Excel import button rendered
- **OutsourceCard**: renders outsourcer/date/amount, settled badge when is_settled=1
- **OutsourceDetailModal**: items table with remark column, settlement toggle, PDF upload, image upload via click, image upload via drag-drop, file open, attachment delete, order delete with attachment cleanup
- **Excel export**: generates correct 8 columns, correct filename convention
- **Excel import**: appends to formLines, skips empty rows, handles non-numeric values gracefully
