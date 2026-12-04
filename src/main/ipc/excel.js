/**
 * ipc/excel.js — Excel 导入 / 导出 handler（R2 校验）
 *
 * excel:parseWorkbook 读的是用户经系统对话框选出的外部 Excel 文件，
 * 本就在 data 目录外 —— 走 requireExternalExcelPath（绝对路径 + 扩展名白名单 + 文件存在），
 * 不适用 R3 的 data 目录边界（否则导入功能直接不可用）。
 */

const { ipcMain, dialog, shell, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { query } = require('../database');
const { authorizePath } = require('./files');
const {
  requireInt,
  requireIntArray,
  requireArray,
  requireObject,
  requireString,
  requireExternalExcelPath,
  sanitizeFileName,
} = require('./validate');

function getItemDisplayName(item) {
  if (item.is_supplement === 1) return '外:' + item.name;
  if (item.is_supplement === 2) return '补:' + item.name;
  return item.name;
}

function getTemplatePath(filename) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'templates', filename);
  }
  return path.join(__dirname, '..', '..', '..', 'src', 'templates', filename);
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

/** 单元格允许的类型。 */
const CELL_TYPES = ['string', 'number', 'boolean'];
const MAX_SHEETS = 20;
const MAX_TOTAL_ROWS = 100000;

function validateSheets(sheets, name) {
  const arr = requireArray(sheets, name, { maxLen: MAX_SHEETS, nonEmpty: true });
  let totalRows = 0;
  return arr.map((s, i) => {
    requireObject(s, `${name}[${i}]`);
    const sheetName = requireString(s.name, `${name}[${i}].name`, { max: 31 });
    const rows = requireArray(s.rows, `${name}[${i}].rows`, { maxLen: MAX_TOTAL_ROWS });
    totalRows += rows.length;
    if (totalRows > MAX_TOTAL_ROWS) {
      throw new Error(`总行数不能超过 ${MAX_TOTAL_ROWS}`);
    }
    rows.forEach((row, r) => {
      if (!Array.isArray(row)) {
        throw new Error(`${name}[${i}].rows[${r}] 必须是数组`);
      }
      row.forEach((cell, c) => {
        if (cell === null || cell === undefined) return;
        if (!CELL_TYPES.includes(typeof cell)) {
          throw new Error(`${name}[${i}].rows[${r}][${c}] 类型非法`);
        }
      });
    });
    return {
      name: sheetName,
      rows,
      widths: Array.isArray(s.widths) ? s.widths : undefined,
    };
  });
}

function registerExcelHandlers() {
  // 解析用户选中的外部 Excel
  ipcMain.handle('excel:parseWorkbook', async (_event, filePath) => {
    const p = requireExternalExcelPath(filePath, 'filePath');
    const XLSX = require('xlsx');
    const buf = fs.readFileSync(p);
    const wb = XLSX.read(buf, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet, { header: 1 });
  });

  // 渲染层自带数据生成工作簿（导出报表 / 模板）
  ipcMain.handle('excel:generateWorkbook', async (_event, { sheets, defaultName, validations }) => {
    const cleanSheets = validateSheets(sheets, 'sheets');
    const name = sanitizeFileName(defaultName, 'defaultName', 'export.xlsx');

    let buf;
    if (validations && Array.isArray(validations) && validations.length > 0) {
      // 需要数据验证（下拉列表）时用 exceljs
      const ExcelJS = require('exceljs');
      const wb = new ExcelJS.Workbook();

      for (const s of cleanSheets) {
        const ws = wb.addWorksheet(s.name);
        for (let r = 0; r < s.rows.length; r++) {
          for (let c = 0; c < s.rows[r].length; c++) {
            ws.getCell(r + 1, c + 1).value = s.rows[r][c];
          }
        }
        if (s.widths) {
          for (let i = 0; i < s.widths.length; i++) {
            ws.getColumn(i + 1).width = s.widths[i].wch;
          }
        }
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
      const XLSX = require('xlsx');
      const wb = XLSX.utils.book_new();
      for (const s of cleanSheets) {
        const ws = XLSX.utils.aoa_to_sheet(s.rows);
        if (s.widths) ws['!cols'] = s.widths;
        XLSX.utils.book_append_sheet(wb, ws, s.name);
      }
      buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    }

    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }],
      defaultPath: name,
    });
    if (result.canceled) return null;
    fs.writeFileSync(result.filePath, buf);
    authorizePath(result.filePath);
    return result.filePath;
  });

  // 请购单（模板驱动）
  ipcMain.handle('excel:generateRequisition', async (_event, { contractId, shipmentId }) => {
    requireInt(contractId, 'contractId');
    requireInt(shipmentId, 'shipmentId');

    const ExcelJS = require('exceljs');
    const templatePath = getTemplatePath('请购单模板.xlsx');
    if (!fs.existsSync(templatePath)) {
      throw new Error('模板文件缺失，请联系管理员');
    }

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

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fs.readFileSync(templatePath));
    const ws = wb.getWorksheet(1);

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

    // 按 label 定位日期列，避免模板列顺序变化带来的耦合
    const dateColIdx = {};
    ws.getRow(headerRowNum).eachCell((cell, colNum) => {
      const v = String(cell.value || '');
      if (v.includes('设备材料到货日期')) dateColIdx.delivery = colNum;
      if (v.includes('施工服务进场日期')) dateColIdx.entry = colNum;
    });

    const metaLabels = ['项目名称及编号', '销售合同编号', '签约单位', '配送地址', '收货联系人'];
    const metaValues = [
      contract.name, contract.contract_no, contract.signing_org,
      contract.delivery_address, contract.contact_person,
    ];
    for (let r = 2; r < headerRowNum; r++) {
      const row = ws.getRow(r);
      const label = String(row.getCell(1).value || '');
      for (let mi = 0; mi < metaLabels.length; mi++) {
        if (label.includes(metaLabels[mi]) && metaValues[mi]) {
          row.getCell(3).value = metaValues[mi];
        }
      }
    }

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

    // spliceRows 前解除数据区的合并单元格（参考模板可能有 B8:B11 这类纵向合并）
    const merges = (ws.model.merges || []).slice();
    ws.model.merges = merges.filter(m => {
      const mStr = typeof m === 'string' ? m : (m.range || String(m));
      const match = mStr.match(/^[A-Z]+(\d+):[A-Z]+(\d+)$/i);
      if (match) {
        const startRow = parseInt(match[1]);
        const endRow = parseInt(match[2]);
        if (startRow >= templateRowNum || endRow >= templateRowNum) return false;
      }
      return true;
    });

    const oldDataCount = footerRowNum - headerRowNum - 1;
    ws.spliceRows(templateRowNum, oldDataCount);

    const newDataRows = validItems.map((it, i) => [
      i + 1, it.category || '', getItemDisplayName(it), '', it.spec || '', it.unit || '', it.ship_qty,
    ]);

    for (let i = 0; i < newDataRows.length; i++) {
      const insertPos = templateRowNum + i;
      ws.spliceRows(insertPos, 0, []);
      const newRow = ws.getRow(insertPos);
      for (const tc of templateCells) {
        const cell = newRow.getCell(tc.col);
        cell.style = tc.style;
        if (tc.numFmt) cell.numFmt = tc.numFmt;
      }
      newRow.height = templateHeight;
      for (let ci = 0; ci < newDataRows[i].length; ci++) {
        newRow.getCell(ci + 1).value = newDataRows[i][ci];
      }
    }

    // 按 label-scan 写回两个可选日期；不填则留空，不回退 record_date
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

    const footerShift = newDataRows.length - oldDataCount;
    const footer1 = ws.getRow(footerRowNum + footerShift);
    const footer2 = ws.getRow(footerRowNum + footerShift + 1);

    footer1.eachCell((cell, colNum) => {
      if (String(cell.value || '').includes('填表人')) {
        footer1.getCell(colNum + 1).value = contract.our_rep || '';
      }
    });
    footer2.eachCell((cell, colNum) => {
      if (String(cell.value || '').includes('填表日期')) {
        footer2.getCell(colNum + 1).value = formatDate(shipment.record_date);
      }
    });

    const buf = await wb.xlsx.writeBuffer();
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }],
      defaultPath: sanitizeFileName(
        `请购单-${contract.name}-${shipment.record_date}.xlsx`, 'defaultName'
      ),
    });
    if (result.canceled) return null;
    fs.writeFileSync(result.filePath, buf);
    authorizePath(result.filePath);
    shell.openPath(result.filePath);
    return result.filePath;
  });

  // 外协明细批量导出
  ipcMain.handle('excel:generateOutsourceDetail', async (_event, { contractId, orderIds }) => {
    requireInt(contractId, 'contractId');
    const ids = requireIntArray(orderIds, 'orderIds', { maxLen: 500, nonEmpty: true });

    const [contract] = query('SELECT name FROM contracts WHERE id = ?', [contractId]);
    if (!contract) throw new Error('Contract not found');
    const contractName = contract.name;

    const placeholders = ids.map(() => '?').join(',');
    const rows = query(
      `SELECT oi.*, o.outsourcer, o.order_date, o.remark AS order_remark
       FROM outsource_items oi
       JOIN outsource_orders o ON oi.order_id = o.id
       WHERE oi.order_id IN (${placeholders})
         AND oi.quantity > 0
       ORDER BY o.outsourcer, o.order_date, oi.id`,
      ids
    );
    if (rows.length === 0) throw new Error('没有可导出的明细数据');

    const companies = [...new Set(rows.map(r => r.outsourcer))];
    const multiCompany = companies.length > 1;

    function fmtDate(dateStr) {
      if (!dateStr) return '';
      const d = new Date(dateStr);
      if (Number.isNaN(d.getTime())) return dateStr;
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

    const headerRow = ws.getRow(1);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'SimSun', size: 12 };
    });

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

      row.getCell(multiCompany ? 9 : 8).numFmt = 'yyyy/m/d;@';
    }

    const sumRow = ws.getRow(rows.length + 2);
    const amountColLetter = multiCompany ? 'F' : 'E';
    const labelCell = sumRow.getCell(multiCompany ? 5 : 4);
    labelCell.value = '合计';
    labelCell.font = { name: 'SimSun', size: 12 };

    const sumCell = sumRow.getCell(multiCompany ? 6 : 5);
    sumCell.value = { formula: `SUM(${amountColLetter}2:${amountColLetter}${rows.length + 1})` };
    sumCell.font = { name: 'SimSun', size: 12 };

    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w.wch; });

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

    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }],
      defaultPath: sanitizeFileName(defaultName, 'defaultName'),
    });
    if (result.canceled) return null;

    const buf = await wb.xlsx.writeBuffer();
    fs.writeFileSync(result.filePath, buf);
    authorizePath(result.filePath);
    shell.openPath(result.filePath);
    return result.filePath;
  });
}

module.exports = {
  registerExcelHandlers,
  validateSheets,
  formatDate,
  getItemDisplayName,
};
