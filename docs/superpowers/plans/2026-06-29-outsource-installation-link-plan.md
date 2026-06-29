# 外协记录关联安装记录 — Implementation Plan

> **Spec:** `docs/superpowers/specs/2026-06-29-outsource-installation-link-design.md`

**Goal:** 在 `outsource_orders` 表加 `installation_id` 字段，外协录入时可选择关联安装记录，卡片和详情弹窗显示关联信息。

**Architecture:** 数据库迁移 + Renderer UI 改动。不涉及 IPC 变更、不涉及主进程变更。

**Tech Stack:** React 18, sql.js, Jest + @testing-library/react

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `src/main/init.sql` | Modify | `outsource_orders` 建表语句加入 `installation_id` 字段 |
| `src/main/database.js` | Modify | `runMigrations()` 新增 v5 分支 |
| `renderer/components/OutsourceTab.jsx` | Modify | 新增安装选择器 Modal、loadData 联表查询、save/edit/reset 适配 |
| `renderer/components/OutsourceCard.jsx` | Modify | 新 prop `linkedInstallation`，渲染关联日期 |
| `renderer/components/OutsourceDetailModal.jsx` | Modify | 新 prop `linkedInstallation`，渲染关联安装信息 |
| `src/__tests__/OutsourceTab.test.jsx` | Modify | 新增测试用例 |

---

## Task 1: 数据库变更

**涉及文件:** `src/main/init.sql`, `src/main/database.js`

- [ ] **Step 1: 更新 init.sql**

在 `outsource_orders` 建表语句的 `updated_at` 字段之后、`)` 之前，加一行：
```sql
installation_id INTEGER REFERENCES installations(id) ON DELETE SET NULL,
```

- [ ] **Step 2: database.js 新增 v5 迁移**

在 `runMigrations()` 函数末尾（`if (currentVersion < 4)` 块之后）新增：

```js
if (currentVersion < 5) {
  if (!columnExists('outsource_orders', 'installation_id')) {
    db.run('ALTER TABLE outsource_orders ADD COLUMN installation_id INTEGER REFERENCES installations(id) ON DELETE SET NULL');
  }
  db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_orders_installation ON outsource_orders(installation_id)');
  db.run('INSERT INTO db_version (version) VALUES (5)');
}
```

- [ ] **Step 3: 验证迁移**

`npm test` 确保现有测试全部通过，数据库迁移不报错。

---

## Task 2: OutsourceTab — loadData 联表查询

**涉及文件:** `renderer/components/OutsourceTab.jsx`

- [ ] **Step 1: 修改 loadData 中的 outsource_orders 查询**

将原来的 `SELECT * FROM outsource_orders WHERE contract_id = ? ...` 改为 LEFT JOIN 查询，一次拿到关联安装的日期：

```sql
SELECT o.*, i.record_date as installation_date
FROM outsource_orders o
LEFT JOIN installations i ON o.installation_id = i.id
WHERE o.contract_id = ?
ORDER BY o.order_date DESC, o.created_at DESC
```

这样每条 order 自动带上 `installation_date`（NULL 表示未关联），不需要额外查询。

- [ ] **Step 2: npm test 验证**

确保 loadData 改动不影响现有测试。

---

## Task 3: OutsourceTab — 安装选择器 Modal

**涉及文件:** `renderer/components/OutsourceTab.jsx`

- [ ] **Step 1: 新增状态变量**

在组件 useState 区域添加：
```js
const [showInstallSelector, setShowInstallSelector] = useState(false);
const [availableInstallations, setAvailableInstallations] = useState([]);
const [selectedInstallationId, setSelectedInstallationId] = useState(null);
const [selectedInstallationDate, setSelectedInstallationDate] = useState('');
```

`selectedInstallationId` 用于保存时写入 `installation_id`，`selectedInstallationDate` 用于表单显示。

- [ ] **Step 2: 实现 openInstallSelector()**

```js
const openInstallSelector = async () => {
  // 查询可选安装记录：未被其他外协关联的，但如果正在编辑且已有关联，当前关联的也显示
  let sql, params;
  if (editingId && selectedInstallationId) {
    sql = `SELECT i.id, i.record_date, i.customer_confirmed
           FROM installations i
           WHERE i.contract_id = ?
             AND (i.id NOT IN (
               SELECT o.installation_id FROM outsource_orders o
               WHERE o.installation_id IS NOT NULL AND o.id != ?
             ))
           ORDER BY i.record_date DESC`;
    params = [contractId, editingId];
  } else {
    sql = `SELECT i.id, i.record_date, i.customer_confirmed
           FROM installations i
           WHERE i.contract_id = ?
             AND i.id NOT IN (
               SELECT o.installation_id FROM outsource_orders o
               WHERE o.installation_id IS NOT NULL
             )
           ORDER BY i.record_date DESC`;
    params = [contractId];
  }

  const rows = await window.api.db.query(sql, params);

  // 查询每条安装的设备摘要
  const withSummary = [];
  for (const inst of rows) {
    const items = await window.api.db.query(
      `SELECT ci.name, ii.quantity
       FROM installation_items ii
       JOIN contract_items ci ON ii.item_id = ci.id
       WHERE ii.installation_id = ?`,
      [inst.id]
    );
    const summary = items.map(it => `${it.name} ×${it.quantity}`).join('、') || '无明细';
    withSummary.push({ ...inst, deviceSummary: summary });
  }

  setAvailableInstallations(withSummary);
  setShowInstallSelector(true);
};
```

- [ ] **Step 3: 实现 handleConfirmInstallSelect()**

选择器是单选，点击某一行即选中并关闭：

```js
const handleConfirmInstallSelect = (inst) => {
  setSelectedInstallationId(inst.id);
  setSelectedInstallationDate(inst.record_date);
  setShowInstallSelector(false);
};
```

- [ ] **Step 4: 实现 renderInstallSelector() Modal**

沿用 `renderShipmentSelector` 的 Modal 结构：
- 表格列：日期 | 设备摘要 | 确认状态
- 单选交互：点击行高亮，再点"确定"关闭（或直接点行就选中关闭）
- 设计上采用点击行直接选中关闭（更简洁，因为单选不需要 confirm 按钮）
- 取消按钮关闭 Modal
- 无安装记录时显示"暂无可选的安装记录"

```jsx
function renderInstallSelector() {
  return (
    <div className="modal-overlay" onClick={() => setShowInstallSelector(false)}>
      <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <span>选择安装记录</span>
          <button className="btn btn-sm" onClick={() => setShowInstallSelector(false)}>✕</button>
        </div>
        {availableInstallations.length === 0 ? (
          <p style={{ textAlign: 'center', color: '#999', padding: 20, fontSize: 13 }}>
            暂无可选的安装记录（所有安装记录已被关联或无安装记录）
          </p>
        ) : (
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th>日期</th>
                <th>设备明细</th>
                <th>确认状态</th>
              </tr>
            </thead>
            <tbody>
              {availableInstallations.map(inst => (
                <tr key={inst.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => handleConfirmInstallSelect(inst)}>
                  <td>{inst.record_date}</td>
                  <td style={{ fontSize: 11, color: '#666' }}>{inst.deviceSummary}</td>
                  <td>{inst.customer_confirmed ? <span className="tag tag-green">已确认</span> : <span className="tag tag-yellow">待确认</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ textAlign: 'right', marginTop: 12 }}>
          <button className="btn" onClick={() => setShowInstallSelector(false)}>取消</button>
        </div>
      </div>
    </div>
  );
}
```

---

## Task 4: OutsourceTab — 表单适配

**涉及文件:** `renderer/components/OutsourceTab.jsx`

- [ ] **Step 1: 修改 renderModal() — 加入关联安装选择行**

在表单的「备注」字段之后、「费用明细」标题之前，新增一行：

```jsx
<div className="form-group">
  <label>关联安装</label>
  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
    <span style={{ fontSize: 13, color: selectedInstallationId ? '#333' : '#999' }}>
      {selectedInstallationId ? selectedInstallationDate : '未选择'}
    </span>
    <button type="button" className="btn btn-sm" onClick={openInstallSelector}>
      选择安装记录
    </button>
    {selectedInstallationId && (
      <button type="button" className="btn btn-sm"
        onClick={() => { setSelectedInstallationId(null); setSelectedInstallationDate(''); }}>
        ✕
      </button>
    )}
  </div>
</div>
```

- [ ] **Step 2: 修改 handleSave() — 写入 installation_id**

INSERT 时：
```js
const result = await window.api.db.run(
  'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, remark, total_amount, installation_id) VALUES (?, ?, ?, ?, ?, ?)',
  [contractId, formOutsourcer.trim(), formDate, formRemark, totalAmount, selectedInstallationId || null]
);
```

UPDATE 时：
```js
await window.api.db.run(
  `UPDATE outsource_orders SET outsourcer = ?, order_date = ?, remark = ?, total_amount = ?,
   installation_id = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
  [formOutsourcer.trim(), formDate, formRemark, totalAmount, selectedInstallationId || null, editingId]
);
```

- [ ] **Step 3: 修改 handleEdit() — 回填关联安装信息**

在 `handleEdit` 中，查询 order 的 `installation_id` 并从 `loadData` 已查询的 `installation_date` 获取：

```js
setSelectedInstallationId(order.installation_id || null);
setSelectedInstallationDate(order.installation_date || '');
```

（因为 loadData 已经 LEFT JOIN 查了 `installation_date`，order 对象上已有该字段）

- [ ] **Step 4: 修改 resetForm() — 清空关联安装**

```js
setSelectedInstallationId(null);
setSelectedInstallationDate('');
```

- [ ] **Step 5: 在组件 return 中加入安装选择器 Modal 渲染**

在 `{showModal && renderModal()}` 后面加入：
```jsx
{showInstallSelector && renderInstallSelector()}
```

---

## Task 5: OutsourceCard — 显示关联安装日期

**涉及文件:** `renderer/components/OutsourceCard.jsx`

- [ ] **Step 1: 接收新 prop**

```js
export default function OutsourceCard({ order, summary, onClick }) {
```

`order` 对象现在自带 `installation_date`（来自 loadData 的 LEFT JOIN），不用额外传 prop。直接用 `order.installation_date`。

- [ ] **Step 2: 渲染关联信息行**

在现有「项数 · 金额」行下方，如果 `order.installation_date` 存在，加一行：

```jsx
{order.installation_date && (
  <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>
    🔧 关联安装：{order.installation_date}
  </div>
)}
```

---

## Task 6: OutsourceDetailModal — 显示关联安装详情

**涉及文件:** `renderer/components/OutsourceDetailModal.jsx`

- [ ] **Step 1: 接收新 prop**

```js
export default function OutsourceDetailModal({
  order, items, attachments,
  linkedInstallation,  // 新增：{ record_date, items: [{ name, quantity }] } 或 null
  ...
```

- [ ] **Step 2: 加载关联安装明细**

在 OutsourceTab 中打开详情弹窗前，如果 order.installation_id 不为空，查询设备明细。这需要改动 OutsourceTab 中传递 detail 数据的逻辑。

更好的方式：在 OutsourceTab 的 `loadData` 之外，当点击卡片打开详情时顺带查询。当前 OutsourceTab 打开详情的逻辑是：

```jsx
{detailId !== null && (() => {
  const detailOrder = orders.find(o => o.id === detailId);
  // ... render OutsourceDetailModal
})()}
```

改动：新增 `linkedInstallDetail` state，通过 useEffect 监听 detailId 查询关联安装的明细。

在 OutsourceTab 中添加：
```js
const [linkedInstallDetail, setLinkedInstallDetail] = useState(null);

// detailId 变化时查询关联安装明细
useEffect(() => {
  if (detailId === null) {
    setLinkedInstallDetail(null);
    return;
  }
  const order = orders.find(o => o.id === detailId);
  if (order?.installation_id) {
    window.api.db.query(
      `SELECT ci.name, ii.quantity
       FROM installation_items ii
       JOIN contract_items ci ON ii.item_id = ci.id
       WHERE ii.installation_id = ?`,
      [order.installation_id]
    ).then(items => {
      setLinkedInstallDetail({
        record_date: order.installation_date,
        items,
      });
    });
  } else {
    setLinkedInstallDetail(null);
  }
}, [detailId]); // 只依赖 detailId，orders 在 effect 内通过闭包读取
```

然后传递给 OutsourceDetailModal：
```jsx
<OutsourceDetailModal
  ...
  linkedInstallation={linkedInstallDetail}
/>
```

- [ ] **Step 3: 渲染关联安装信息区域**

在 OutsourceDetailModal 中的 `{order.remark && ...}` 块之后、费用明细 section 之前：

```jsx
{linkedInstallation && (
  <section style={{ marginBottom: 16, padding: '10px 12px', background: '#f5f5f5', borderRadius: 4 }}>
    <h4 style={{ marginBottom: 6 }}>关联安装记录</h4>
    <div style={{ fontSize: 13 }}>
      <div>日期：{linkedInstallation.record_date}</div>
      <div>
        设备明细：{linkedInstallation.items.map(it => `${it.name} ×${it.quantity}`).join('、') || '无明细'}
      </div>
    </div>
  </section>
)}
```

---

## Task 7: 测试

**涉及文件:** `src/__tests__/OutsourceTab.test.jsx`

- [ ] **Step 1: 新增测试用例**

1. 新增外协时显示「选择安装记录」按钮
2. 点击按钮打开安装选择器 Modal
3. 选择器中列出未被关联的安装记录（已被关联的不出现）
4. 选择安装后表单显示关联日期
5. 清空关联（点 ✕）后日期消失
6. 编辑外协 → 换绑安装记录 → 保存后验证关联更新
7. 编辑外协 → 清空关联 → 保存后验证关联已清除
8. 保存后卡片显示关联日期（mock order 带 `installation_date`）
9. 无关联时卡片不显示关联行
10. 详情弹窗中显示关联安装日期和设备明细
11. 数据库层：尝试将同一条安装关联给两条外协 → UNIQUE 约束报错
12. 删除安装记录 → 关联的外协 `installation_id` 自动被 SET NULL

- [ ] **Step 2: npm test 全部通过**

---

## Execution Order

1. Task 1（数据库）→ Task 2（loadData）→ Task 3+4（选择器+表单）→ Task 5（卡片）→ Task 6（详情弹窗）→ Task 7（测试）

Tasks 1-2 是基础，Task 3-6 可并行开发，Task 7 最后。

---

## Risk Mitigation

| Risk | Mitigation |
|------|-----------|
| UNIQUE INDEX 与已有数据冲突 | v5 迁移时所有已有 `outsource_orders` 的 `installation_id` 为 NULL，不会冲突 |
| LEFT JOIN 性能 | `installations` 表数据量小（每合同几十条），无性能问题 |
| 删除安装记录级联 | `ON DELETE SET NULL` 自动处理，外协记录保留 |
