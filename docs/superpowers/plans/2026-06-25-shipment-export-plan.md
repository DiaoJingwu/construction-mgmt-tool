# Implementation Plan: 发货记录导出功能

## Dependencies

```
install deps → migration v3 → IPC handlers → preload API
                                            → ContractDetail edit UI
                                            → ShipmentCard button
                                            → ShipmentsTab toolbar + modal
```

---

## Step 1: Install dependencies & create template directory

**Files:** `package.json`, `src/templates/`

1. `npm install adm-zip`
2. Create `src/templates/` directory
3. Copy reference files into `src/templates/`:
   - `请购单模板.xlsx` from `D:\Desktop\新中大-中劲建工+智能建造+G318 沪青平公路\01 请购单\20260624-请购单-中劲建工青浦公路项目.xlsx`
   - `到货确认单模板.docx` from `D:\Desktop\20260615-硬件收货确认单-中劲.docx`
4. Add `extraResources` to `package.json` `build` section

---

## Step 2: Database migration v3

**File:** `src/main/database.js` — add migration block in `runMigrations()`

Before the closing `}` of `runMigrations()`, add:

```js
if (currentVersion < 3) {
  const cols = [
    'contract_no', 'client_name', 'signing_org',
    'delivery_address', 'contact_person', 'our_rep', 'project_overview'
  ];
  for (const col of cols) {
    if (!columnExists('contracts', col)) {
      db.run(`ALTER TABLE contracts ADD COLUMN ${col} TEXT`);
    }
  }
  db.run('INSERT INTO db_version (version) VALUES (3)');
}
```

Also update `src/main/init.sql` to include these columns in the `CREATE TABLE contracts` statement (for new DBs).

---

## Step 3: IPC handlers

**File:** `src/main/ipc-handlers.js`

### 3a. `contract:update`

```js
ipcMain.handle('contract:update', async (_event, { id, fields }) => {
  const keys = Object.keys(fields).filter(k => fields[k] !== undefined);
  if (keys.length === 0) return { changes: 0 };
  const setClauses = keys.map(k => `${k} = ?`);
  const values = keys.map(k => fields[k]);
  return run(`UPDATE contracts SET ${setClauses.join(', ')} WHERE id = ?`, [...values, id]);
});
```

### 3b. `excel:generateRequisition`

See spec §Excel 请购单 (lines 146-195). Implement:
1. `getTemplatePath('请购单模板.xlsx')` + `fs.existsSync` check
2. Query contract + shipment + items
3. Read template, locate data rows via "序号" / "填表人" markers
4. Build new data rows (sorted, filtered, 补: prefix)
5. Adjust merge cell indices for row count delta
6. `XLSX.write` → `dialog.showSaveDialog` → `fs.writeFileSync` → `shell.openPath`

### 3c. `word:generateConfirmation`

See spec §Word 到货确认单 (lines 197-238). Implement:
1. Template existence check
2. Query contract + shipments + items (merge by item_id)
3. `adm-zip` read `word/document.xml`
4. Replace info table text (search labels → fill adjacent empty `<w:t>`)
5. Find 收货清单 table (search "设备名称" → parent `<w:tbl>`)
6. Extract header `<w:tr>`, data-row template `<w:tr>`, 合计 `<w:tr>`
7. Clone data-row for each merged item, `escapeXml()` all values
8. Update 合计 total
9. Replace signature dates with current date
10. Repack zip → `dialog.showSaveDialog` → `fs.writeFileSync` → `shell.openPath`

**Helper function** `getTemplatePath(filename)` lives in ipc-handlers.js (per spec lines 38-48).

**Helper function** `escapeXml(str)` lives in ipc-handlers.js (per spec lines 224-233).

---

## Step 4: Preload API

**File:** `src/main/preload.js`

Add to `contextBridge.exposeInMainWorld('api', { ... })`:

```js
contract: {
  update: (opts) => ipcRenderer.invoke('contract:update', opts),
},
word: {
  generateConfirmation: (opts) => ipcRenderer.invoke('word:generateConfirmation', opts),
},
```

And in the existing `excel:` block, add:
```js
generateRequisition: (opts) => ipcRenderer.invoke('excel:generateRequisition', opts),
```

---

## Step 5: Contract metadata edit UI

**File:** `renderer/pages/ContractDetail.jsx`

1. Add state: `showContractEditModal` (bool), `contractForm` (object with 7 fields)
2. Add toolbar button "编辑合同信息" near the contract title area
3. Render Modal with form fields:
   - `contract_no`, `client_name`, `signing_org`, `contact_person`, `our_rep` → `<input>`
   - `delivery_address`, `project_overview` → `<textarea>`
4. On open: populate `contractForm` from current `contract` state
5. On save: `window.api.contract.update({ id: contractId, fields: contractForm })` → reload contract data
6. Follow existing modal pattern (`.modal-overlay` + `.modal-content`)

---

## Step 6: ShipmentCard — 请购单 button

**File:** `renderer/components/ShipmentCard.jsx`

1. Add `onExportRequisition` prop
2. Add card-actions div below the existing card content:

```jsx
<div
  className="card-actions"
  style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #eee' }}
  onClick={e => e.stopPropagation()}
  onKeyDown={e => e.stopPropagation()}
>
  <button
    className="btn btn-sm"
    onClick={(e) => { e.stopPropagation(); onExportRequisition?.(shipment.id); }}
  >
    📋 请购单
  </button>
</div>
```

---

## Step 7: ShipmentsTab — toolbar button + multi-select modal + callbacks

**File:** `renderer/components/ShipmentsTab.jsx`

### 7a. Toolbar button

In the existing `.toolbar-right` div, add:
```jsx
<button className="btn" onClick={openConfirmExport}>📋 导出到货确认单</button>
```

### 7b. Export callbacks

Add two handler functions:

**`handleExportRequisition(shipmentId)`:**
```js
const result = await window.api.excel.generateRequisition({ contractId, shipmentId });
if (result) await window.api.shell.openPath(result);
```
Wrap in try-catch, alert on error.

**`handleExportConfirmation(selectedIds)`:**
```js
if (selectedIds.length === 0) return;
const result = await window.api.word.generateConfirmation({ contractId, shipmentIds: selectedIds });
if (result) await window.api.shell.openPath(result);
setShowConfirmModal(false);
```
Wrap in try-catch, alert on error.

Pass `handleExportRequisition` as `onExportRequisition` prop to each `<ShipmentCard>`.

### 7c. Multi-select modal state

Add:
- `showConfirmModal` (bool)
- `confirmSelected` (object, keyed by shipment.id)

### 7d. Modal UI

Render when `showConfirmModal` is true. Content:

1. **Header**: "选择发货记录 — 导出到货确认单" + close button
2. **Table**:
   - Header row with "全选" checkbox
   - Rows for each shipment: checkbox, `record_date`, `doc_no` (or `-`), effective item count, total qty, confirmed tag
   - Skip or gray out records with `effectiveCount === 0`
3. **Status bar**: "已选 X 条，共 Y 件设备"
4. **Footer**: Cancel button + "生成确认单" button (disabled when selected total qty === 0)

**有效项数预处理**: On modal open, compute `effectiveCount` for each shipment from `shipmentItems[shipment.id]`.

---

## Step 8: Verify

1. `npm run build` — ensure no compilation errors
2. `npm test` — ensure existing tests pass
3. Manual smoke test:
   - Create/edit contract metadata
   - Export 请购单 from a shipment card → verify xlsx matches template format
   - Select multiple shipments → export 到货确认单 → verify docx matches template format
   - Test edge cases: empty metadata, no items, cancel dialog
