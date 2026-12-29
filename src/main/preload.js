const { contextBridge, ipcRenderer, webUtils } = require('electron');

/**
 * 把渲染层给的导入条目规范化成主进程要的形状。
 *
 * ⚠️ 安全（R2/R3）：拖拽条目只接受**真实 File 对象**，磁盘路径由 preload 用
 *    webUtils.getPathForFile 现场解析 —— 渲染层无法凭空指定任意磁盘路径。
 *    字符串条目只可能来自系统对话框（file:selectFiles），标记 source='dialog'，
 *    主进程会再核对「会话内授权集合」，未授权一律拒绝。
 */
function normalizeImportEntries(entries) {
  const list = Array.isArray(entries) ? entries : [];
  return list.map((entry) => {
    if (typeof entry === 'string') {
      return { path: entry, name: null, source: 'dialog' };
    }
    let resolved = '';
    try {
      resolved = webUtils.getPathForFile(entry) || '';
    } catch {
      resolved = '';
    }
    return {
      path: resolved,
      name: entry && entry.name ? entry.name : null,
      source: 'drop',
    };
  });
}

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
    // 一次性导入外部文件（拖拽 / 对话框选中）：主进程一次异步完成
    // 「授权 + 复制进 data/files」，返回 { files: [{name, filePath, fileType}], failed: [{name, reason}] }
    importFiles: (entries) => ipcRenderer.invoke('file:importFiles', normalizeImportEntries(entries)),
    readFile: (path) => ipcRenderer.invoke('file:readFile', path),
    deleteFile: (path) => ipcRenderer.invoke('file:deleteFile', path),
    // 附件另存为 / 多选文件批量下载（弹目录选择框，原文件直落，无 zip）
    downloadAttachment: (opts) => ipcRenderer.invoke('file:downloadAttachment', opts),
    downloadToDirectory: (opts) => ipcRenderer.invoke('file:downloadToDirectory', opts),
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

  // 外协单位库（v17）：全局数据，不分项目不分合同
  outsourceUnit: {
    list: () => ipcRenderer.invoke('outsourceUnit:list'),
    create: (opts) => ipcRenderer.invoke('outsourceUnit:create', opts),
    update: (opts) => ipcRenderer.invoke('outsourceUnit:update', opts),
    remove: (opts) => ipcRenderer.invoke('outsourceUnit:remove', opts),
    setStatus: (opts) => ipcRenderer.invoke('outsourceUnit:setStatus', opts),
  },

  // AI / 文本解析：本轮只有一个**只读**通道（纯函数、不写库、不接大模型）
  ai: {
    parseWorkload: (text) => ipcRenderer.invoke('ai:parseWorkload', { text }),
  },

  // 验收上传单：一张单关联多条同类型记录，状态由上传单独家驱动
  acceptanceUpload: {
    list: (opts) => ipcRenderer.invoke('acceptanceUpload:list', opts),
    candidates: (opts) => ipcRenderer.invoke('acceptanceUpload:candidates', opts),
    // 实际发生成本合计（施工金额 + 采购金额），按项目 + 来源类型过滤
    actualCostTotal: (opts) => ipcRenderer.invoke('acceptanceUpload:actualCostTotal', opts),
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

  // 项目文件管理：按项目上传的文件（PDF / Word / Excel / PPT）
  projectFile: {
    create: (opts) => ipcRenderer.invoke('projectFile:create', opts),
    setFavorite: (opts) => ipcRenderer.invoke('projectFile:setFavorite', opts),
    export: (opts) => ipcRenderer.invoke('projectFile:export', opts),
    remove: (opts) => ipcRenderer.invoke('projectFile:remove', opts),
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
    // 只做「File 对象 → 磁盘路径」的解析，**不做任何 IPC**。
    // ⚠️ 旧实现在这里 sendSync 授权给主进程：同步 IPC 会阻塞渲染线程，
    //    拖拽大文件时整个窗口失去响应（卡死）。现在授权与复制合并到
    //    file.importFiles 一次异步完成（见上）。
    // 安全依据：getPathForFile 只接受真实 File 对象，渲染层无法伪造任意路径。
    getPathForFile: (file) => {
      try {
        return webUtils.getPathForFile(file) || '';
      } catch {
        return '';
      }
    },
  },
});
