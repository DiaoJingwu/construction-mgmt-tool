# 发货记录与清单项修复 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix 4 issues in 智慧工地项目管理工具 — merge 增补设备 into 新增清单项, make shipment item selector default unchecked, fix card detail display + data sync, enable PDF upload for customer confirmation.

**Architecture:** Renderer (React) + Main (Electron + sql.js). All changes in renderer components + 1 new IPC handler. TDD: write/update test first, run to verify failure, implement, run to verify pass.

**Tech Stack:** React 18, sql.js (not better-sqlite3), xlsx, Jest + @testing-library/react, jsdom.

**Note:** This project is NOT a git repository — skip `git commit` steps. Instead, run `npm test` as the checkpoint between phases.

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `src/main/preload.js` | Modify | Add `shell.openPath` to contextBridge |
| `src/main/ipc-handlers.js` | Modify | Add `shell:openPath` handler using Electron `shell` module |
| `renderer/pages/ContractDetail.jsx` | Modify | Remove 增补设备 button; update Excel export (add 增补 col) + import (read row[10]) |
| `renderer/components/ShipmentsTab.jsx` | Modify | Fix handleSave fire-and-forget; rework item selector; render card as table; PDF upload + cleanup |
| `src/__tests__/ShipmentsTab.test.jsx` | Modify | Update mocks for new state + tests for selector/PDF/card |
| `src/__tests__/ContractDetail.test.jsx` | Modify | Test for removed button; new Excel column assertions |
| `jest-setup.js` | Modify | Add `shell.openPath` mock |

**Test command:** `npm test -- --testPathPattern=<pattern>` for targeted runs.
**Full suite:** `npm test`

---

## Task 1: Add shell:openPath IPC bridge

**Files:**
- Modify: `src/main/preload.js:18-21` (add `shell` namespace)
- Modify: `src/main/ipc-handlers.js:1` (require shell) + add handler at end
- Modify: `jest-setup.js:24-28` (add shell mock)

- [ ] **Step 1: Update jest-setup.js mock**

Add to `window.api` after `excel:` block:

```js
  shell: {
    openPath: jest.fn(),
  },
```

- [ ] **Step 2: Run test suite to verify mock addition doesn't break existing tests**

Run: `npm test`
Expected: All existing tests still pass.

- [ ] **Step 3: Update preload.js to expose shell.openPath**

In `src/main/preload.js`, add after the `excel:` block:

```js
  shell: {
    openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
  },
```

- [ ] **Step 4: Update ipc-handlers.js to register shell:openPath handler**

Add at the top with other requires:

```js
const { shell } = require('electron');
```

Add inside `registerIpcHandlers()`, after the `excel:parseWorkbook` handler:

```js
  ipcMain.handle('shell:openPath', (_event, filePath) => {
    return shell.openPath(filePath);
  });
```

- [ ] **Step 5: Run full test suite**

Run: `npm test`
Expected: All tests pass. (No behavior change, just adds new IPC channel.)

- [ ] **Step 6: Verify build succeeds**

Run: `npm run build`
Expected: Build succeeds with no errors.

**Checkpoint:** Tasks 1 complete. Foundation for PDF upload ready.

---

## Task 2: Excel template — add 「增补」 column + remove 增补设备 button

**Files:**
- Modify: `renderer/pages/ContractDetail.jsx:179-201` (handleExportItems)
- Modify: `renderer/pages/ContractDetail.jsx:203-255` (handleImportItems)
- Modify: `renderer/pages/ContractDetail.jsx:332-346` (toolbar buttons)

- [ ] **Step 1: Update ContractDetail.test.jsx mock to support 12-column export**

Open `src/__tests__/ContractDetail.test.jsx` and verify the export mock can handle 12 rows. If the test asserts on column count, update the assertion.

- [ ] **Step 2: Write failing test for new export column structure**

In `src/__tests__/ContractDetail.test.jsx`, add test:

```js
test('export 包含「增补」列在第 11 位', async () => {
  // arrange: contract with 1 supplement item + 1 regular item
  window.api.excel.generateWorkbook.mockClear();
  // ... setup mock to return contract + items
  
  // find export button
  fireEvent.click(screen.getByRole('button', { name: '导出Excel' }));
  
  await waitFor(() => {
    expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
  });
  
  const callArgs = window.api.excel.generateWorkbook.mock.calls[0][0];
  const header = callArgs.sheets[0].rows[0];
  expect(header).toContain('增补');
  expect(header.indexOf('增补')).toBe(10); // 0-indexed: position 11
  expect(header.indexOf('备注')).toBe(11);
  // Verify NO "补:" prefix in any column for regular items
  const dataRow = callArgs.sheets[0].rows[1];
  expect(dataRow[1]).not.toMatch(/^补:/); // 系统分类 should not have prefix
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ContractDetail`
Expected: FAIL — old export only has 11 columns, no 增补 column.

- [ ] **Step 4: Update handleExportItems in ContractDetail.jsx**

Replace lines 179-201 with:

```js
  const handleExportItems = async () => {
    try {
      const rows = [
        ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
        ...items.map((item, idx) => [
          item.sort_order || idx + 1,
          item.category || '',
          item.name, item.spec || '', item.unit || '',
          item.quantity, item.unit_price, item.total_price,
          shippedMap[item.id] || 0, installedMap[item.id] || 0,
          item.is_supplement ? '是' : '',
          item.remark || '',
        ]),
      ];
      const savedPath = await window.api.excel.generateWorkbook({
        sheets: [{ name: '合同清单', rows, widths: [
          { wch: 6 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 6 },
          { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 8 },
          { wch: 8 }, { wch: 20 }
        ] }],
        defaultName: `${contract.name}_合同清单.xlsx`,
      });
      if (savedPath) alert('已导出: ' + savedPath);
    } catch (e) {
      alert('导出失败: ' + (e.message || e));
    }
  };
```

- [ ] **Step 5: Run test to verify export test passes**

Run: `npm test -- --testPathPattern=ContractDetail -t "导出"`
Expected: PASS

- [ ] **Step 6: Write failing test for new import logic (reads row[10])**

In `src/__tests__/ContractDetail.test.jsx`, add test:

```js
test('导入 Excel 时 row[10]="是" 识别为增补设备', async () => {
  window.api.dialog.selectExcel.mockResolvedValue('C:/test.xlsx');
  window.api.excel.parseWorkbook.mockResolvedValue([
    ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
    ['1', '暖通', '风机盘管', 'FP-204', '台', '10', '800', '8000', '0', '0', '是', '补单'],
    ['2', '监控', '枪机', 'DS-2CD', '台', '5', '300', '1500', '0', '0', '', ''],
  ]);
  
  fireEvent.click(screen.getByRole('button', { name: '导入Excel' }));
  
  await waitFor(() => {
    const inserts = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO contract_items')
    );
    expect(inserts.length).toBe(2);
  });
  
  const inserts = window.api.db.run.mock.calls.filter(([sql]) =>
    sql.includes('INSERT INTO contract_items')
  );
  expect(inserts[0][1][9]).toBe(1);   // 第一个 item 是增补
  expect(inserts[1][1][9]).toBe(0);   // 第二个 item 不是增补
});
```

- [ ] **Step 7: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ContractDetail -t "导入"`
Expected: FAIL — old import reads category with 补: prefix, not row[10].

- [ ] **Step 8: Update handleImportItems in ContractDetail.jsx**

Replace lines 203-255 with:

```js
  const handleImportItems = async () => {
    try {
      const filePath = await window.api.dialog.selectExcel();
      if (!filePath) return;

      const rows = await window.api.excel.parseWorkbook(filePath);

      if (rows.length < 2) {
        alert('Excel文件为空或格式不正确');
        return;
      }

      const toInsert = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || !row[2]) continue;
        const name = String(row[2] || '').trim();
        if (!name) continue;
        const supplementRaw = String(row[10] || '').trim().toLowerCase();
        toInsert.push({
          category: String(row[1] || '').trim(),
          name,
          spec: String(row[3] || ''),
          unit: String(row[4] || ''),
          quantity: Number(row[5]) || 0,
          unit_price: Number(row[6]) || 0,
          remark: String(row[11] || ''),
          isSupplement: /^(是|yes|1|true)$/i.test(supplementRaw) ? 1 : 0,
        });
      }

      if (toInsert.length === 0) {
        alert('没有找到有效数据');
        return;
      }

      for (let i = 0; i < toInsert.length; i++) {
        const item = toInsert[i];
        await window.api.db.run(
          `INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [contractId, items.length + i + 1, item.category, item.name, item.spec, item.unit,
           item.quantity, item.unit_price, item.quantity * item.unit_price, item.isSupplement, item.remark]
        );
      }

      await recalcContractAmount();
      loadData();
      alert(`成功导入 ${toInsert.length} 项设备`);
    } catch (e) {
      alert('导入失败: ' + (e.message || e));
    }
  };
```

- [ ] **Step 9: Run test to verify import test passes**

Run: `npm test -- --testPathPattern=ContractDetail -t "导入"`
Expected: PASS

- [ ] **Step 10: Write failing test for removed 增补设备 button**

In `src/__tests__/ContractDetail.test.jsx`, add test:

```js
test('工具栏不再有「增补设备」按钮', async () => {
  renderContractDetail();
  await screen.findByText('暖通项目测试');
  expect(screen.queryByRole('button', { name: '增补设备' })).toBeNull();
});
```

- [ ] **Step 11: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ContractDetail -t "增补设备按钮"`
Expected: FAIL — old button exists.

- [ ] **Step 12: Remove the 增补设备 button from toolbar**

In `renderer/pages/ContractDetail.jsx` line 337, delete:

```jsx
            <button className="btn" onClick={() => openNewItemModal(true)}>增补设备</button>
```

(The `openNewItemModal(true)` call site is removed with the button. The function still exists for default `false`.)

- [ ] **Step 13: Run test to verify button removal**

Run: `npm test -- --testPathPattern=ContractDetail -t "增补设备"`
Expected: PASS

- [ ] **Step 14: Run full ContractDetail test suite**

Run: `npm test -- --testPathPattern=ContractDetail`
Expected: All tests pass.

**Checkpoint:** Excel template + button changes complete.

---

## Task 3: ShipmentsTab — Fix handleSave fire-and-forget bug

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx:40-62` (handleSave)
- Modify: `src/__tests__/ShipmentsTab.test.jsx` (add regression test)

- [ ] **Step 1: Write failing test that verifies shipment_items inserted BEFORE reload**

Add to `src/__tests__/ShipmentsTab.test.jsx`:

```js
test('handleSave 等所有 shipment_items 插入后才调用 loadData (regression: 不再 fire-and-forget)', async () => {
  // Track call order
  const callOrder = [];
  window.api.db.run.mockImplementation((sql, params) => {
    callOrder.push(sql);
    if (sql.includes('INSERT INTO shipments')) return { changes: 1, lastInsertRowid: 100 };
    if (sql.includes('INSERT INTO shipment_items')) return { changes: 1, lastInsertRowid: 101 };
    return { changes: 1, lastInsertRowid: 1 };
  });
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return [];
    if (sql.includes('FROM shipment_items si')) return [];
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录发货/));
  fireEvent.click(screen.getByText(/从合同清单选择/));
  
  // Manually check first item
  const checkboxes = await screen.findAllByRole('checkbox');
  fireEvent.click(checkboxes[0]);
  
  // Set quantity
  const qtyInputs = document.querySelectorAll('.modal-content input[type="number"]');
  fireEvent.change(qtyInputs[0], { target: { value: '5' } });
  
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  
  await waitFor(() => {
    // shipment_items insert must complete before re-querying
    const insertIdx = callOrder.findIndex(s => s.includes('INSERT INTO shipment_items'));
    const selectAfterInsert = callOrder.findIndex((s, i) => 
      i > insertIdx && s.includes('SELECT * FROM shipments WHERE')
    );
    expect(selectAfterInsert).toBeGreaterThan(insertIdx);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "fire-and-forget"`
Expected: FAIL — old code calls `loadData()` inside forEach async without awaiting.

- [ ] **Step 3: Fix handleSave in ShipmentsTab.jsx**

Replace lines 40-62 with:

```js
  const handleSave = async () => {
    if (!formDate) return;
    const validLines = formLines.filter(l => l.item_id && l.quantity > 0);
    if (validLines.length === 0) return;

    const result = await window.api.db.run(
      'INSERT INTO shipments (contract_id, record_date, doc_no, customer_confirmed) VALUES (?, ?, ?, ?)',
      [contractId, formDate, formDocNo, formConfirmed ? 1 : 0]
    );
    const shipmentId = result.lastInsertRowid;

    // for...of with await — waits for ALL inserts to complete before reloading
    for (const line of validLines) {
      await window.api.db.run(
        'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
        [shipmentId, line.item_id, line.quantity]
      );
    }

    setShowModal(false);
    resetForm();
    await loadData();
    if (onDataChange) onDataChange();
  };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "fire-and-forget"`
Expected: PASS

- [ ] **Step 5: Run existing regression test (cards render items)**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "卡片"`
Expected: Existing test "Bug D regression" still passes (it was passing because of how tests mock, but now real behavior also works).

- [ ] **Step 6: Run full ShipmentsTab suite**

Run: `npm test -- --testPathPattern=ShipmentsTab`
Expected: All tests pass.

**Checkpoint:** Root cause of issue 3 fixed.

---

## Task 4: ShipmentsTab — Rework item selector (default unchecked)

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx:11-12` (state)
- Modify: `renderer/components/ShipmentsTab.jsx:83-102` (openSelectItems)
- Modify: `renderer/components/ShipmentsTab.jsx:255-301` (renderItemSelector)
- Modify: `src/__tests__/ShipmentsTab.test.jsx` (selector tests)

- [ ] **Step 1: Add new state for availableItems + selectedMap**

In `renderer/components/ShipmentsTab.jsx`, after line 11 (after `showSelectItems` state), add:

```jsx
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});
```

- [ ] **Step 2: Write failing test for selector default unchecked**

In `src/__tests__/ShipmentsTab.test.jsx`, add:

```js
test('打开「从合同清单选择」后所有 checkbox 默认未勾选', async () => {
  // setup mock returning items
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments')) return [];
    if (sql.includes('FROM shipment_items')) return [];
    if (sql.includes('SUM(si.quantity')) return [{ total: 0 }];
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录发货/));
  fireEvent.click(screen.getByText(/从合同清单选择/));
  
  // Modal should be visible
  await screen.findByText('选择合同清单项');
  
  const modal = document.querySelector('.modal-content');
  const checkboxes = modal.querySelectorAll('input[type="checkbox"]');
  checkboxes.forEach(cb => expect(cb.checked).toBe(false));
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "默认未勾选"`
Expected: FAIL — old code pre-fills formLines, all items checked.

- [ ] **Step 4: Rewrite openSelectItems**

Replace lines 83-102 with:

```js
  const openSelectItems = async () => {
    const shippedMap = {};
    (await window.api.db.query(
      `SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si
       JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ? GROUP BY si.item_id`,
      [contractId]
    )).forEach(r => { shippedMap[r.item_id] = r.total; });

    const available = items.map(item => ({
      item_id: item.id,
      name: item.name,
      spec: item.spec,
      unit: item.unit,
      contract_qty: item.quantity,
      shipped: shippedMap[item.id] || 0,
    }));

    setAvailableItems(available);
    setSelectedMap({});
    setShowSelectItems(true);
  };
```

- [ ] **Step 5: Rewrite renderItemSelector**

Replace lines 255-301 with:

```jsx
  function renderItemSelector() {
    const handleCheck = (itemId, checked) => {
      setSelectedMap(prev => ({ ...prev, [itemId]: checked }));
    };

    const handleConfirm = () => {
      // Copy checked items from availableItems to formLines (preserve existing)
      const newLines = availableItems
        .filter(a => selectedMap[a.item_id])
        .map(a => ({
          item_id: a.item_id,
          name: a.name,
          spec: a.spec,
          unit: a.unit,
          contract_qty: a.contract_qty,
          shipped: a.shipped,
          quantity: 0,
        }));
      setFormLines(prev => {
        const existingIds = new Set(prev.map(l => l.item_id));
        const merged = [...prev];
        newLines.forEach(line => {
          if (!existingIds.has(line.item_id)) merged.push(line);
        });
        return merged;
      });
      setSelectedMap({});
      setShowSelectItems(false);
    };

    return (
      <div className="modal-overlay" onClick={() => { setSelectedMap({}); setShowSelectItems(false); }}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
          <div className="modal-header">
            <span>选择合同清单项</span>
            <button className="btn btn-sm" onClick={() => { setSelectedMap({}); setShowSelectItems(false); }}>✕</button>
          </div>
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>选择</th>
                <th>设备名称</th>
                <th>规格</th>
                <th>单位</th>
                <th style={{ textAlign: 'right' }}>合同量</th>
                <th style={{ textAlign: 'right' }}>已发货</th>
              </tr>
            </thead>
            <tbody>
              {availableItems.map(item => (
                <tr key={item.item_id}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={!!selectedMap[item.item_id]}
                      style={{ width: 'auto' }}
                      onChange={e => handleCheck(item.item_id, e.target.checked)} />
                  </td>
                  <td>{item.name}</td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td>{item.unit}</td>
                  <td style={{ textAlign: 'right' }}>{item.contract_qty}</td>
                  <td style={{ textAlign: 'right' }}>{item.shipped}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ textAlign: 'right', marginTop: 12 }}>
            <button className="btn btn-primary" onClick={handleConfirm}>确定</button>
          </div>
        </div>
      </div>
    );
  }
```

- [ ] **Step 6: Run test to verify default unchecked passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "默认未勾选"`
Expected: PASS

- [ ] **Step 7: Write test for "勾选后确定" workflow**

Add to `src/__tests__/ShipmentsTab.test.jsx`:

```js
test('勾选 2 项后点击「确定」，formLines 包含这 2 项且 quantity=0', async () => {
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments')) return [];
    if (sql.includes('FROM shipment_items')) return [];
    if (sql.includes('SUM(si.quantity')) return [{ total: 0 }];
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录发货/));
  fireEvent.click(screen.getByText(/从合同清单选择/));
  
  const modal = await screen.findByText('选择合同清单项');
  const modalRoot = modal.closest('.modal-content');
  const checkboxes = modalRoot.querySelectorAll('input[type="checkbox"]');
  fireEvent.click(checkboxes[0]);
  fireEvent.click(checkboxes[1]);
  
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  
  // Modal closes; form modal now shows the table
  await waitFor(() => {
    expect(screen.queryByText('选择合同清单项')).toBeNull();
  });
  
  // Find the form modal with quantity inputs (should be 2: one per selected item)
  const qtyInputs = document.querySelectorAll('.modal-content input[type="number"]');
  expect(qtyInputs.length).toBe(2);
  qtyInputs.forEach(input => expect(input.value).toBe(''));
});
```

- [ ] **Step 8: Run test to verify it passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "勾选 2 项"`
Expected: PASS

- [ ] **Step 9: Run full ShipmentsTab suite**

Run: `npm test -- --testPathPattern=ShipmentsTab`
Expected: All tests pass.

**Checkpoint:** Issue 2 (selector default) fixed.

---

## Task 5: ShipmentsTab — Render card as table with cumulative column

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx:19-36` (loadData — extend SQL)
- Modify: `renderer/components/ShipmentsTab.jsx:128-163` (card render)

- [ ] **Step 1: Write failing test for new card structure**

In `src/__tests__/ShipmentsTab.test.jsx`, add:

```js
test('发货卡片以表格展示明细，包含合同量、累计已发、本次 3 列', async () => {
  const mockShipmentItems = {
    1: [{ id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5 }],
  };
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments.filter(s => s.customer_confirmed === 1);
    if (sql.includes('FROM shipment_items si')) {
      const sid = params?.[0];
      return mockShipmentItems[sid] || [];
    }
    if (sql.includes('attachments')) return [];
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByText('2026-01-15');
  
  await waitFor(() => {
    expect(screen.getByText('累计已发')).toBeInTheDocument();
  });
  expect(screen.getByText('合同量')).toBeInTheDocument();
  expect(screen.getByText('本次')).toBeInTheDocument();
  // Verify cumulative value renders
  expect(screen.getByText('5')).toBeInTheDocument();  // quantity / cumulative
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "累计已发"`
Expected: FAIL — old card uses inline text, no table columns.

- [ ] **Step 3: Extend loadData SQL to include contract_qty + cumulative**

In `renderer/components/ShipmentsTab.jsx`, replace lines 26-35 with:

```jsx
    const itemsMap = {};
    for (const s of data) {
      const rows = await window.api.db.query(
        `SELECT si.*, ci.name, ci.spec, ci.unit, ci.quantity as contract_qty,
                (SELECT SUM(si2.quantity) FROM shipment_items si2
                 JOIN shipments s2 ON si2.shipment_id = s2.id
                 WHERE s2.contract_id = s.contract_id AND si2.item_id = si.item_id) as cumulative
         FROM shipment_items si
         JOIN shipments s ON si.shipment_id = s.id
         JOIN contract_items ci ON si.item_id = ci.id
         WHERE si.shipment_id = ?`, [s.id]
      );
      itemsMap[s.id] = rows;
    }
    setShipmentItems(itemsMap);
```

- [ ] **Step 4: Update card render to use table**

Replace lines 128-163 (the `shipments.map(s => ...)` block) with:

```jsx
      {shipments.map(s => {
        const sItems = shipmentItems[s.id] || [];
        return (
          <div key={s.id} className="card" style={{ position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  {s.record_date}
                  {s.doc_no && <span style={{ color: '#888', fontWeight: 400, marginLeft: 8 }}>{s.doc_no}</span>}
                </div>
                {sItems.length > 0 && (
                  <table style={{ fontSize: 12, width: '100%', marginTop: 6, marginBottom: 4 }}>
                    <thead>
                      <tr style={{ background: '#f5f5f5' }}>
                        <th style={{ textAlign: 'left', padding: '2px 4px' }}>设备</th>
                        <th style={{ padding: '2px 4px' }}>规格</th>
                        <th style={{ textAlign: 'right', padding: '2px 4px' }}>合同量</th>
                        <th style={{ textAlign: 'right', padding: '2px 4px' }}>累计已发</th>
                        <th style={{ textAlign: 'right', padding: '2px 4px' }}>本次</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sItems.map(si => (
                        <tr key={si.id}>
                          <td style={{ padding: '2px 4px' }}>{si.name}</td>
                          <td style={{ color: '#888', padding: '2px 4px' }}>{si.spec}</td>
                          <td style={{ textAlign: 'right', padding: '2px 4px' }}>{si.contract_qty || '-'}</td>
                          <td style={{ textAlign: 'right', padding: '2px 4px' }}>{si.cumulative || '-'}</td>
                          <td style={{ textAlign: 'right', padding: '2px 4px', fontWeight: 600 }}>{si.quantity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, marginLeft: 8 }}>
                {s.customer_confirmed ? (
                  <span className="tag tag-green">已确认</span>
                ) : (
                  <span className="tag tag-yellow">待确认</span>
                )}
              </div>
            </div>
            <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
              {!s.customer_confirmed && (
                <button className="btn btn-sm" style={{ background: '#fff3e0', borderColor: '#ff9800', color: '#e65100' }}
                  onClick={() => handleConfirm(s.id)}>
                  📋 客户确认并上传PDF
                </button>
              )}
              <button className="btn btn-sm" onClick={() => handleDelete(s.id)}>删除</button>
            </div>
          </div>
        );
      })}
```

- [ ] **Step 5: Run test to verify card table test passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "累计已发"`
Expected: PASS

- [ ] **Step 6: Run full ShipmentsTab + InstallationsTab suite**

Run: `npm test -- --testPathPattern="(Shipments|Installations)"`
Expected: All tests pass — installation cross-reference works because handleSave no longer races.

**Checkpoint:** Issue 3 (card display + data sync) fully fixed.

---

## Task 6: ShipmentsTab — Load attachments in loadData

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx:8` (add state)
- Modify: `renderer/components/ShipmentsTab.jsx:35-36` (extend loadData)

- [ ] **Step 1: Add attachmentsMap state**

In `renderer/components/ShipmentsTab.jsx`, after line 9 (`shipmentItems`), add:

```jsx
  const [attachmentsMap, setAttachments] = useState({});
```

- [ ] **Step 2: Extend loadData to query attachments**

After the `setShipmentItems(itemsMap);` line (line 35), add:

```jsx
    const attachmentsMap = {};
    for (const s of data) {
      const atts = await window.api.db.query(
        `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
        [s.id]
      );
      attachmentsMap[s.id] = atts;
    }
    setAttachments(attachmentsMap);
```

- [ ] **Step 3: Run full ShipmentsTab suite**

Run: `npm test -- --testPathPattern=ShipmentsTab`
Expected: All tests pass — no behavior change, just adds attachment data.

- [ ] **Step 4: Verify loadData mock returns empty array for attachment queries**

The existing test mock `if (sql.includes('attachments')) return [];` handles this. No mock change needed.

**Checkpoint:** Attachment loading ready (no UI yet).

---

## Task 7: ShipmentsTab — handleConfirm with PDF upload + cleanup on failure

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx:71-74` (handleConfirm rewrite)
- Modify: `src/__tests__/ShipmentsTab.test.jsx` (PDF upload test)

- [ ] **Step 1: Write failing test for PDF upload flow**

In `src/__tests__/ShipmentsTab.test.jsx`, add:

```js
test('handleConfirm 流程：selectFiles → saveFile → attachment insert → customer_confirmed update', async () => {
  window.api.file.selectFiles.mockResolvedValue(['C:\\fake\\confirm.pdf']);
  window.api.file.saveFile.mockResolvedValue('C:\\Users\\Test\\AppData\\files\\uuid.pdf');
  window.api.db.run.mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) {
      return [{ id: 1, contract_id: 1, record_date: '2026-01-15', doc_no: '', customer_confirmed: 0 }];
    }
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByText(/客户确认并上传PDF/);
  
  fireEvent.click(screen.getByText(/客户确认并上传PDF/));
  
  await waitFor(() => {
    expect(window.api.file.selectFiles).toHaveBeenCalledWith('pdf');
    expect(window.api.file.saveFile).toHaveBeenCalledWith('C:\\fake\\confirm.pdf');
  });
  
  // Verify attachment insert
  const insertAttCalls = window.api.db.run.mock.calls.filter(([sql]) =>
    sql.includes('INSERT INTO attachments')
  );
  expect(insertAttCalls.length).toBeGreaterThan(0);
  expect(insertAttCalls[0][1]).toEqual(expect.arrayContaining([
    'shipment', 1, 'pdf', 'C:\\Users\\Test\\AppData\\files\\uuid.pdf', 'confirm.pdf'
  ]));
  
  // Verify customer_confirmed update
  const updateCalls = window.api.db.run.mock.calls.filter(([sql]) =>
    sql.includes('UPDATE shipments SET customer_confirmed = 1')
  );
  expect(updateCalls.length).toBeGreaterThan(0);
  expect(updateCalls[0][1]).toEqual([1]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "PDF"`
Expected: FAIL — old handleConfirm doesn't call selectFiles/saveFile.

- [ ] **Step 3: Rewrite handleConfirm**

In `renderer/components/ShipmentsTab.jsx`, replace lines 71-74 with:

```jsx
  const handleConfirm = async (shipmentId) => {
    const files = await window.api.file.selectFiles('pdf');
    if (!files || files.length === 0) return;

    const src = files[0];
    const originalName = src.split(/[\\/]/).pop();

    let dest = null;
    try {
      dest = await window.api.file.saveFile(src);
      await window.api.db.run(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES (?, ?, 'pdf', ?, ?)`,
        ['shipment', shipmentId, dest, originalName]
      );
      await window.api.db.run(
        'UPDATE shipments SET customer_confirmed = 1 WHERE id = ?',
        [shipmentId]
      );
      loadData();
    } catch (e) {
      // Cleanup on failure to avoid orphan files / partial state
      if (dest) {
        try { await window.api.file.deleteFile(dest); } catch {}
      }
      try {
        await window.api.db.run(
          `DELETE FROM attachments WHERE source_type = 'shipment' AND source_id = ? AND file_path = ?`,
          [shipmentId, dest]
        );
      } catch {}
      alert('上传失败: ' + (e.message || e));
    }
  };
```

- [ ] **Step 4: Run test to verify PDF upload test passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "PDF"`
Expected: PASS

- [ ] **Step 5: Write failing test for user-cancelled PDF selection**

Add to `src/__tests__/ShipmentsTab.test.jsx`:

```js
test('用户取消 PDF 选择时不报错，customer_confirmed 不变', async () => {
  window.api.file.selectFiles.mockResolvedValue([]);  // empty array = cancel
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByText(/客户确认并上传PDF/);
  
  fireEvent.click(screen.getByText(/客户确认并上传PDF/));
  
  await waitFor(() => {
    expect(window.api.file.selectFiles).toHaveBeenCalled();
  });
  
  // No attachment insert, no update
  const insertAttCalls = window.api.db.run.mock.calls.filter(([sql]) =>
    sql.includes('INSERT INTO attachments')
  );
  expect(insertAttCalls.length).toBe(0);
  
  const updateCalls = window.api.db.run.mock.calls.filter(([sql]) =>
    sql.includes('UPDATE shipments SET customer_confirmed')
  );
  expect(updateCalls.length).toBe(0);
});
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "取消 PDF"`
Expected: PASS

- [ ] **Step 7: Run full ShipmentsTab suite**

Run: `npm test -- --testPathPattern=ShipmentsTab`
Expected: All tests pass.

**Checkpoint:** Issue 4 PDF upload flow implemented.

---

## Task 8: ShipmentsTab — Card displays attachment link

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx:148-152` (card footer buttons)

- [ ] **Step 1: Write failing test for attachment link**

In `src/__tests__/ShipmentsTab.test.jsx`, add:

```js
test('已确认且有附件的发货卡片显示「📎 查看确认单」按钮', async () => {
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) {
      return [{ id: 1, contract_id: 1, record_date: '2026-01-15', doc_no: '', customer_confirmed: 1 }];
    }
    if (sql.includes('FROM attachments')) {
      return [{ id: 1, source_type: 'shipment', source_id: 1, file_type: 'pdf',
               file_path: 'C:\\fake\\uuid.pdf', original_name: 'confirm.pdf' }];
    }
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  
  const link = await screen.findByText(/查看确认单/);
  expect(link).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "查看确认单"`
Expected: FAIL — old card has no attachment button.

- [ ] **Step 3: Add attachment link button to card**

In `renderer/components/ShipmentsTab.jsx`, replace lines 148-152 (the `<div style={{ marginTop: 8 ... }}>` block) with:

```jsx
            <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
              {!s.customer_confirmed && (
                <button className="btn btn-sm" style={{ background: '#fff3e0', borderColor: '#ff9800', color: '#e65100' }}
                  onClick={() => handleConfirm(s.id)}>
                  📋 客户确认并上传PDF
                </button>
              )}
              {s.customer_confirmed && attachmentsMap[s.id]?.length > 0 && (
                <button className="btn btn-sm" onClick={async () => {
                  const err = await window.api.shell.openPath(attachmentsMap[s.id][0].file_path);
                  if (err) alert('打开失败: ' + err);
                }}>
                  📎 查看确认单 ({attachmentsMap[s.id][0].original_name})
                </button>
              )}
              <button className="btn btn-sm" onClick={() => handleDelete(s.id)}>删除</button>
            </div>
```

- [ ] **Step 4: Run test to verify attachment link passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "查看确认单"`
Expected: PASS

- [ ] **Step 5: Write test for clicking link opens PDF via shell**

Add to `src/__tests__/ShipmentsTab.test.jsx`:

```js
test('点击「查看确认单」调用 shell.openPath', async () => {
  window.api.shell.openPath.mockResolvedValue('');
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) {
      return [{ id: 1, contract_id: 1, record_date: '2026-01-15', doc_no: '', customer_confirmed: 1 }];
    }
    if (sql.includes('FROM attachments')) {
      return [{ id: 1, source_type: 'shipment', source_id: 1, file_type: 'pdf',
               file_path: 'C:\\fake\\uuid.pdf', original_name: 'confirm.pdf' }];
    }
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  const link = await screen.findByText(/查看确认单/);
  fireEvent.click(link);
  
  await waitFor(() => {
    expect(window.api.shell.openPath).toHaveBeenCalledWith('C:\\fake\\uuid.pdf');
  });
});
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "shell.openPath"`
Expected: PASS

- [ ] **Step 7: Run full ShipmentsTab suite**

Run: `npm test -- --testPathPattern=ShipmentsTab`
Expected: All tests pass.

**Checkpoint:** Issue 4 attachment display complete.

---

## Task 9: ShipmentsTab — handleDelete cleans up attachments

**Files:**
- Modify: `renderer/components/ShipmentsTab.jsx:76-81` (handleDelete)
- Modify: `src/__tests__/ShipmentsTab.test.jsx` (delete cleanup test)

- [ ] **Step 1: Write failing test for delete cleanup**

In `src/__tests__/ShipmentsTab.test.jsx`, add:

```js
test('删除发货记录时，附件文件 + attachment 记录一并清理', async () => {
  window.confirm.mockReturnValue(true);
  window.api.file.deleteFile.mockResolvedValue(true);
  
  const attachments = [
    { id: 10, source_type: 'shipment', source_id: 1, file_type: 'pdf',
      file_path: 'C:\\fake\\uuid1.pdf', original_name: 'confirm1.pdf' }
  ];
  
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) {
      return [{ id: 1, contract_id: 1, record_date: '2026-01-15', doc_no: '', customer_confirmed: 1 }];
    }
    if (sql.includes('FROM attachments')) {
      return params?.[1] === 1 ? attachments : [];  // shipment_id = 1
    }
    return [];
  });
  
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByText(/删除/);
  
  fireEvent.click(screen.getByText(/删除/));
  
  await waitFor(() => {
    expect(window.api.file.deleteFile).toHaveBeenCalledWith('C:\\fake\\uuid1.pdf');
  });
  
  const deleteAttCalls = window.api.db.run.mock.calls.filter(([sql]) =>
    sql.includes('DELETE FROM attachments')
  );
  expect(deleteAttCalls.length).toBeGreaterThan(0);
  expect(deleteAttCalls[0][1]).toEqual([10]);  // attachment id
  
  // Verify shipment itself is also deleted (cascade removes shipment_items)
  const deleteShipmentCalls = window.api.db.run.mock.calls.filter(([sql]) =>
    sql.includes('DELETE FROM shipments')
  );
  expect(deleteShipmentCalls.length).toBeGreaterThan(0);
  expect(deleteShipmentCalls[0][1]).toEqual([1]);  // shipment id
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "清理附件"`
Expected: FAIL — old handleDelete doesn't query attachments.

- [ ] **Step 3: Rewrite handleDelete**

In `renderer/components/ShipmentsTab.jsx`, replace lines 76-81 with:

```jsx
  const handleDelete = async (shipmentId) => {
    if (!window.confirm('确定删除此发货记录？已上传的客户确认单 PDF 将一并删除。')) return;

    // 1. Query attachments for this shipment, delete file + record
    const atts = await window.api.db.query(
      `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
      [shipmentId]
    );
    for (const att of atts) {
      await window.api.file.deleteFile(att.file_path);
      await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
    }

    // 2. Delete shipment (FK cascade removes shipment_items)
    await window.api.db.run('DELETE FROM shipments WHERE id = ?', [shipmentId]);

    loadData();
    if (onDataChange) onDataChange();
  };
```

- [ ] **Step 4: Run test to verify delete cleanup passes**

Run: `npm test -- --testPathPattern=ShipmentsTab -t "清理附件"`
Expected: PASS

- [ ] **Step 5: Run full ShipmentsTab suite**

Run: `npm test -- --testPathPattern=ShipmentsTab`
Expected: All tests pass.

**Checkpoint:** Issue 4 fully complete.

---

## Task 10: Final verification

**Files:** None (just run checks)

- [ ] **Step 1: Run full test suite**

Run: `npm test`
Expected: All tests pass across all test files.

- [ ] **Step 2: Run build**

Run: `npm run build`
Expected: Build succeeds with no errors.

- [ ] **Step 3: Manual smoke test (if app can be launched)**

Run: `npm run dev`
Verify in browser/Electron window:
1. Contract detail page → only "新增清单项" button visible
2. Add a new item, check "标记为增补设备", save → row has yellow background
3. Export Excel → reopen Excel → confirm 「增补」 column with 是 for supplement items
4. Shipment tab → "记录发货" → "从合同清单选择" → all checkboxes unchecked
5. Check 2 items → "确定" → set quantities → "保存" → card displays table with 累计已发 column
6. Switch to contract items tab → "已发货" reflects correctly
7. Switch to install tab → can select the shipped items
8. Click "📋 客户确认并上传PDF" → select a PDF → card shows "📎 查看确认单 (filename)"
9. Click link → PDF opens in system default viewer
10. Delete a confirmed shipment → confirm dialog mentions PDF deletion → confirm → PDF file gone, attachment record gone

- [ ] **Step 4: Verify scenario tests still pass**

Run: `npm test -- --testPathPattern=scenario`
Expected: All scenario tests pass — they should not have regressed since we kept the existing behavior in `loadData` and only added new state.

**Checkpoint:** All 4 issues resolved. Plan execution complete.

---

## Self-Review Notes

**Spec coverage check:**
- Issue 1 (Excel + button): Task 2 ✓
- Issue 2 (selector default): Task 4 ✓
- Issue 3 (card display + data sync): Tasks 3 + 5 + 6 ✓
- Issue 4 (PDF upload): Tasks 1 + 7 + 8 + 9 ✓
- All 11 spec acceptance items map to specific tasks.

**Placeholder scan:** No "TODO"/"TBD" in any step. All code blocks are complete.

**Type consistency:**
- `attachmentsMap` (set by `setAttachments`) used in Task 6 + 8
- `availableItems`, `selectedMap` defined in Task 4
- `handleConfirm(shipmentId)` signature preserved across Tasks 7 + 8
- `handleDelete(shipmentId)` signature preserved across Task 9
- SQL `cumulative` alias matches JSX `{si.cumulative}` in Task 5
