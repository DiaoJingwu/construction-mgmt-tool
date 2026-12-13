/**
 * ipc/word.js — Word 导出 handler（到货确认单 / 项目验收单）
 *
 * 逻辑自原 ipc-handlers.js 迁入，补 R2 入参校验。
 * 读数据用 database.query（主进程内部，读通道不受渲染层白名单限制）。
 */

const { ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const { query } = require('../database');
const { buildImageAppendix } = require('../word-export-utils');
const { authorizePath } = require('./files');
const { requireInt, requireIntArray, sanitizeFileName } = require('./validate');
const { requireTemplatePath } = require('../templatePath');

function getItemDisplayName(item) {
  if (item.is_supplement === 1) return '外:' + item.name;
  if (item.is_supplement === 2) return '补:' + item.name;
  return item.name;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// 模板定位统一走 templatePath.js（按候选路径试存在性，不靠数目录层级）。
// 详见该文件头注释：R1 重构把本文件从 src/main/ 移到 src/main/ipc/ 后，
// 旧的三级 '..' 在「跑已构建 bundle」时会错位一级 → 导出报「模板文件缺失」。
function getTemplatePath(filename) {
  return requireTemplatePath(filename);
}

const markerOrder = (v) => (v === 1 ? 2 : v === 2 ? 1 : 0);

/** 写入并打开导出文件；返回路径（用户取消返回 null）。 */
async function saveAndOpen(buf, defaultName, ext, displayName) {
  const result = await dialog.showSaveDialog({
    filters: [{ name: `${displayName} 文件`, extensions: [ext] }],
    defaultPath: sanitizeFileName(defaultName, 'defaultName'),
  });
  if (result.canceled) return null;
  fs.writeFileSync(result.filePath, buf);
  authorizePath(result.filePath);
  shell.openPath(result.filePath);
  return result.filePath;
}

function registerWordHandlers() {
  ipcMain.handle('word:generateConfirmation', async (_event, { contractId, shipmentIds }) => {
    requireInt(contractId, 'contractId');
    const ids = requireIntArray(shipmentIds, 'shipmentIds', { maxLen: 500, nonEmpty: true });

    const AdmZip = require('adm-zip');
    const templatePath = getTemplatePath('到货确认单模板.docx');
    if (!fs.existsSync(templatePath)) {
      throw new Error('模板文件缺失，请联系管理员');
    }

    const contracts = query('SELECT * FROM contracts WHERE id = ?', [contractId]);
    if (!contracts.length) throw new Error('合同不存在');
    const contract = contracts[0];

    const placeholders = ids.map(() => '?').join(',');
    const items = query(
      `SELECT si.quantity AS ship_qty, ci.* FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       WHERE si.shipment_id IN (${placeholders})
       ORDER BY CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, ci.sort_order, ci.id`,
      ids
    );

    // 同一 item_id 跨所选发货单合并数量
    const merged = {};
    for (const it of items) {
      if (it.ship_qty <= 0) continue;
      const key = it.item_id || it.id;
      if (merged[key]) {
        merged[key].ship_qty += it.ship_qty;
      } else {
        merged[key] = { ...it };
      }
    }
    const mergedItems = Object.values(merged).sort(
      (a, b) => (markerOrder(a.is_supplement) - markerOrder(b.is_supplement)) || (a.sort_order - b.sort_order)
    );
    if (!mergedItems.length) throw new Error('无有效明细');

    // --- 每条发货单的明细（附件附录用） ---
    const perRecordShipmentRows = query(
      `SELECT si.shipment_id, si.quantity, ci.name, ci.spec, ci.unit,
              ci.is_supplement, ci.sort_order, s.remark AS shipment_remark
       FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       JOIN shipments s ON si.shipment_id = s.id
       WHERE si.shipment_id IN (${placeholders}) AND si.quantity > 0
       ORDER BY si.shipment_id,
         CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END,
         ci.sort_order, ci.id`,
      ids
    );
    const perRecordItems = {};
    for (const row of perRecordShipmentRows) {
      if (!perRecordItems[row.shipment_id]) {
        perRecordItems[row.shipment_id] = [];
      }
      perRecordItems[row.shipment_id].push({
        name: getItemDisplayName({ name: row.name, is_supplement: row.is_supplement }),
        spec: row.spec || '',
        unit: row.unit || '',
        qty: row.quantity,
        remark: row.shipment_remark || '',
      });
    }
    for (const list of Object.values(perRecordItems)) {
      list.forEach((it, idx) => { it.seq = idx + 1; });
    }
    // --- end ---

    const zip = new AdmZip(templatePath);
    let xml = zip.readAsText('word/document.xml');

    const metaFields = [
      ['甲方单位名称', contract.client_name],
      ['所在项目名称', contract.name],
      ['甲方收货人', contract.contact_person],
      ['负责人', contract.our_rep],
      ['合同编号', contract.contract_no],
      ['项目地址', contract.delivery_address],
      ['项目概况', contract.project_overview],
    ];

    const allWtRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    const wtEntries = [];
    let wtEntry;
    while ((wtEntry = allWtRegex.exec(xml)) !== null) {
      wtEntries.push({ pos: wtEntry.index, full: wtEntry[0], text: wtEntry[1] });
    }

    const replacements = [];
    for (const [label, value] of metaFields) {
      if (!value) continue;
      for (let i = 0; i < wtEntries.length; i++) {
        if (wtEntries[i].text === label) {
          for (let j = i + 1; j < wtEntries.length && j < i + 6; j++) {
            if (wtEntries[j].text.trim() === '') {
              const newFull = wtEntries[j].full.replace(/>([^<]*)</, `>${escapeXml(value)}<`);
              replacements.push({ pos: wtEntries[j].pos, old: wtEntries[j].full, new: newFull });
              break;
            }
          }
          break;
        }
      }
    }
    // 从后往前替换，保证位置仍有效
    replacements.sort((a, b) => b.pos - a.pos);
    for (const rep of replacements) {
      xml = xml.substring(0, rep.pos) + rep['new'] + xml.substring(rep.pos + rep.old.length);
    }

    const tableMatch = xml.match(/<w:tbl[\s\S]*?<\/w:tbl>/g);
    if (!tableMatch) throw new Error('模板格式错误：找不到表格');

    let targetTable = null;
    for (const tbl of tableMatch) {
      if (tbl.includes('设备名称')) { targetTable = tbl; break; }
    }
    if (!targetTable) throw new Error('模板格式错误：找不到收货清单表格');

    const trRegex = /<w:tr[\s\S]*?<\/w:tr>/g;
    const trs = targetTable.match(trRegex);
    if (!trs || trs.length < 4) throw new Error('模板格式错误：表格行数不足');

    let headerIdx = -1;
    let totalIdx = -1;
    for (let i = 0; i < trs.length; i++) {
      if (trs[i].includes('设备名称')) headerIdx = i;
      if (trs[i].includes('合计')) totalIdx = i;
    }
    if (headerIdx < 0 || totalIdx < 0 || totalIdx <= headerIdx + 1) {
      throw new Error('模板格式错误：找不到设备名称表头或合计行');
    }

    const templateTr = trs[headerIdx + 1];
    const totalTr = trs[totalIdx];

    const newTrs = mergedItems.map(it => {
      const name = getItemDisplayName(it);
      const totalPrice = (it.ship_qty * (it.unit_price || 0)).toFixed(2);
      const values = [
        escapeXml(name),
        escapeXml(it.spec || ''),
        String(it.ship_qty),
        String(it.unit_price || ''),
        String(totalPrice),
      ];
      let vi = 0;
      return templateTr.replace(/<w:t[^>]*>([^<]*)<\/w:t>/g, (match) => {
        if (vi < values.length) {
          const replacement = match.replace(/>[^<]*</, `>${values[vi]}<`);
          vi++;
          return replacement;
        }
        return match;
      });
    });

    const grandTotal = mergedItems.reduce((sum, it) => sum + it.ship_qty * (it.unit_price || 0), 0).toFixed(2);
    let newTotalTr = totalTr;
    const totalValues = totalTr.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    if (totalValues.length > 0) {
      const lastT = totalValues[totalValues.length - 1];
      const updated = lastT.replace(/>[^<]*</, `>${escapeXml(String(grandTotal))}<`);
      newTotalTr = totalTr.replace(lastT, updated);
    }

    const beforeRows = trs.slice(0, headerIdx + 1);
    const afterRows = trs.slice(totalIdx + 1);
    const newRows = [...beforeRows, ...newTrs, newTotalTr, ...afterRows];

    const beforeTable = xml.substring(0, xml.indexOf(targetTable));
    const afterTable = xml.substring(xml.indexOf(targetTable) + targetTable.length);
    const newTable = targetTable.replace(trs.join(''), newRows.join(''));
    xml = beforeTable + newTable + afterTable;

    const now = new Date();
    const today = `${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}`;
    xml = xml.replace(/(<w:t[^>]*>)(\d{4}[./-]\d{1,2}[./-]\d{1,2})(<\/w:t>)/g, `$1${today}$3`);

    const appendix = buildImageAppendix({ sourceType: 'shipment', sourceIds: ids, zip, xml, perRecordItems });
    if (appendix) { xml = appendix.modifiedDocXml; }

    const newZip = new AdmZip();
    for (const entry of zip.getEntries()) {
      if (entry.entryName === 'word/document.xml') {
        newZip.addFile(entry.entryName, Buffer.from(xml, 'utf-8'));
      } else if (appendix && entry.entryName === 'word/_rels/document.xml.rels') {
        newZip.addFile(entry.entryName, Buffer.from(appendix.modifiedRelsXml, 'utf-8'));
      } else if (appendix && appendix.needsContentTypeUpdate && entry.entryName === '[Content_Types].xml') {
        newZip.addFile(entry.entryName, Buffer.from(appendix.modifiedContentTypesXml, 'utf-8'));
      } else {
        newZip.addFile(entry.entryName, entry.getData());
      }
    }
    if (appendix) {
      for (const img of appendix.imageFiles) {
        newZip.addFile(img.zipPath, img.buffer);
      }
    }

    return saveAndOpen(
      newZip.toBuffer(),
      `到货确认单-${contract.name}-${ids.length}批.docx`,
      'docx',
      'Word'
    );
  });

  ipcMain.handle('word:generateAcceptance', async (_event, { contractId, installationIds }) => {
    requireInt(contractId, 'contractId');
    const ids = requireIntArray(installationIds, 'installationIds', { maxLen: 500, nonEmpty: true });

    const AdmZip = require('adm-zip');
    const templatePath = getTemplatePath('项目验收单模板.docx');
    if (!fs.existsSync(templatePath)) {
      throw new Error('模板文件缺失，请联系管理员');
    }

    const contracts = query('SELECT * FROM contracts WHERE id = ?', [contractId]);
    if (!contracts.length) throw new Error('合同不存在');
    const contract = contracts[0];

    const placeholders = ids.map(() => '?').join(',');
    const items = query(
      `SELECT ii.quantity AS inst_qty, ci.* FROM installation_items ii
       JOIN contract_items ci ON ii.item_id = ci.id
       WHERE ii.installation_id IN (${placeholders})
       ORDER BY CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, ci.sort_order, ci.id`,
      ids
    );

    const merged = {};
    for (const it of items) {
      if (it.inst_qty <= 0) continue;
      const key = it.item_id || it.id;
      if (merged[key]) {
        merged[key].inst_qty += it.inst_qty;
      } else {
        merged[key] = { ...it };
      }
    }
    const mergedItems = Object.values(merged).sort(
      (a, b) => (markerOrder(a.is_supplement) - markerOrder(b.is_supplement)) || (a.sort_order - b.sort_order)
    );
    if (!mergedItems.length) throw new Error('无有效明细');

    const acceptanceAmount = mergedItems.reduce(
      (sum, it) => sum + it.inst_qty * (it.unit_price || 0), 0
    ).toFixed(2);

    const perRecordInstallRows = query(
      `SELECT ii.installation_id, ii.quantity, ii.remark AS install_remark,
              ci.name, ci.spec, ci.unit, ci.is_supplement, ci.sort_order
       FROM installation_items ii
       JOIN contract_items ci ON ii.item_id = ci.id
       WHERE ii.installation_id IN (${placeholders}) AND ii.quantity > 0
       ORDER BY ii.installation_id,
         CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END,
         ci.sort_order, ci.id`,
      ids
    );
    const perRecordItems = {};
    for (const row of perRecordInstallRows) {
      if (!perRecordItems[row.installation_id]) {
        perRecordItems[row.installation_id] = [];
      }
      perRecordItems[row.installation_id].push({
        name: getItemDisplayName({ name: row.name, is_supplement: row.is_supplement }),
        spec: row.spec || '',
        unit: row.unit || '',
        qty: row.quantity,
        remark: row.install_remark || '',
      });
    }
    for (const list of Object.values(perRecordItems)) {
      list.forEach((it, idx) => { it.seq = idx + 1; });
    }

    const zip = new AdmZip(templatePath);
    let xml = zip.readAsText('word/document.xml');

    const metaFields = [
      ['甲方单位名称', contract.client_name],
      ['所在项目名称', contract.name],
      ['甲方负责人', contract.contact_person],
      ['负责人', contract.our_rep],
      ['合同编号', contract.contract_no],
      ['验收金额', acceptanceAmount],
      ['项目地址', contract.delivery_address],
      ['项目概况', contract.project_overview],
    ];

    const allWtRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    const wtEntries = [];
    let wtEntry;
    while ((wtEntry = allWtRegex.exec(xml)) !== null) {
      wtEntries.push({ pos: wtEntry.index, full: wtEntry[0], text: wtEntry[1] });
    }

    const replacements = [];
    for (const [label, value] of metaFields) {
      if (!value) continue;
      for (let i = 0; i < wtEntries.length; i++) {
        if (wtEntries[i].text === label) {
          for (let j = i + 1; j < wtEntries.length && j < i + 6; j++) {
            if (wtEntries[j].text.trim() === '') {
              const newFull = wtEntries[j].full.replace(/>([^<]*)</, `>${escapeXml(value)}<`);
              replacements.push({ pos: wtEntries[j].pos, old: wtEntries[j].full, new: newFull });
              break;
            }
          }
          break;
        }
      }
    }
    replacements.sort((a, b) => b.pos - a.pos);
    for (const rep of replacements) {
      xml = xml.substring(0, rep.pos) + rep['new'] + xml.substring(rep.pos + rep.old.length);
    }

    const tableMatch = xml.match(/<w:tbl[\s\S]*?<\/w:tbl>/g);
    if (!tableMatch) throw new Error('模板格式错误：找不到表格');

    let targetTable = null;
    for (const tbl of tableMatch) {
      if (tbl.includes('设备名称')) { targetTable = tbl; break; }
    }
    if (!targetTable) throw new Error('模板格式错误：找不到收货清单表格');

    const trRegex = /<w:tr[\s\S]*?<\/w:tr>/g;
    const trs = targetTable.match(trRegex);
    if (!trs || trs.length < 4) throw new Error('模板格式错误：表格行数不足');

    let headerIdx = -1;
    let totalIdx = -1;
    for (let i = 0; i < trs.length; i++) {
      if (trs[i].includes('设备名称')) headerIdx = i;
      if (trs[i].includes('合计')) totalIdx = i;
    }
    if (headerIdx < 0 || totalIdx < 0 || totalIdx <= headerIdx + 1) {
      throw new Error('模板格式错误：找不到设备名称表头或合计行');
    }

    const templateTr = trs[headerIdx + 1];
    const totalTr = trs[totalIdx];

    const newTrs = mergedItems.map(it => {
      const name = getItemDisplayName(it);
      const totalPrice = (it.inst_qty * (it.unit_price || 0)).toFixed(2);
      const values = [
        escapeXml(name),
        escapeXml(it.spec || ''),
        String(it.inst_qty),
        String(it.unit_price || ''),
        String(totalPrice),
      ];
      let vi = 0;
      return templateTr.replace(/<w:t[^>]*>([^<]*)<\/w:t>/g, (match) => {
        if (vi < values.length) {
          const replacement = match.replace(/>[^<]*</, `>${values[vi]}<`);
          vi++;
          return replacement;
        }
        return match;
      });
    });

    const grandTotal = mergedItems.reduce((sum, it) => sum + it.inst_qty * (it.unit_price || 0), 0).toFixed(2);
    let newTotalTr = totalTr;
    const totalValues = totalTr.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    if (totalValues.length > 0) {
      const lastT = totalValues[totalValues.length - 1];
      const updated = lastT.replace(/>[^<]*</, `>${escapeXml(String(grandTotal))}<`);
      newTotalTr = totalTr.replace(lastT, updated);
    }

    const beforeRows = trs.slice(0, headerIdx + 1);
    const afterRows = trs.slice(totalIdx + 1);
    const newRows = [...beforeRows, ...newTrs, newTotalTr, ...afterRows];

    const beforeTable = xml.substring(0, xml.indexOf(targetTable));
    const afterTable = xml.substring(xml.indexOf(targetTable) + targetTable.length);
    const newTable = targetTable.replace(trs.join(''), newRows.join(''));
    xml = beforeTable + newTable + afterTable;

    const now = new Date();
    const today = `${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}`;
    xml = xml.replace(/(<w:t[^>]*>)(\d{4}[./-]\d{1,2}[./-]\d{1,2})(<\/w:t>)/g, `$1${today}$3`);

    const appendix = buildImageAppendix({ sourceType: 'installation', sourceIds: ids, zip, xml, perRecordItems });
    if (appendix) { xml = appendix.modifiedDocXml; }

    const newZip = new AdmZip();
    for (const entry of zip.getEntries()) {
      if (entry.entryName === 'word/document.xml') {
        newZip.addFile(entry.entryName, Buffer.from(xml, 'utf-8'));
      } else if (appendix && entry.entryName === 'word/_rels/document.xml.rels') {
        newZip.addFile(entry.entryName, Buffer.from(appendix.modifiedRelsXml, 'utf-8'));
      } else if (appendix && appendix.needsContentTypeUpdate && entry.entryName === '[Content_Types].xml') {
        newZip.addFile(entry.entryName, Buffer.from(appendix.modifiedContentTypesXml, 'utf-8'));
      } else {
        newZip.addFile(entry.entryName, entry.getData());
      }
    }
    if (appendix) {
      for (const img of appendix.imageFiles) {
        newZip.addFile(img.zipPath, img.buffer);
      }
    }

    return saveAndOpen(
      newZip.toBuffer(),
      `项目验收单-${contract.name}-${ids.length}批.docx`,
      'docx',
      'Word'
    );
  });
}

module.exports = {
  registerWordHandlers,
  escapeXml,
  getItemDisplayName,
  getTemplatePath,
};
