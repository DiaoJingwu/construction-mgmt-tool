const { ipcMain, dialog, shell, app } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { query, run, runInTransaction, transaction } = require('./database');
const { getFilesDir, resolveAttachmentPath } = require('./paths');
const { buildImageAppendix } = require('./word-export-utils');

function getItemDisplayName(item) {
  if (item.is_supplement === 1) return '外:' + item.name;
  if (item.is_supplement === 2) return '补:' + item.name;
  return item.name;
}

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
      document: [{ name: '文档', extensions: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png', 'gif', 'webp'] }],
      all: [{ name: '所有文件', extensions: ['*'] }],
    };
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: filters[fileType] || filters.all,
    });
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle('file:saveFile', async (_event, src) => {
    const filesDir = getFilesDir();
    if (!fs.existsSync(filesDir)) {
      fs.mkdirSync(filesDir, { recursive: true });
    }
    const ext = path.extname(src);
    const filename = crypto.randomUUID() + ext;
    const destAbs = path.join(filesDir, filename);
    fs.copyFileSync(src, destAbs);
    // Return relative path so attachments.file_path is portable across machines.
    return path.posix.join('files', filename);
  });

  ipcMain.handle('file:readFile', async (_event, filePath) => {
    const abs = resolveAttachmentPath(filePath);
    if (!fs.existsSync(abs)) return null;
    const data = fs.readFileSync(abs);
    return { data: data.toString('base64'), ext: path.extname(abs) };
  });

  ipcMain.handle('file:deleteFile', async (_event, filePath) => {
    try {
      const abs = resolveAttachmentPath(filePath);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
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

  ipcMain.handle('excel:generateWorkbook', async (_event, { sheets, defaultName, validations }) => {
    let buf;

    if (validations && validations.length > 0) {
      // Use exceljs when data validation is needed (e.g., dropdown lists)
      const ExcelJS = require('exceljs');
      const wb = new ExcelJS.Workbook();

      for (const s of sheets) {
        const ws = wb.addWorksheet(s.name);
        // Write rows
        for (let r = 0; r < s.rows.length; r++) {
          for (let c = 0; c < s.rows[r].length; c++) {
            ws.getCell(r + 1, c + 1).value = s.rows[r][c];
          }
        }
        // Set column widths
        if (s.widths) {
          for (let i = 0; i < s.widths.length; i++) {
            ws.getColumn(i + 1).width = s.widths[i].wch;
          }
        }
        // Apply data validations for this sheet
        const sheetValidations = validations.filter(
          v => v.sheet === s.name || (!v.sheet && validations.length === 1)
        );
        for (const v of sheetValidations) {
          ws.dataValidations.add(v.range, {
            type: 'list',
            allowBlank: v.allowBlank !== false,
            formulae: [v.formulae],
          });
        }
      }

      buf = await wb.xlsx.writeBuffer();
    } else {
      // Use xlsx for simple exports without validation (existing behavior)
      const XLSX = require('xlsx');
      const wb = XLSX.utils.book_new();
      for (const s of sheets) {
        const ws = XLSX.utils.aoa_to_sheet(s.rows);
        if (s.widths) ws['!cols'] = s.widths;
        XLSX.utils.book_append_sheet(wb, ws, s.name);
      }
      buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    }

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
    // Attachments are stored as relative paths (files/<uuid>.<ext>); exported
    // documents are passed in as absolutes, which resolve to themselves.
    return shell.openPath(resolveAttachmentPath(filePath));
  });

  ipcMain.handle('shell:openExternal', (_event, url) => {
    return shell.openExternal(url);
  });

  ipcMain.handle('contract:update', async (_event, { id, fields }) => {
    const keys = Object.keys(fields).filter(k => fields[k] !== undefined);
    if (keys.length === 0) return { changes: 0 };
    const setClauses = keys.map(k => `${k} = ?`);
    const values = keys.map(k => fields[k]);
    return run(`UPDATE contracts SET ${setClauses.join(', ')} WHERE id = ?`, [...values, id]);
  });

  // --- Batch import handlers (shipment / installation) ---
  // Transaction callback must be synchronous — no async/await inside.
  ipcMain.handle('shipment:batchImport', async (_event, { contractId, imports }) => {
    return transaction(() => {
      // Validate: accumulated shipped qty across all imports must not exceed contract_qty
      const shippedAcc = {};
      const contractQtyMap = {};
      const itemNameMap = {};
      const errors = [];
      for (const imp of imports) {
        for (const item of imp.items) {
          if (item.quantity <= 0) continue;
          if (!(item.item_id in shippedAcc)) {
            const [shipRow] = query(
              `SELECT COALESCE(SUM(si.quantity), 0) as total FROM shipment_items si
               JOIN shipments s ON si.shipment_id = s.id
               WHERE s.contract_id = ? AND si.item_id = ?`,
              [contractId, item.item_id]
            );
            shippedAcc[item.item_id] = shipRow?.total || 0;
            const [ciRow] = query(
              'SELECT name, quantity FROM contract_items WHERE id = ?', [item.item_id]
            );
            contractQtyMap[item.item_id] = ciRow?.quantity || 0;
            itemNameMap[item.item_id] = ciRow?.name || item.item_id;
          }
          shippedAcc[item.item_id] += item.quantity;
          if (shippedAcc[item.item_id] > contractQtyMap[item.item_id]) {
            errors.push(
              `${itemNameMap[item.item_id]}：累计 ${shippedAcc[item.item_id]} > 合同量 ${contractQtyMap[item.item_id]}`
            );
          }
        }
      }
      if (errors.length > 0) {
        throw new Error('以下设备发货量超出合同量：\n' + errors.join('\n'));
      }

      let count = 0;
      for (const imp of imports) {
        const validItems = imp.items.filter(i => i.quantity > 0);
        if (validItems.length === 0) continue;

        const shipResult = runInTransaction(
          'INSERT INTO shipments (contract_id, record_date) VALUES (?, ?)',
          [contractId, imp.date]
        );
        const shipmentId = shipResult.lastInsertRowid;

        for (const item of validItems) {
          runInTransaction(
            'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
            [shipmentId, item.item_id, item.quantity]
          );
        }
        count++;
      }
      return { count };
    });
  });

  ipcMain.handle('installation:batchImport', async (_event, { contractId, imports }) => {
    return transaction(() => {
      // Validate: accumulated installed qty across all imports must not exceed shipped qty
      const installedAcc = {};
      const shippedTotalMap = {};
      const itemNameMap = {};
      const errors = [];
      for (const imp of imports) {
        for (const item of imp.items) {
          if (item.quantity <= 0) continue;
          if (!(item.item_id in installedAcc)) {
            const [shipRow] = query(
              `SELECT COALESCE(SUM(si.quantity), 0) as total FROM shipment_items si
               JOIN shipments s ON si.shipment_id = s.id
               WHERE s.contract_id = ? AND si.item_id = ?`,
              [contractId, item.item_id]
            );
            shippedTotalMap[item.item_id] = shipRow?.total || 0;
            const [instRow] = query(
              `SELECT COALESCE(SUM(ii.quantity), 0) as total FROM installation_items ii
               JOIN installations i ON ii.installation_id = i.id
               WHERE i.contract_id = ? AND ii.item_id = ?`,
              [contractId, item.item_id]
            );
            installedAcc[item.item_id] = instRow?.total || 0;
            const [ciRow] = query(
              'SELECT name FROM contract_items WHERE id = ?', [item.item_id]
            );
            itemNameMap[item.item_id] = ciRow?.name || item.item_id;
          }
          installedAcc[item.item_id] += item.quantity;
          if (installedAcc[item.item_id] > shippedTotalMap[item.item_id]) {
            errors.push(
              `${itemNameMap[item.item_id]}：累计安装 ${installedAcc[item.item_id]} > 已发货 ${shippedTotalMap[item.item_id]}`
            );
          }
        }
      }
      if (errors.length > 0) {
        throw new Error('以下设备安装量超出已发货量：\n' + errors.join('\n'));
      }

      let count = 0;
      for (const imp of imports) {
        const validItems = imp.items.filter(i => i.quantity > 0);
        if (validItems.length === 0) continue;

        const instResult = runInTransaction(
          'INSERT INTO installations (contract_id, record_date) VALUES (?, ?)',
          [contractId, imp.date]
        );
        const installationId = instResult.lastInsertRowid;

        for (const item of validItems) {
          runInTransaction(
            'INSERT INTO installation_items (installation_id, item_id, quantity) VALUES (?, ?, ?)',
            [installationId, item.item_id, item.quantity]
          );
        }
        count++;
      }
      return { count };
    });
  });

  ipcMain.handle('excel:generateRequisition', async (_event, { contractId, shipmentId }) => {
    const ExcelJS = require('exceljs');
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
      `SELECT si.quantity AS ship_qty, ci.* FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       WHERE si.shipment_id = ?
       ORDER BY CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, ci.sort_order, ci.id`,
      [shipmentId]
    );
    const validItems = items.filter(it => it.ship_qty > 0);
    if (!validItems.length) throw new Error('无有效明细');

    // Load template with exceljs (preserves cell formatting: borders, fills, fonts)
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fs.readFileSync(templatePath));
    const ws = wb.getWorksheet(1);

    // Locate header row (contains "序号") and footer row (contains "填表人")
    let headerRowNum = -1;
    let footerRowNum = -1;
    ws.eachRow((row, rowNum) => {
      row.eachCell((cell) => {
        const v = String(cell.value || '');
        if (v.includes('序号')) headerRowNum = rowNum;
        if (rowNum > headerRowNum && footerRowNum < 0 && v.includes('填表人')) footerRowNum = rowNum;
      });
    });
    if (headerRowNum < 0) throw new Error('模板格式错误：找不到表头行');
    if (footerRowNum < 0) throw new Error('模板格式错误：找不到填表人行');

    // 扫描表头定位日期列下标——按 label 定位，避免模板列顺序变化带来的耦合
    const dateColIdx = {}; // { delivery: colNum, entry: colNum }
    ws.getRow(headerRowNum).eachCell((cell, colNum) => {
      const v = String(cell.value || '');
      if (v.includes('设备材料到货日期')) dateColIdx.delivery = colNum;
      if (v.includes('施工服务进场日期')) dateColIdx.entry = colNum;
    });

    // Update metadata rows (rows 2 to headerRowNum-1 in 1-indexed exceljs)
    const metaLabels = ['项目名称及编号', '销售合同编号', '签约单位', '配送地址', '收货联系人'];
    const metaValues = [
      contract.name, contract.contract_no, contract.signing_org,
      contract.delivery_address, contract.contact_person,
    ];
    for (let r = 2; r < headerRowNum; r++) {
      const row = ws.getRow(r);
      const labelCell = row.getCell(1);
      const label = String(labelCell.value || '');
      for (let mi = 0; mi < metaLabels.length; mi++) {
        if (label.includes(metaLabels[mi]) && metaValues[mi]) {
          row.getCell(3).value = metaValues[mi]; // col 3 = C (merged C-J for value)
        }
      }
    }

    // Capture template data row styles before deletion
    const templateRowNum = headerRowNum + 1;
    const templateRow = ws.getRow(templateRowNum);
    const templateCells = [];
    templateRow.eachCell((cell, colNum) => {
      templateCells.push({
        col: colNum,
        style: JSON.parse(JSON.stringify(cell.style || {})),
        numFmt: cell.numFmt,
      });
    });
    const templateHeight = templateRow.height;

    // Unmerge any merged cells in the data area before spliceRows
    // (reference template may have vertical merges like B8:B11 for category grouping)
    const merges = (ws.model.merges || []).slice();
    ws.model.merges = merges.filter(m => {
      const mStr = typeof m === 'string' ? m : (m.range || String(m));
      const match = mStr.match(/^[A-Z]+(\d+):[A-Z]+(\d+)$/i);
      if (match) {
        const startRow = parseInt(match[1]);
        const endRow = parseInt(match[2]);
        // Keep merge only if it's entirely above the data area
        if (startRow >= templateRowNum || endRow >= templateRowNum) {
          return false; // remove merges that touch data rows
        }
      }
      return true;
    });

    // Delete old data rows (from headerRowNum+1 to footerRowNum-1)
    const oldDataCount = footerRowNum - headerRowNum - 1;
    ws.spliceRows(templateRowNum, oldDataCount);

    // Insert new data rows with template styles.
    // 日期列（设备材料到货日期 / 施工服务进场日期）由 label-scan 在下方单独写入，
    // 此处仅填入基础列（序号/category/名称/规格/单位/数量）。
    const newDataRows = validItems.map((it, i) => {
      const name = getItemDisplayName(it);
      return [
        i + 1, it.category || '', name, '', it.spec || '', it.unit || '',
        it.ship_qty,
      ];
    });

    for (let i = 0; i < newDataRows.length; i++) {
      const insertPos = templateRowNum + i;
      ws.spliceRows(insertPos, 0, []); // insert one empty row
      const newRow = ws.getRow(insertPos);
      // Copy template cell styles
      for (const tc of templateCells) {
        const cell = newRow.getCell(tc.col);
        cell.style = tc.style;
        if (tc.numFmt) cell.numFmt = tc.numFmt;
      }
      newRow.height = templateHeight;
      // Set values
      for (let ci = 0; ci < newDataRows[i].length; ci++) {
        newRow.getCell(ci + 1).value = newDataRows[i][ci];
      }
    }

    // 按 label-scan 把两个可选日期写回每个数据行的对应列；不填则留空，不回退 record_date
    const dataStartRow = headerRowNum + 1;
    for (let i = 0; i < validItems.length; i++) {
      const row = ws.getRow(dataStartRow + i);
      if (dateColIdx.delivery && shipment.delivery_date) {
        row.getCell(dateColIdx.delivery).value = formatDate(shipment.delivery_date);
      }
      if (dateColIdx.entry && shipment.service_entry_date) {
        row.getCell(dateColIdx.entry).value = formatDate(shipment.service_entry_date);
      }
    }

    // Update footer rows (after data insertion, footers shifted by newDataRows.length - oldDataCount)
    const footerShift = newDataRows.length - oldDataCount;
    const footer1RowNum = footerRowNum + footerShift;      // 填表人 row
    const footer2RowNum = footerRowNum + footerShift + 1;  // 填表日期 row
    const footer1 = ws.getRow(footer1RowNum);
    const footer2 = ws.getRow(footer2RowNum);

    // 填表人 value is in col 10 (J) — cell to the right of the label
    footer1.eachCell((cell, colNum) => {
      if (String(cell.value || '').includes('填表人')) {
        footer1.getCell(colNum + 1).value = contract.our_rep || '';
      }
    });
    // 填表日期 value
    footer2.eachCell((cell, colNum) => {
      if (String(cell.value || '').includes('填表日期')) {
        footer2.getCell(colNum + 1).value = formatDate(shipment.record_date);
      }
    });

    // Save
    const buf = await wb.xlsx.writeBuffer();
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
      `SELECT si.quantity AS ship_qty, ci.* FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       WHERE si.shipment_id IN (${placeholders})
       ORDER BY CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, ci.sort_order, ci.id`,
      shipmentIds
    );

    // Merge same item_id — sum ship_qty across selected shipments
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
    const markerOrder = (v) => v === 1 ? 2 : v === 2 ? 1 : 0;
    const mergedItems = Object.values(merged).sort(
      (a, b) => (markerOrder(a.is_supplement) - markerOrder(b.is_supplement)) || (a.sort_order - b.sort_order)
    );
    if (!mergedItems.length) throw new Error('无有效明细');

    // --- Per-record items for appendix ---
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
      shipmentIds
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
    // Assign sequence numbers within each record
    for (const items of Object.values(perRecordItems)) {
      items.forEach((it, idx) => { it.seq = idx + 1; });
    }
    // --- End per-record items ---

    // Read and modify docx
    const zip = new AdmZip(templatePath);
    let xml = zip.readAsText('word/document.xml');

    // Replace info table metadata
    const metaFields = [
      ['甲方单位名称', contract.client_name],
      ['所在项目名称', contract.name],
      ['甲方收货人', contract.contact_person],
      ['负责人', contract.our_rep],        // template has "乙方"+"负责人" in separate <w:t>, match on "负责人"
      ['合同编号', contract.contract_no],
      ['项目地址', contract.delivery_address],
      ['项目概况', contract.project_overview],
    ];

    // Replace info table metadata — position-based, applied in reverse order
    const allWtRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    const wtEntries = [];
    let wtEntry;
    while ((wtEntry = allWtRegex.exec(xml)) !== null) {
      wtEntries.push({ pos: wtEntry.index, full: wtEntry[0], text: wtEntry[1] });
    }

    // Collect replacements (pos, oldMatch, newMatch)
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

    // Apply from end to start so positions stay valid
    replacements.sort((a, b) => b.pos - a.pos);
    for (const rep of replacements) {
      xml = xml.substring(0, rep.pos) + rep['new'] + xml.substring(rep.pos + rep.old.length);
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

    // Parse rows — find header (设备名称), template data row, and 合计 row positions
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

    const templateTr = trs[headerIdx + 1]; // first data row after header — used as template
    const totalTr = trs[totalIdx];          // 合计 row

    // Build new data rows from template
    const newTrs = mergedItems.map(it => {
      const name = getItemDisplayName(it);
      const totalPrice = (it.ship_qty * (it.unit_price || 0)).toFixed(2);
      let tr = templateTr;
      // Replace text content in order: name, spec, quantity, unit_price, total_price
      const values = [
        escapeXml(name),
        escapeXml(it.spec || ''),
        String(it.ship_qty),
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
    const grandTotal = mergedItems.reduce((sum, it) => sum + it.ship_qty * (it.unit_price || 0), 0).toFixed(2);
    let newTotalTr = totalTr;
    const totalValues = totalTr.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    if (totalValues.length > 0) {
      const lastT = totalValues[totalValues.length - 1];
      const updated = lastT.replace(/>[^<]*</, `>${escapeXml(String(grandTotal))}<`);
      newTotalTr = totalTr.replace(lastT, updated);
    }

    // Reassemble table — preserve info rows before header and signature rows after 合计
    const beforeRows = trs.slice(0, headerIdx + 1);      // info rows + header (keep unchanged)
    const afterRows = trs.slice(totalIdx + 1);            // signature rows after 合计 (keep unchanged)
    const newRows = [...beforeRows, ...newTrs, newTotalTr, ...afterRows];

    const beforeTable = xml.substring(0, xml.indexOf(targetTable));
    const afterTable = xml.substring(xml.indexOf(targetTable) + targetTable.length);
    const newTable = targetTable.replace(trs.join(''), newRows.join(''));

    xml = beforeTable + newTable + afterTable;

    // Replace signature dates with current date in YYYY.M.D format
    const now = new Date();
    const today = `${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}`;
    const dateRegex = /(<w:t[^>]*>)(\d{4}[./-]\d{1,2}[./-]\d{1,2})(<\/w:t>)/g;
    xml = xml.replace(dateRegex, `$1${today}$3`);

    // ---- Image appendix ----
    const appendix = buildImageAppendix({ sourceType: 'shipment', sourceIds: shipmentIds, zip, xml, perRecordItems });
    if (appendix) { xml = appendix.modifiedDocXml; }
    // ---- End image appendix ----

    // Repack
    const newZip = new AdmZip();
    const entries = zip.getEntries();
    for (const entry of entries) {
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
    // Add image binary files
    if (appendix) {
      for (const img of appendix.imageFiles) {
        newZip.addFile(img.zipPath, img.buffer);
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

  ipcMain.handle('word:generateAcceptance', async (_event, { contractId, installationIds }) => {
    if (!installationIds || !installationIds.length) throw new Error('请选择至少一条安装记录');

    const AdmZip = require('adm-zip');
    const templatePath = getTemplatePath('项目验收单模板.docx');
    if (!fs.existsSync(templatePath)) {
      throw new Error('模板文件缺失，请联系管理员');
    }

    // Query data
    const contracts = query('SELECT * FROM contracts WHERE id = ?', [contractId]);
    if (!contracts.length) throw new Error('合同不存在');
    const contract = contracts[0];

    const placeholders = installationIds.map(() => '?').join(',');
    const installations = query(
      `SELECT * FROM installations WHERE id IN (${placeholders})`,
      installationIds
    );

    const items = query(
      `SELECT ii.quantity AS inst_qty, ci.* FROM installation_items ii
       JOIN contract_items ci ON ii.item_id = ci.id
       WHERE ii.installation_id IN (${placeholders})
       ORDER BY CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, ci.sort_order, ci.id`,
      installationIds
    );

    // Merge same item_id — sum inst_qty across selected installations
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
    const markerOrder = (v) => v === 1 ? 2 : v === 2 ? 1 : 0;
    const mergedItems = Object.values(merged).sort(
      (a, b) => (markerOrder(a.is_supplement) - markerOrder(b.is_supplement)) || (a.sort_order - b.sort_order)
    );
    if (!mergedItems.length) throw new Error('无有效明细');

    // Calculate acceptance amount
    const acceptanceAmount = mergedItems.reduce(
      (sum, it) => sum + it.inst_qty * (it.unit_price || 0), 0
    ).toFixed(2);

    // --- Per-record items for appendix ---
    const perRecordInstallRows = query(
      `SELECT ii.installation_id, ii.quantity, ii.remark AS install_remark,
              ci.name, ci.spec, ci.unit, ci.is_supplement, ci.sort_order
       FROM installation_items ii
       JOIN contract_items ci ON ii.item_id = ci.id
       WHERE ii.installation_id IN (${placeholders}) AND ii.quantity > 0
       ORDER BY ii.installation_id,
         CASE ci.is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END,
         ci.sort_order, ci.id`,
      installationIds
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
    // Assign sequence numbers within each record
    for (const items of Object.values(perRecordItems)) {
      items.forEach((it, idx) => { it.seq = idx + 1; });
    }
    // --- End per-record items ---

    // Read and modify docx
    const zip = new AdmZip(templatePath);
    let xml = zip.readAsText('word/document.xml');

    // Replace info table metadata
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

    // Replace info table metadata — position-based, applied in reverse order
    const allWtRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    const wtEntries = [];
    let wtEntry;
    while ((wtEntry = allWtRegex.exec(xml)) !== null) {
      wtEntries.push({ pos: wtEntry.index, full: wtEntry[0], text: wtEntry[1] });
    }

    // Collect replacements (pos, oldMatch, newMatch)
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

    // Apply from end to start so positions stay valid
    replacements.sort((a, b) => b.pos - a.pos);
    for (const rep of replacements) {
      xml = xml.substring(0, rep.pos) + rep['new'] + xml.substring(rep.pos + rep.old.length);
    }

    // Find 收货清单 table and replace data rows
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

    // Parse rows — find header (设备名称), template data row, and 合计 row positions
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

    const templateTr = trs[headerIdx + 1]; // first data row after header — used as template
    const totalTr = trs[totalIdx];          // 合计 row

    // Build new data rows from template
    const newTrs = mergedItems.map(it => {
      const name = getItemDisplayName(it);
      const totalPrice = (it.inst_qty * (it.unit_price || 0)).toFixed(2);
      let tr = templateTr;
      // Replace text content in order: name, spec, quantity, unit_price, total_price
      const values = [
        escapeXml(name),
        escapeXml(it.spec || ''),
        String(it.inst_qty),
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
    const grandTotal = mergedItems.reduce((sum, it) => sum + it.inst_qty * (it.unit_price || 0), 0).toFixed(2);
    let newTotalTr = totalTr;
    const totalValues = totalTr.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    if (totalValues.length > 0) {
      const lastT = totalValues[totalValues.length - 1];
      const updated = lastT.replace(/>[^<]*</, `>${escapeXml(String(grandTotal))}<`);
      newTotalTr = totalTr.replace(lastT, updated);
    }

    // Reassemble table
    const beforeRows = trs.slice(0, headerIdx + 1);
    const afterRows = trs.slice(totalIdx + 1);
    const newRows = [...beforeRows, ...newTrs, newTotalTr, ...afterRows];

    const beforeTable = xml.substring(0, xml.indexOf(targetTable));
    const afterTable = xml.substring(xml.indexOf(targetTable) + targetTable.length);
    const newTable = targetTable.replace(trs.join(''), newRows.join(''));

    xml = beforeTable + newTable + afterTable;

    // Replace signature dates with current date in YYYY.M.D format
    const now = new Date();
    const today = `${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}`;
    const dateRegex = /(<w:t[^>]*>)(\d{4}[./-]\d{1,2}[./-]\d{1,2})(<\/w:t>)/g;
    xml = xml.replace(dateRegex, `$1${today}$3`);

    // ---- Image appendix ----
    const appendix = buildImageAppendix({ sourceType: 'installation', sourceIds: installationIds, zip, xml, perRecordItems });
    if (appendix) { xml = appendix.modifiedDocXml; }
    // ---- End image appendix ----

    // Repack
    const newZip = new AdmZip();
    const entries = zip.getEntries();
    for (const entry of entries) {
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
    // Add image binary files
    if (appendix) {
      for (const img of appendix.imageFiles) {
        newZip.addFile(img.zipPath, img.buffer);
      }
    }
    const buf = newZip.toBuffer();

    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Word 文件', extensions: ['docx'] }],
      defaultPath: `项目验收单-${contract.name}-${installationIds.length}批.docx`,
    });
    if (result.canceled) return null;
    fs.writeFileSync(result.filePath, buf);
    shell.openPath(result.filePath);
    return result.filePath;
  });

  // Batch export outsource detail to Excel
  ipcMain.handle('excel:generateOutsourceDetail', async (_event, { contractId, orderIds }) => {
    if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
      throw new Error('orderIds is required and must be a non-empty array');
    }

    // Query contract name for file naming
    const [contract] = query('SELECT name FROM contracts WHERE id = ?', [contractId]);
    if (!contract) throw new Error('Contract not found');
    const contractName = contract.name;

    // Query all items from selected orders, joined with order metadata
    const placeholders = orderIds.map(() => '?').join(',');
    const rows = query(
      `SELECT oi.*, o.outsourcer, o.order_date, o.remark AS order_remark
       FROM outsource_items oi
       JOIN outsource_orders o ON oi.order_id = o.id
       WHERE oi.order_id IN (${placeholders})
         AND oi.quantity > 0
       ORDER BY o.outsourcer, o.order_date, oi.id`,
      orderIds
    );

    if (rows.length === 0) throw new Error('没有可导出的明细数据');

    // Determine if multi-company
    const companies = [...new Set(rows.map(r => r.outsourcer))];
    const multiCompany = companies.length > 1;

    // Format order_date as YYYY/M/D
    function fmtDate(dateStr) {
      if (!dateStr) return '';
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
    }

    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('外协明细');

    const headers = multiCompany
      ? ['外协单位', '类别', '项目名称', '数量', '单价', '金额', '规格型号', '单位', '施工日期', '备注']
      : ['类别', '项目名称', '数量', '单价', '金额', '规格型号', '单位', '施工日期', '备注'];

    const widths = multiCompany
      ? [{ wch: 18.8 }, { wch: 12.8 }, { wch: 18.8 }, { wch: 10.8 }, { wch: 10.8 }, { wch: 12.8 }, { wch: 14.8 }, { wch: 6.8 }, { wch: 12.8 }, { wch: 20.8 }]
      : [{ wch: 12.8 }, { wch: 18.8 }, { wch: 10.8 }, { wch: 10.8 }, { wch: 12.8 }, { wch: 14.8 }, { wch: 6.8 }, { wch: 12.8 }, { wch: 20.8 }];

    // Header row
    const headerRow = ws.getRow(1);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'SimSun', size: 12 };
    });

    // Data rows
    for (let i = 0; i < rows.length; i++) {
      const row = ws.getRow(i + 2);
      const r = rows[i];
      const amount = Number(r.quantity || 0) * Number(r.unit_price || 0);
      const dateStr = fmtDate(r.order_date);
      const values = multiCompany
        ? [r.outsourcer, r.category, r.name, r.quantity, r.unit_price, amount, r.spec || '', r.unit || '', dateStr, r.remark || '']
        : [r.category, r.name, r.quantity, r.unit_price, amount, r.spec || '', r.unit || '', dateStr, r.remark || ''];

      values.forEach((v, j) => {
        const cell = row.getCell(j + 1);
        cell.value = v;
        cell.font = { name: 'SimSun', size: 12 };
      });

      // Apply date format to 施工日期 column
      const dateCol = multiCompany ? 9 : 8;
      row.getCell(dateCol).numFmt = 'yyyy/m/d;@';
    }

    // SUM formula row
    const sumRowNum = rows.length + 2;
    const sumRow = ws.getRow(sumRowNum);
    const amountColLetter = multiCompany ? 'F' : 'E';
    const labelCol = multiCompany ? 5 : 4;

    const labelCell = sumRow.getCell(labelCol);
    labelCell.value = '合计';
    labelCell.font = { name: 'SimSun', size: 12 };

    const sumCell = sumRow.getCell(multiCompany ? 6 : 5);
    sumCell.value = { formula: `SUM(${amountColLetter}2:${amountColLetter}${rows.length + 1})` };
    sumCell.font = { name: 'SimSun', size: 12 };

    // Set column widths
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w.wch; });

    // File naming
    let defaultName;
    if (companies.length === 1) {
      const dates = rows.map(r => r.order_date).sort();
      const minDate = dates[0];
      const maxDate = dates[dates.length - 1];
      const dateRange = minDate === maxDate ? fmtDate(minDate) : `${fmtDate(minDate)}~${fmtDate(maxDate)}`;
      defaultName = `${companies[0]}_${dateRange}_外协明细.xlsx`;
    } else {
      const today = new Date().toISOString().slice(0, 10);
      defaultName = `${contractName}_外协明细汇总_${today}.xlsx`;
    }

    // Show save dialog
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }],
      defaultPath: defaultName,
    });
    if (result.canceled) return null;

    const buf = await wb.xlsx.writeBuffer();
    fs.writeFileSync(result.filePath, buf);
    shell.openPath(result.filePath);
    return result.filePath;
  });
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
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
