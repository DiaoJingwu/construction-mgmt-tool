const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  db: {
    query: (sql, params) => ipcRenderer.invoke('db:query', sql, params),
    run: (sql, params) => ipcRenderer.invoke('db:run', sql, params),
  },
  file: {
    selectFiles: (fileType) => ipcRenderer.invoke('file:selectFiles', fileType),
    saveFile: (src) => ipcRenderer.invoke('file:saveFile', src),
    readFile: (path) => ipcRenderer.invoke('file:readFile', path),
    deleteFile: (path) => ipcRenderer.invoke('file:deleteFile', path),
  },
  dialog: {
    selectExcel: () => ipcRenderer.invoke('dialog:selectExcel'),
    saveFile: (opts) => ipcRenderer.invoke('dialog:saveFile', opts),
  },
  excel: {
    generateWorkbook: (opts) => ipcRenderer.invoke('excel:generateWorkbook', opts),
    parseWorkbook: (filePath) => ipcRenderer.invoke('excel:parseWorkbook', filePath),
    generateRequisition: (opts) => ipcRenderer.invoke('excel:generateRequisition', opts),
    generateOutsourceDetail: (opts) => ipcRenderer.invoke('excel:generateOutsourceDetail', opts),
  },
  contract: {
    update: (opts) => ipcRenderer.invoke('contract:update', opts),
  },
  shipment: {
    batchImport: (opts) => ipcRenderer.invoke('shipment:batchImport', opts),
  },
  installation: {
    batchImport: (opts) => ipcRenderer.invoke('installation:batchImport', opts),
  },
  word: {
    generateConfirmation: (opts) => ipcRenderer.invoke('word:generateConfirmation', opts),
    generateAcceptance: (opts) => ipcRenderer.invoke('word:generateAcceptance', opts),
  },
  shell: {
    openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  },
  webUtils: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
  },
});
