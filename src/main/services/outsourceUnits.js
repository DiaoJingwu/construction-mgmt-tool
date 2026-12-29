/**
 * services/outsourceUnits.js — 外协单位库业务函数（v17）
 *
 * 单位库是**全局数据** —— 全库第一个不挂 contract_id 的业务表：
 * 不分项目不分合同，因此不受 contractGuard 归档闸门约束（归档只锁合同域写入）。
 *
 * ⚠️ 业务不变量（用户 2026-12-29 拍板）：
 *   · 外协记录以 unit_id + 名称 / 联系人 / 电话四列快照引用（名称快照 = outsource_orders.outsourcer）；
 *     单位库以后改动（改名 / 改联系方式 / 停用 / 删除）都不回写历史单据 —— 历史单按快照原样显示；
 *   · 「停用」恒可用（未引用也能停用），只让新记录不可选；
 *   · 「删除」仅当没有任何外协记录以 unit_id 引用它时放行；历史自由文本单（unit_id NULL）
 *     靠文本快照自存，不构成分支引用；
 *   · 单位名称全局唯一（init.sql / 迁移建的唯一索引兜底，service 层先抛用户可读文案）。
 */

const { query, run } = require('./db');

/** 名称是否已被占用（excludeId 供「改名不算和自己重」场景）。 */
function nameExists(name, excludeId = 0) {
  return query('SELECT id FROM outsource_units WHERE name = ? AND id != ?', [name, excludeId]).length > 0;
}

/** 全量列表（含停用）：referenced = 是否被外协记录以 unit_id 引用。 */
async function list() {
  const rows = query(
    `SELECT u.*, EXISTS (
       SELECT 1 FROM outsource_orders o WHERE o.unit_id = u.id
     ) AS referenced
     FROM outsource_units u
     ORDER BY u.id`
  );
  return rows.map((r) => ({ ...r, referenced: !!r.referenced }));
}

/** 新增单位：名称必填且全局唯一；联系人 / 电话可空。 */
async function create({ name, contact = '', phone = '' }) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('请输入单位名称');
  if (nameExists(clean)) throw new Error('单位名称已存在');
  const result = run(
    'INSERT INTO outsource_units (name, contact, phone) VALUES (?, ?, ?)',
    [clean, String(contact || '').trim(), String(phone || '').trim()]
  );
  return { id: result.lastInsertRowid };
}

/** 编辑单位：改动只影响单位库自身，不回写任何历史单据的快照。 */
async function update({ id, name, contact = '', phone = '' }) {
  if (query('SELECT id FROM outsource_units WHERE id = ?', [id]).length === 0) {
    throw new Error('单位不存在');
  }
  const clean = String(name || '').trim();
  if (!clean) throw new Error('请输入单位名称');
  if (nameExists(clean, id)) throw new Error('单位名称已存在');
  const result = run(
    'UPDATE outsource_units SET name = ?, contact = ?, phone = ? WHERE id = ?',
    [clean, String(contact || '').trim(), String(phone || '').trim(), id]
  );
  return { changes: result.changes };
}

/** 删除：被外协记录引用（unit_id）时禁删，提示改用「停用」。 */
async function remove(id) {
  const refs = query('SELECT COUNT(*) AS n FROM outsource_orders WHERE unit_id = ?', [id]);
  if ((refs[0]?.n || 0) > 0) {
    throw new Error('该单位已被外协记录引用，不能删除；如需下架请改用「停用」');
  }
  const result = run('DELETE FROM outsource_units WHERE id = ?', [id]);
  if (result.changes === 0) throw new Error('单位不存在');
  return { changes: result.changes };
}

/** 停用 / 启用：只影响新记录的可选池，历史单据按快照不受影响。 */
async function setStatus(id, isActive) {
  if (query('SELECT id FROM outsource_units WHERE id = ?', [id]).length === 0) {
    throw new Error('单位不存在');
  }
  const result = run('UPDATE outsource_units SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id]);
  return { changes: result.changes };
}

module.exports = {
  list,
  create,
  update,
  remove,
  setStatus,
};
