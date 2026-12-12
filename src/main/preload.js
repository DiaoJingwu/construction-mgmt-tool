const { contextBridge, ipcRenderer, webUtils } = require('electron');

/**
 * preload.js — 渲染层唯一的能力入口
 *
 * R1：不再暴露任何写入通道（db.run 已移除）。
 *     读通道 db.query 在主进程被强制校验为只读 SELECT（见 ipc/db.js）。
 * R4：只暴露具名方法，没有通用 channel 转发。
 */
contextBridge.exposeInMainWorld('api', {
  // 受限只读查询（主进程强制 SELECT 白名单）
  db: {
    query: (sql, params) => ipcRenderer.invoke('db:query', sql, params),
  },

  file: {
    selectFiles: (fileType) => ipcRenderer.invoke('file:selectFiles', fileType),
    saveFile: (src) => ipcRenderer.invoke('file:saveFile', src),
    readFile: (path) => ipcRenderer.invoke('file:readFile', path),
    deleteFile: (path) => ipcRenderer.invoke('file:deleteFile', path),
    // 附件另存为 / 多选附件打包下载
    downloadAttachment: (opts) => ipcRenderer.invoke('file:downloadAttachment', opts),
    downloadZip: (opts) => ipcRenderer.invoke('file:downloadZip', opts),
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
    list: () => ipcRenderer.invoke('contract:list'),
    create: (opts) => ipcRenderer.invoke('contract:create', opts),
    remove: (opts) => ipcRenderer.invoke('contract:remove', opts),
    recalcAmount: (opts) => ipcRenderer.invoke('contract:recalcAmount', opts),
    update: (opts) => ipcRenderer.invoke('contract:update', opts),
    setStatus: (opts) => ipcRenderer.invoke('contract:setStatus', opts),
  },

  contractItems: {
    create: (opts) => ipcRenderer.invoke('contractItem:create', opts),
    update: (opts) => ipcRenderer.invoke('contractItem:update', opts),
    remove: (opts) => ipcRenderer.invoke('contractItem:remove', opts),
    bulkDelete: (opts) => ipcRenderer.invoke('contractItem:bulkDelete', opts),
    bulkMarkSupplement: (opts) => ipcRenderer.invoke('contractItem:bulkMarkSupplement', opts),
    reorder: (opts) => ipcRenderer.invoke('contractItem:reorder', opts),
    bulkImport: (opts) => ipcRenderer.invoke('contractItem:bulkImport', opts),
  },

  shipment: {
    create: (opts) => ipcRenderer.invoke('shipment:create', opts),
    update: (opts) => ipcRenderer.invoke('shipment:update', opts),
    remove: (opts) => ipcRenderer.invoke('shipment:remove', opts),
    batchImport: (opts) => ipcRenderer.invoke('shipment:batchImport', opts),
  },

  // 发货运单（快递单号）：一个单号可对应多条货物明细
  express: {
    create: (opts) => ipcRenderer.invoke('express:create', opts),
    update: (opts) => ipcRenderer.invoke('express:update', opts),
    remove: (opts) => ipcRenderer.invoke('express:remove', opts),
    openTracking: (opts) => ipcRenderer.invoke('express:openTracking', opts),
  },

  installation: {
    create: (opts) => ipcRenderer.invoke('installation:create', opts),
    update: (opts) => ipcRenderer.invoke('installation:update', opts),
    remove: (opts) => ipcRenderer.invoke('installation:remove', opts),
    batchImport: (opts) => ipcRenderer.invoke('installation:batchImport', opts),
  },

  outsource: {
    create: (opts) => ipcRenderer.invoke('outsource:create', opts),
    update: (opts) => ipcRenderer.invoke('outsource:update', opts),
    remove: (opts) => ipcRenderer.invoke('outsource:remove', opts),
  },

  // 验收上传单：一张单关联多条同类型记录，状态由上传单独家驱动
  acceptanceUpload: {
    list: (opts) => ipcRenderer.invoke('acceptanceUpload:list', opts),
    candidates: (opts) => ipcRenderer.invoke('acceptanceUpload:candidates', opts),
    create: (opts) => ipcRenderer.invoke('acceptanceUpload:create', opts),
    update: (opts) => ipcRenderer.invoke('acceptanceUpload:update', opts),
    remove: (opts) => ipcRenderer.invoke('acceptanceUpload:remove', opts),
  },

  credential: {
    createPlatform: (opts) => ipcRenderer.invoke('credential:createPlatform', opts),
    updatePlatform: (opts) => ipcRenderer.invoke('credential:updatePlatform', opts),
    removePlatform: (opts) => ipcRenderer.invoke('credential:removePlatform', opts),
    removeAccount: (opts) => ipcRenderer.invoke('credential:removeAccount', opts),
    bulkImport: (opts) => ipcRenderer.invoke('credential:bulkImport', opts),
  },

  attachment: {
    create: (opts) => ipcRenderer.invoke('attachment:create', opts),
    remove: (opts) => ipcRenderer.invoke('attachment:remove', opts),
    removeByPath: (opts) => ipcRenderer.invoke('attachment:removeByPath', opts),
    listBySource: (opts) => ipcRenderer.invoke('attachment:listBySource', opts),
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
    // 拖拽上传的路径没有经过系统对话框，这里在把真实 File 转成路径的同时
    // 同步授权给主进程（主进程 file:saveFile 要求 src 在授权集合内）。
    // 安全依据：getPathForFile 只接受真实 File 对象，渲染层无法伪造任意路径。
    getPathForFile: (file) => {
      const p = webUtils.getPathForFile(file);
      if (p) ipcRenderer.sendSync('file:authorizeDropped', p);
      return p;
    },
  },
});
