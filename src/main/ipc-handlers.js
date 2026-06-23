const { ipcMain, dialog, shell } = require('electron');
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
}

module.exports = { registerIpcHandlers };
