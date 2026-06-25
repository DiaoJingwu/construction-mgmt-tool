const { ipcMain, dialog, shell, app } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { query, run } = require('./database');

function registerIpcHandlers() {
  ipcMain.handle('db:query', (_event, sql, params) => {
    return query(sql, params);
  });

  ipcMain.handle('db:run', (_event, sql, params) => {
    return run(sql, params);
  });

  ipcMain.handle('file:selectFiles', async (_event, fileType) => {
    const filters = {
      image: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }],
      pdf: [{ name: 'PDF', extensions: ['pdf'] }],
      all: [{ name: '所有文件', extensions: ['*'] }],
    };
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: filters[fileType] || filters.all,
    });
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle('file:saveFile', async (_event, src) => {
    const userDataDir = process.env.APPDATA
      ? path.join(process.env.APPDATA, 'construction-mgmt-tool', 'files')
      : path.join(__dirname, '..', '..', 'uploads');
    if (!fs.existsSync(userDataDir)) {
      fs.mkdirSync(userDataDir, { recursive: true });
    }
    const ext = path.extname(src);
    const filename = crypto.randomUUID() + ext;
    const dest = path.join(userDataDir, filename);
    fs.copyFileSync(src, dest);
    return dest;
  });

  ipcMain.handle('file:readFile', async (_event, filePath) => {
    if (!fs.existsSync(filePath)) return null;
    const data = fs.readFileSync(filePath);
    return { data: data.toString('base64'), ext: path.extname(filePath) };
  });

  ipcMain.handle('file:deleteFile', async (_event, filePath) => {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('dialog:selectExcel', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }],
    });
    if (result.canceled) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:saveFile', async (_event, { data, defaultName, filters }) => {
    const result = await dialog.showSaveDialog({
      filters: filters || [{ name: '所有文件', extensions: ['*'] }],
      defaultPath: defaultName || 'export',
    });
    if (result.canceled) return null;
    const buffer = Buffer.from(data, 'base64');
    fs.writeFileSync(result.filePath, buffer);
    return result.filePath;
  });

  ipcMain.handle('excel:generateWorkbook', async (_event, { sheets, defaultName }) => {
    const XLSX = require('xlsx');
    const wb = XLSX.utils.book_new();
    for (const s of sheets) {
      const ws = XLSX.utils.aoa_to_sheet(s.rows);
      if (s.widths) ws['!cols'] = s.widths;
      XLSX.utils.book_append_sheet(wb, ws, s.name);
    }
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }],
      defaultPath: defaultName || 'export.xlsx',
    });
    if (result.canceled) return null;
    fs.writeFileSync(result.filePath, buf);
    return result.filePath;
  });

  ipcMain.handle('excel:parseWorkbook', async (_event, filePath) => {
    const XLSX = require('xlsx');
    const buf = fs.readFileSync(filePath);
    const wb = XLSX.read(buf, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet, { header: 1 });
  });

  ipcMain.handle('shell:openPath', (_event, filePath) => {
    return shell.openPath(filePath);
  });

  ipcMain.handle('contract:update', async (_event, { id, fields }) => {
    const keys = Object.keys(fields).filter(k => fields[k] !== undefined);
    if (keys.length === 0) return { changes: 0 };
    const setClauses = keys.map(k => `${k} = ?`);
    const values = keys.map(k => fields[k]);
    return run(`UPDATE contracts SET ${setClauses.join(', ')} WHERE id = ?`, [...values, id]);
  });

  ipcMain.handle('excel:generateRequisition', async (_event, { contractId, shipmentId }) => {
    const XLSX = require('xlsx');
    const templatePath = getTemplatePath('请购单模板.xlsx');
    if (!fs.existsSync(templatePath)) {
      throw new Error('模板文件缺失，请联系管理员');
    }

    // Query data
    const contracts = query('SELECT * FROM contracts WHERE id = ?', [contractId]);
    if (!contracts.length) throw new Error('合同不存在');
    const contract = contracts[0];

    const shipments = query('SELECT * FROM shipments WHERE id = ?', [shipmentId]);
    if (!shipments.length) throw new Error('发货记录不存在');
    const shipment = shipments[0];

    const items = query(
      `SELECT si.quantity, ci.* FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       WHERE si.shipment_id = ?
       ORDER BY ci.is_supplement, ci.sort_order, ci.id`,
      [shipmentId]
    );
    const validItems = items.filter(it => it.quantity > 0);
    if (!validItems.length) throw new Error('无有效明细');

    // Read template
    const wb = XLSX.readFile(templatePath);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const merges = ws['!merges'] || [];
    const cols = ws['!cols'] || [];
    let aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });

    // Locate data area
    const headerRow = aoa.findIndex(row => row && row.some(cell => String(cell || '').includes('序号')));
    if (headerRow < 0) throw new Error('模板格式错误：找不到表头行');
    const dataStart = headerRow + 1;
    const dataEnd = aoa.findIndex((row, i) => i > headerRow && row && row.some(cell => String(cell || '').includes('填表人')));
    if (dataEnd < 0) throw new Error('模板格式错误：找不到填表人行');

    // Build new data rows
    const newDataRows = validItems.map((it, i) => {
      const name = it.is_supplement ? `补:${it.name}` : it.name;
      return [
        i + 1, it.category || '', name, '', it.spec || '', it.unit || '',
        it.quantity, shipment.record_date, '', it.is_supplement ? '补项' : '',
      ];
    });

    // Update metadata rows
    const metaUpdates = {
      '项目名称及编号': contract.name || '',
      '销售合同编号': contract.contract_no || '',
      '签约单位': contract.signing_org || '',
      '配送地址': contract.delivery_address || '',
      '收货联系人': contract.contact_person || '',
    };

    for (let i = 1; i < headerRow; i++) {
      const row = aoa[i];
      if (!row) continue;
      for (const [label, value] of Object.entries(metaUpdates)) {
        if (row.some(cell => String(cell || '').includes(label))) {
          // Find the value cell (first non-label cell to the right)
          for (let j = 1; j < row.length; j++) {
            if (!row[j] || String(row[j]).trim() === '') {
              row[j] = value;
              break;
            }
            // Overwrite existing value
            if (j > 1 && !String(row[0] || '').includes(label)) break;
          }
        }
      }
    }

    // Update 填表人
    const footerRow = aoa[dataEnd];
    if (footerRow) {
      for (let j = 0; j < footerRow.length; j++) {
        const cell = String(footerRow[j] || '');
        if (cell.includes('填表人')) {
          // Set value after the label
          if (j + 1 < footerRow.length) footerRow[j + 1] = contract.our_rep || '';
        }
        if (cell.includes('填表日期')) {
          if (j + 1 < footerRow.length) footerRow[j + 1] = shipment.record_date || '';
        }
      }
    }

    // Replace data area
    const deletedCount = dataEnd - dataStart;
    aoa.splice(dataStart, deletedCount, ...newDataRows);

    // Adjust merge cell indices
    const rowDelta = newDataRows.length - deletedCount;
    const adjustedMerges = merges.map(m => {
      const adjusted = { s: { c: m.s.c, r: m.s.r }, e: { c: m.e.c, r: m.e.r } };
      if (m.s.r >= dataEnd) { adjusted.s.r += rowDelta; adjusted.e.r += rowDelta; }
      return adjusted;
    });

    // Write back
    const newWs = XLSX.utils.aoa_to_sheet(aoa);
    newWs['!merges'] = adjustedMerges;
    newWs['!cols'] = cols;
    wb.Sheets[wb.SheetNames[0]] = newWs;

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const defaultName = `请购单-${contract.name}-${shipment.record_date}.xlsx`;
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }],
      defaultPath: defaultName,
    });
    if (result.canceled) return null;
    fs.writeFileSync(result.filePath, buf);
    shell.openPath(result.filePath);
    return result.filePath;
  });

  ipcMain.handle('word:generateConfirmation', async (_event, { contractId, shipmentIds }) => {
    if (!shipmentIds || !shipmentIds.length) throw new Error('请选择至少一条发货记录');

    const AdmZip = require('adm-zip');
    const templatePath = getTemplatePath('到货确认单模板.docx');
    if (!fs.existsSync(templatePath)) {
      throw new Error('模板文件缺失，请联系管理员');
    }

    // Query data
    const contracts = query('SELECT * FROM contracts WHERE id = ?', [contractId]);
    if (!contracts.length) throw new Error('合同不存在');
    const contract = contracts[0];

    const placeholders = shipmentIds.map(() => '?').join(',');
    const shipments = query(
      `SELECT * FROM shipments WHERE id IN (${placeholders})`,
      shipmentIds
    );

    const items = query(
      `SELECT si.quantity, ci.* FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       WHERE si.shipment_id IN (${placeholders})
       ORDER BY ci.is_supplement, ci.sort_order, ci.id`,
      shipmentIds
    );

    // Merge same item_id
    const merged = {};
    for (const it of items) {
      if (it.quantity <= 0) continue;
      const key = it.item_id || it.id;
      if (merged[key]) {
        merged[key].quantity += it.quantity;
      } else {
        merged[key] = { ...it };
      }
    }
    const mergedItems = Object.values(merged).sort(
      (a, b) => (a.is_supplement - b.is_supplement) || (a.sort_order - b.sort_order)
    );
    if (!mergedItems.length) throw new Error('无有效明细');

    // Read and modify docx
    const zip = new AdmZip(templatePath);
    let xml = zip.readAsText('word/document.xml');

    // Replace info table metadata
    const metaFields = [
      ['甲方单位名称', contract.client_name],
      ['所在项目名称', contract.name],
      ['甲方收货人', contract.contact_person],
      ['乙方负责人', contract.our_rep],
      ['合同编号', contract.contract_no],
      ['项目地址', contract.delivery_address],
      ['项目概况', contract.project_overview],
    ];

    for (const [label, value] of metaFields) {
      if (!value) continue;
      // Find <w:t> containing the label, then replace next empty <w:t>
      const labelRegex = new RegExp(
        `(<w:t[^>]*>)${escapeXmlRegExp(label)}(</w:t>)([\\s\\S]*?)(<w:t[^>]*>)\\s*(</w:t>)`,
        'i'
      );
      xml = xml.replace(labelRegex, (match, tOpen, tText, tClose, between, nextTOpen, nextTClose) => {
        return `${tOpen}${tText}${tClose}${between}${nextTOpen}${escapeXml(value)}${nextTClose}`;
      });
    }

    // Find 收货清单 table and replace data rows
    // Locate the table containing "设备名称"
    const tableMatch = xml.match(/<w:tbl[\s\S]*?<\/w:tbl>/g);
    if (!tableMatch) throw new Error('模板格式错误：找不到表格');

    let targetTable = null;
    for (const tbl of tableMatch) {
      if (tbl.includes('设备名称')) {
        targetTable = tbl;
        break;
      }
    }
    if (!targetTable) throw new Error('模板格式错误：找不到收货清单表格');

    // Parse rows
    const trRegex = /<w:tr[\s\S]*?<\/w:tr>/g;
    const trs = targetTable.match(trRegex);
    if (!trs || trs.length < 3) throw new Error('模板格式错误：表格行数不足');

    const headerTr = trs[0];  // "设备名称" header row
    const templateTr = trs[1]; // first data row as template
    const totalTr = trs[trs.length - 1]; // 合计 row

    // Build new data rows
    const newTrs = mergedItems.map(it => {
      const name = it.is_supplement ? `补:${it.name}` : it.name;
      const totalPrice = (it.quantity * (it.unit_price || 0)).toFixed(2);
      let tr = templateTr;
      // Replace text content in order: name, spec, quantity, unit_price, total_price
      const values = [
        escapeXml(name),
        escapeXml(it.spec || ''),
        String(it.quantity),
        String(it.unit_price || ''),
        String(totalPrice),
      ];
      let vi = 0;
      tr = tr.replace(/<w:t[^>]*>([^<]*)<\/w:t>/g, (match) => {
        if (vi < values.length) {
          const replacement = match.replace(/>[^<]*</, `>${values[vi]}<`);
          vi++;
          return replacement;
        }
        return match;
      });
      return tr;
    });

    // Update 合计 row with total
    const grandTotal = mergedItems.reduce((sum, it) => sum + it.quantity * (it.unit_price || 0), 0).toFixed(2);
    let newTotalTr = totalTr;
    const totalValues = totalTr.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    if (totalValues.length > 0) {
      const lastT = totalValues[totalValues.length - 1];
      const updated = lastT.replace(/>[^<]*</, `>${escapeXml(String(grandTotal))}<`);
      newTotalTr = totalTr.replace(lastT, updated);
    }

    // Reassemble table
    const beforeTable = xml.substring(0, xml.indexOf(targetTable));
    const afterTable = xml.substring(xml.indexOf(targetTable) + targetTable.length);
    const newTable = targetTable.replace(trs.join(''), [headerTr, ...newTrs, newTotalTr].join(''));

    xml = beforeTable + newTable + afterTable;

    // Replace signature dates with current date
    const today = new Date().toISOString().slice(0, 10);
    // Find date patterns in signature area and replace
    const dateRegex = /(<w:t[^>]*>)(\d{4}[./-]\d{1,2}[./-]\d{1,2})(<\/w:t>)/g;
    xml = xml.replace(dateRegex, `$1${today}$3`);

    // Repack
    const newZip = new AdmZip();
    const entries = zip.getEntries();
    for (const entry of entries) {
      if (entry.entryName === 'word/document.xml') {
        newZip.addFile(entry.entryName, Buffer.from(xml, 'utf-8'));
      } else {
        newZip.addFile(entry.entryName, entry.getData());
      }
    }
    const buf = newZip.toBuffer();

    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Word 文件', extensions: ['docx'] }],
      defaultPath: `到货确认单-${contract.name}-${shipmentIds.length}批.docx`,
    });
    if (result.canceled) return null;
    fs.writeFileSync(result.filePath, buf);
    shell.openPath(result.filePath);
    return result.filePath;
  });
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeXmlRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getTemplatePath(filename) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'templates', filename);
  }
  return path.join(__dirname, '..', '..', 'src', 'templates', filename);
}

module.exports = { registerIpcHandlers, escapeXml };
