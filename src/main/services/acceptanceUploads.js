/**
 * services/acceptanceUploads.js — 验收上传单业务函数
 *
 * 一张上传单 = 一次上传动作 = 一次多记录关联。
 * 关联记录的确认状态（customer_confirmed / is_settled）由本 service 独家驱动。
 *
 * ⚠️ transaction() 不可重入（db.exec('BEGIN')），所以这里**直接**写状态字段，
 *    不能调用 shipments.setConfirmed / outsource.setSettled。
 * ⚠️ source_id 在三张主表里 id 空间重叠，任何按 source_id 查关联的 SQL
 *    都必须 join acceptance_uploads 并限定 au.source_type。
 */

const fs = require('fs');
const { query, runInTransaction, transaction } = require('./db');
// ⚠️ '../paths' 必须**惰性 require**（见 list() 内）：jest-setup 在 setupFiles 阶段
//    经 jest-service-backend 加载本 service，若顶层 require paths → paths.js 先于各 node 套件
//    的 jest.mock('electron') 进入模块缓存 → app 变 undefined，全量 mock 失效（paths/migrate 等 10 套件红）。
const { removePhysicalFiles } = require('./acceptanceUploadFiles');
const { assertContractWritable, assertEntityWritable } = require('./contractGuard');

const SOURCE_TYPES = ['shipment', 'installation', 'outsource'];

/** 各类型的状态字段与置位 SQL（%ID% 替换成 id 占位符）。 */
const STATUS_SQL = {
  shipment: 'UPDATE shipments SET customer_confirmed = ? WHERE id IN (%ID%)',
  installation: 'UPDATE installations SET customer_confirmed = ? WHERE id IN (%ID%)',
  outsource: 'UPDATE outsource_orders SET is_settled = ? WHERE id IN (%ID%)',
};

/** 金额 / 日期汇总 SQL（%ID% 替换成 id 占位符）。 */
const SUMMARY_SQL = {
  shipment: `SELECT aui.upload_id,
       COALESCE(SUM(si.quantity * ci.unit_price), 0) AS total_amount,
       MIN(s.record_date) AS date_from, MAX(s.record_date) AS date_to
     FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id AND au.source_type = 'shipment'
     JOIN shipments s ON s.id = aui.source_id AND s.contract_id = au.contract_id
     JOIN shipment_items si ON si.shipment_id = s.id
     JOIN contract_items ci ON ci.id = si.item_id
     WHERE aui.upload_id IN (%ID%)
     GROUP BY aui.upload_id`,
  installation: `SELECT aui.upload_id,
       COALESCE(SUM(ii.quantity * ci.unit_price), 0) AS total_amount,
       MIN(i.record_date) AS date_from, MAX(i.record_date) AS date_to
     FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id AND au.source_type = 'installation'
     JOIN installations i ON i.id = aui.source_id AND i.contract_id = au.contract_id
     JOIN installation_items ii ON ii.installation_id = i.id
     JOIN contract_items ci ON ci.id = ii.item_id
     WHERE aui.upload_id IN (%ID%)
     GROUP BY aui.upload_id`,
  outsource: `SELECT aui.upload_id,
       COALESCE(SUM(o.total_amount), 0) AS total_amount,
       MIN(o.order_date) AS date_from, MAX(o.order_date) AS date_to
     FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id AND au.source_type = 'outsource'
     JOIN outsource_orders o ON o.id = aui.source_id AND o.contract_id = au.contract_id
     WHERE aui.upload_id IN (%ID%)
     GROUP BY aui.upload_id`,
};

/** 候选记录 SQL：只列该合同该类型的记录（占用情况由 service 过滤）。 */
const CANDIDATE_SQL = {
  shipment: `SELECT s.id, s.record_date, s.remark AS doc_no, s.remark AS remark, s.customer_confirmed,
       (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id = s.id) AS item_count
     FROM shipments s WHERE s.contract_id = ? ORDER BY s.record_date DESC, s.id DESC`,
  installation: `SELECT i.id, i.record_date, i.remark AS doc_no, i.remark AS remark, i.customer_confirmed,
       (SELECT COUNT(*) FROM installation_items ii WHERE ii.installation_id = i.id) AS item_count
     FROM installations i WHERE i.contract_id = ? ORDER BY i.record_date DESC, i.id DESC`,
  outsource: `SELECT o.id, o.order_date AS record_date, o.outsourcer AS doc_no, o.remark AS remark,
       o.outsourcer AS outsourcer, o.total_amount AS total_amount,
       o.is_settled AS customer_confirmed,
       (SELECT COUNT(*) FROM outsource_items oi WHERE oi.order_id = o.id) AS item_count
     FROM outsource_orders o WHERE o.contract_id = ? ORDER BY o.order_date DESC, o.id DESC`,
};

/**
 * 候选记录的设备明细 SQL。
 *
 * 渲染层「关联记录」列表要显示设备明细与金额：
 *   · 设备明细列直接渲染这里的行（名称 + 本次数量）；
 *   · 金额列用 renderer/utils/recordAmounts.js 的 sumRecordValue(items)
 *     —— 与发货 / 安装记录列表的金额列同一个取值口径（数量 × 合同项单价）。
 */
const CANDIDATE_DETAIL_SQL = {
  shipment: `SELECT ci.name AS name, si.quantity AS quantity, ci.unit_price AS unit_price
     FROM shipment_items si JOIN contract_items ci ON ci.id = si.item_id
     WHERE si.shipment_id = ? ORDER BY si.id`,
  installation: `SELECT ci.name AS name, ii.quantity AS quantity, ci.unit_price AS unit_price
     FROM installation_items ii JOIN contract_items ci ON ci.id = ii.item_id
     WHERE ii.installation_id = ? ORDER BY ii.id`,
  outsource: `SELECT oi.name AS name, oi.quantity AS quantity, oi.unit_price AS unit_price
     FROM outsource_items oi WHERE oi.order_id = ? ORDER BY oi.id`,
};

/**
 * 金额校验口径：必须是有限数字、不能为负、最多两位小数（按分四舍五入）、上限 1e12（元）。
 *
 * 与 outsource_orders.total_amount 同一口径（那边是「数量 × 单价」算出来的实数）：
 * 负数会算出负的结算金额，污染统计与报表；非数字会直接写坏表。
 * 缺省（undefined / null / ''）按 0 处理 —— 存量上传单没有这两个字段。
 */
const MAX_AMOUNT = 1e12;

function normalizeAmount(value, name) {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${name} 必须是数字`);
  }
  if (value < 0) {
    throw new Error(`${name} 不能为负数`);
  }
  if (value > MAX_AMOUNT) {
    throw new Error(`${name} 超出允许范围`);
  }
  return Math.round(value * 100) / 100;
}

function placeholders(n) {
  return new Array(n).fill('?').join(',');
}

/** 写状态字段。ids 为空时什么都不做。 */
function writeStatus(sourceType, ids, value) {
  if (!ids || ids.length === 0) return null;
  const sql = STATUS_SQL[sourceType].replace('%ID%', placeholders(ids.length));
  return runInTransaction(sql, [value, ...ids]);
}

/** 查出被占用的记录 id（限定 source_type 消歧；exceptUploadId 编辑自己那张单时排除）。 */
function findOccupied(sourceType, ids, exceptUploadId) {
  if (!ids || ids.length === 0) return [];
  const rows = query(
    `SELECT aui.source_id FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id
     WHERE au.source_type = ? AND aui.source_id IN (${placeholders(ids.length)})
       AND au.id != ?`,
    [sourceType, ...ids, exceptUploadId || 0]
  );
  return rows.map(r => r.source_id);
}

/** 列出上传单（含汇总金额 / 日期区间 / 附件 / 关联记录 id）。 */
async function list(contractId, sourceType) {
  const uploads = query(
    `SELECT id, contract_id, source_type, upload_date, remark,
            construction_amount, purchase_amount, created_at
     FROM acceptance_uploads WHERE contract_id = ? AND source_type = ?
     ORDER BY upload_date DESC, id DESC`,
    [contractId, sourceType]
  );
  if (uploads.length === 0) return [];

  const ids = uploads.map(u => u.id);
  const ph = placeholders(ids.length);

  const summaryRows = query(SUMMARY_SQL[sourceType].replace('%ID%', ph), ids);
  const summaryMap = new Map(summaryRows.map(r => [r.upload_id, r]));

  const attRows = query(
    `SELECT id, source_id, file_type, file_path, original_name, created_at FROM attachments
     WHERE source_type = 'acceptance_upload' AND source_id IN (${ph}) ORDER BY id`,
    ids
  );
  // 修③（2026-12-30 六表单重设计）：表单文件行显示「上传时间 · 文件大小」——
  // size 不入库，就地对 data/files 副本 stat（单张单据个位数文件；stat 失败 → null，渲染层显示「—」）。
  const { resolveAttachmentPath } = require('../paths');
  for (const a of attRows) {
    try {
      a.size = fs.statSync(resolveAttachmentPath(a.file_path)).size;
    } catch {
      a.size = null;
    }
  }
  const attMap = new Map();
  for (const a of attRows) {
    if (!attMap.has(a.source_id)) attMap.set(a.source_id, []);
    attMap.get(a.source_id).push(a);
  }

  const itemRows = query(
    `SELECT aui.upload_id, aui.source_id FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id
     WHERE aui.upload_id IN (${ph}) AND au.source_type = ? ORDER BY aui.id`,
    [...ids, sourceType]
  );
  const itemMap = new Map();
  for (const r of itemRows) {
    if (!itemMap.has(r.upload_id)) itemMap.set(r.upload_id, []);
    itemMap.get(r.upload_id).push(r.source_id);
  }

  return uploads.map(u => {
    const s = summaryMap.get(u.id) || {};
    return {
      id: u.id,
      contract_id: u.contract_id,
      source_type: u.source_type,
      upload_date: u.upload_date,
      remark: u.remark || '',
      construction_amount: Number(u.construction_amount) || 0,
      purchase_amount: Number(u.purchase_amount) || 0,
      created_at: u.created_at,
      total_amount: s.total_amount || 0,
      date_from: s.date_from || null,
      date_to: s.date_to || null,
      attachments: attMap.get(u.id) || [],
      record_ids: itemMap.get(u.id) || [],
    };
  });
}

/** 候选记录：未被其它上传单占用的。 */
async function candidates(contractId, sourceType, uploadId) {
  const rows = query(CANDIDATE_SQL[sourceType], [contractId]);
  const occupied = new Set(findOccupied(sourceType, rows.map(r => r.id), uploadId));
  return rows
    .filter(r => !occupied.has(r.id))
    .map(r => {
      // 设备明细行：渲染层用它显示设备明细列，并按数量 × 单价算金额
      const items = query(CANDIDATE_DETAIL_SQL[sourceType], [r.id]);
      const itemAmount = items.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0),
        0
      );
      // 金额口径：外协单取 outsource_orders.total_amount（该单金额），
      // 存量数据里它可能为 0 → 回退到明细合计；发货 / 安装取明细合计。
      const amount = sourceType === 'outsource'
        ? (Number(r.total_amount) || itemAmount)
        : itemAmount;
      return {
        id: r.id,
        record_date: r.record_date,
        label: r.doc_no || '',
        remark: r.remark || '',
        // 外协单位（发货 / 安装来源没有这个概念，取不到时给空串）
        outsourcer: r.outsourcer || '',
        item_count: r.item_count,
        // 该条记录的金额（渲染层「关联记录」列表与选择记录弹窗共用）
        amount,
        items,
        status_label: r.customer_confirmed ? '已确认' : '待确认',
      };
    });
}

/** 新建上传单：建单 + 建关联 + 置状态 + 建附件行（同一事务）。 */
async function create({ contractId, sourceType, uploadDate, remark, recordIds, files, constructionAmount, purchaseAmount }) {
  await assertContractWritable(contractId);
  // 施工金额 / 采购金额：手填、非负。实际结算金额不入库（由两者相加得出）。
  const construction = normalizeAmount(constructionAmount, '施工金额');
  const purchase = normalizeAmount(purchaseAmount, '采购金额');
  // 一张上传单必须至少关联一条记录 —— 否则它既不驱动任何确认状态，
  // 也不会出现在任何统计里，是一张无意义的空单。
  if (!recordIds || recordIds.length === 0) {
    throw new Error('请至少选择一条关联记录');
  }
  const occupied = findOccupied(sourceType, recordIds, 0);
  if (occupied.length > 0) {
    throw new Error(`记录 ${occupied.join('、')} 已被其它上传单关联`);
  }
  return transaction(async () => {
    const ins = await runInTransaction(
      'INSERT INTO acceptance_uploads (contract_id, source_type, upload_date, remark, construction_amount, purchase_amount) VALUES (?, ?, ?, ?, ?, ?)',
      [contractId, sourceType, uploadDate, remark || '', construction, purchase]
    );
    const uploadId = ins.lastInsertRowid;
    for (const rid of recordIds) {
      await runInTransaction(
        'INSERT INTO acceptance_upload_items (upload_id, source_id) VALUES (?, ?)',
        [uploadId, rid]
      );
    }
    await writeStatus(sourceType, recordIds, 1);
    for (const f of files || []) {
      await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES ('acceptance_upload', ?, ?, ?, ?)`,
        [uploadId, f.fileType, f.filePath, f.originalName]
      );
    }
    return { id: uploadId };
  });
}

/**
 * 编辑上传单：日期 / 备注 / 关联记录（替换语义）/ 附件（保留 + 新增）。
 *
 * recordIds 是**完整**的关联记录列表：新增的置 1，移除的回退 0。
 * keepAttachmentIds 是要保留的已有附件 id；不在其中的现有附件连同物理文件一起删除。
 */
async function update({ uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addFiles, constructionAmount, purchaseAmount }) {
  await assertEntityWritable('acceptance_upload', uploadId);
  // 施工金额 / 采购金额：手填、非负。实际结算金额不入库（由两者相加得出）。
  const construction = normalizeAmount(constructionAmount, '施工金额');
  const purchase = normalizeAmount(purchaseAmount, '采购金额');
  const [upload] = query('SELECT * FROM acceptance_uploads WHERE id = ?', [uploadId]);
  if (!upload) throw new Error('上传单不存在');
  const sourceType = upload.source_type;
  if (!recordIds || recordIds.length === 0) {
    throw new Error('请至少保留一条关联记录');
  }

  const occupied = findOccupied(sourceType, recordIds, uploadId);
  if (occupied.length > 0) {
    throw new Error(`记录 ${occupied.join('、')} 已被其它上传单关联`);
  }

  const oldRows = query('SELECT source_id FROM acceptance_upload_items WHERE upload_id = ?', [uploadId]);
  const oldIds = oldRows.map(r => r.source_id);
  const added = recordIds.filter(id => !oldIds.includes(id));
  const removed = oldIds.filter(id => !recordIds.includes(id));

  const existingAtts = query(
    "SELECT id, file_path FROM attachments WHERE source_type = 'acceptance_upload' AND source_id = ?",
    [uploadId]
  );
  const keep = keepAttachmentIds || [];
  const dropped = existingAtts.filter(a => !keep.includes(a.id));

  await transaction(async () => {
    await runInTransaction(
      'UPDATE acceptance_uploads SET upload_date = ?, remark = ?, construction_amount = ?, purchase_amount = ? WHERE id = ?',
      [uploadDate, remark || '', construction, purchase, uploadId]
    );
    for (const id of added) {
      await runInTransaction(
        'INSERT INTO acceptance_upload_items (upload_id, source_id) VALUES (?, ?)',
        [uploadId, id]
      );
    }
    for (const id of removed) {
      await runInTransaction(
        'DELETE FROM acceptance_upload_items WHERE upload_id = ? AND source_id = ?',
        [uploadId, id]
      );
    }
    await writeStatus(sourceType, added, 1);
    await writeStatus(sourceType, removed, 0);
    for (const f of addFiles || []) {
      await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES ('acceptance_upload', ?, ?, ?, ?)`,
        [uploadId, f.fileType, f.filePath, f.originalName]
      );
    }
    for (const a of dropped) {
      await runInTransaction('DELETE FROM attachments WHERE id = ?', [a.id]);
    }
  });

  // 物理文件删除放在事务提交之后（顺序反了会在回滚时留下「文件没了、记录还在」）
  removePhysicalFiles(dropped.map(a => a.file_path));

  return { id: uploadId };
}

/** 删除上传单：删关联 + 删附件行 + 状态回退 + 删单（同一事务）。 */
async function remove(uploadId) {
  await assertEntityWritable('acceptance_upload', uploadId);
  const [upload] = query('SELECT * FROM acceptance_uploads WHERE id = ?', [uploadId]);
  if (!upload) return { changes: 0 };
  const sourceType = upload.source_type;
  const rows = query('SELECT source_id FROM acceptance_upload_items WHERE upload_id = ?', [uploadId]);
  const ids = rows.map(r => r.source_id);
  const atts = query(
    "SELECT id, file_path FROM attachments WHERE source_type = 'acceptance_upload' AND source_id = ?",
    [uploadId]
  );

  await transaction(async () => {
    await runInTransaction('DELETE FROM acceptance_upload_items WHERE upload_id = ?', [uploadId]);
    await writeStatus(sourceType, ids, 0);
    for (const a of atts) {
      await runInTransaction('DELETE FROM attachments WHERE id = ?', [a.id]);
    }
    await runInTransaction('DELETE FROM acceptance_uploads WHERE id = ?', [uploadId]);
  });

  removePhysicalFiles(atts.map(a => a.file_path));
  return { changes: 1 };
}

/**
 * 实际发生成本合计：某合同、某来源的验收上传单据「实际结算金额」总额。
 *
 * 实际结算金额 = 施工金额 + 采购金额（这两个字段入库；实际结算金额本身不入库，
 * 这里现算）。按 contract_id + source_type 过滤 —— 外协口径只认 outsource 来源，
 * 发货 / 安装验收上传不计入。
 *
 * @param {number} contractId
 * @param {'shipment'|'installation'|'outsource'} sourceType
 * @returns {Promise<{total:number}>} 总额（无单据时为 0）
 */
async function actualCostTotal(contractId, sourceType) {
  const rows = query(
    `SELECT COALESCE(SUM(COALESCE(construction_amount, 0) + COALESCE(purchase_amount, 0)), 0) AS total
     FROM acceptance_uploads WHERE contract_id = ? AND source_type = ?`,
    [contractId, sourceType]
  );
  return { total: Number((rows[0] && rows[0].total) || 0) };
}

/**
 * 记录被删除时清理指向它的关联行（避免悬挂关联）。
 *
 * ⚠️ 自己会开事务，调用方**不能**在事务回调里调它。
 */
async function detachRecords(sourceType, sourceId) {
  return transaction(async () => {
    const result = await runInTransaction(
      `DELETE FROM acceptance_upload_items
       WHERE source_id = ?
         AND upload_id IN (SELECT id FROM acceptance_uploads WHERE source_type = ?)`,
      [sourceId, sourceType]
    );
    return { changes: result.changes };
  });
}

module.exports = {
  SOURCE_TYPES,
  list,
  actualCostTotal,
  candidates,
  create,
  update,
  remove,
  detachRecords,
};
