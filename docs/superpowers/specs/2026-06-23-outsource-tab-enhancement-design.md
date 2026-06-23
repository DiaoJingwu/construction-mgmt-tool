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
- **Excel**: export single order's items; import in entry modal to batch-fill formLines

## Database Migration

```sql
ALTER TABLE outsource_items ADD COLUMN remark TEXT;
ALTER TABLE outsource_orders ADD COLUMN is_settled INTEGER NOT NULL DEFAULT 0;
```

## File Changes

### New Files
| File | Purpose |
|------|---------|
| `renderer/components/OutsourceCard.jsx` | Card component (click → detail modal) |
| `renderer/components/OutsourceDetailModal.jsx` | Detail modal with items, settlement, attachments |

### Modified Files
| File | Changes |
|------|---------|
| `renderer/components/OutsourceTab.jsx` | Refactor to card+modal pattern; Excel import/export; reorder columns + remark; attachment & settlement handlers |
| `src/main/init.sql` | Add `remark` to `outsource_items`, `is_settled` to `outsource_orders` |

## Component Architecture

```
OutsourceTab
├── Toolbar: "记录外协" | "导出汇总"
├── OutsourceCard[] (click → detail)
│   └── Displays: outsourcer, date, total, settled badge
├── Modal (录入弹窗)
│   ├── Form: date, outsourcer, remark
│   ├── Line items table (reordered columns + remark)
│   ├── "从Excel导入" button
│   └── Save/Cancel
└── OutsourceDetailModal (click card)
    ├── Items table (read-only view)
    ├── Settlement toggle
    ├── PDF upload section
    ├── Image gallery + drag-drop
    └── Delete button
```

## Detail Modal Layout

```
┌─────────────────────────────────────────┐
│ 外协详情 · YYYY-MM-DD · outsourcer      │
├─────────────────────────────────────────┤
│ § 费用明细 (N项)                         │
│ [表格: 类别|名称|规格|单位|数量|单价|金额|备注] │
│ [导出Excel]                             │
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

## Data Flow

### loadData
```
outsource_orders (WHERE contract_id)
  → outsource_items (WHERE order_id)
  → attachments (WHERE source_type='outsource' AND source_id)
```

### Save (new record)
```
INSERT outsource_orders → INSERT outsource_items[] (with remark) → refresh
```

### Settlement toggle
```
UPDATE outsource_orders SET is_settled = ? WHERE id = ?
```

### Attachments
```
INSERT attachments (source_type='outsource', source_id, file_type, file_path, original_name)
```

## Testing

Add scenarios to `src/__tests__/`:
- Outsource entry modal: column layout, remark field, Excel import button
- Outsource detail modal: items table, settlement toggle, PDF/image sections
- Outsource card renders with settled badge
- Excel export generates correct columns
