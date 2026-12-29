/**
 * Polyfill HTMLDialogElement.showModal / close for jsdom.
 *
 * astryx 的 Dialog 走原生 <dialog> 元素（showModal 提供顶层渲染 + 焦点陷阱 +
 * ::backdrop 蒙版）。jsdom 至今未实现这两个方法，直接调用会抛
 * 「dialog.showModal is not a function」。Electron/Chromium 运行时原生支持，
 * 所以这里只补 jsdom 环境：设置 open 属性并派发 close 事件，语义够测试用。
 */
if (typeof window !== 'undefined' && window.HTMLDialogElement) {
  const proto = window.HTMLDialogElement.prototype;
  if (typeof proto.showModal !== 'function') {
    proto.showModal = function showModal() {
      this.setAttribute('open', '');
    };
  }
  if (typeof proto.close !== 'function') {
    proto.close = function close() {
      this.removeAttribute('open');
      this.dispatchEvent(new window.Event('close'));
    };
  }
}

// ---------------------------------------------------------------------------

// astryx 无障碍播报区（live region）不出现在测试 DOM 里

// ---------------------------------------------------------------------------

// astryx 把无障碍播报区挂在 document.body 上，而且是**只创建一次、跨用例常驻**

// （见 @astryxdesign/core/src/hooks/useAnnounce.ts 的 getRegions）。

// 播报文本写进去后会停留 2 秒才被 astryx 自己清掉。

//

// 后果：空状态（astryx EmptyState 会播报自己的标题）播报一次之后，

// 同一测试文件里后续用例的 findByText('暂无项目，点击新建') 会命中

// 「上一条用例留下的旧副本」—— 那个副本是 document.body 的直接子节点，

// 不在 .empty-state 容器里，于是 closest('.empty-state') 为 null。

//

// 测试里不需要真的播报：把这两个 live region 拦在 DOM 之外即可。

// astryx 每次播报前会检查 isConnected 并尝试重新挂载，这里一并拦掉，

// 播报文本就永远进不了 document.body，跨用例 / 用例内的文本查询都不会被污染。

// （真实运行环境不受影响：那里 live region 正常挂在 body 上，播报照常工作。）

if (typeof document !== 'undefined' && document.body) {

  const originalAppendChild = document.body.appendChild.bind(document.body);

  document.body.appendChild = function appendChild(node) {

    if (node && typeof node.getAttribute === 'function'

      && node.getAttribute('data-astryx-live-region') != null) {

      return node; // 不挂进 DOM（astryx 会反复尝试挂载，每次都被这里拦掉）

    }

    return originalAppendChild(node);

  };

}
// ---------------------------------------------------------------------------
// ToastHost 测试基座挂载
//
// 组件用例大多直接 render 页面 / 弹窗（没有 App 根），悬浮提醒由全局单例
// ToastHost 渲染——这里在 jsdom 环境先挂一个宿主根，让 toast 断言可用。
// Toast 模块自带单例认领（hostClaimed）：即便某用例渲染了完整 App，两处
// ToastHost 也只有一份生效，不会渲染双份提醒。
// setupFiles 阶段 testing framework 未装，这里只做挂载、不注册 afterEach；
// 跨用例残留由「发起方组件卸载即释放自己那条」保证（RTL 自动 cleanup 触发）。
if (typeof document !== 'undefined' && document.body) {
  const ReactLib = require('react');
  const { createRoot } = require('react-dom/client');
  const { ToastHost } = require('./renderer/components/Toast');
  const toastHostBox = document.createElement('div');
  toastHostBox.setAttribute('data-toast-host-root', '');
  document.body.appendChild(toastHostBox);
  createRoot(toastHostBox).render(ReactLib.createElement(ToastHost));
}

// Polyfill TextEncoder/TextDecoder for jsdom
if (typeof TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util');
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
}

/**
 * 造一个「可复位」的 mock。
 *
 * Jest 30 的 mockReset() 会把实现整个清空（不还原 jest.fn(impl) 的初始实现），
 * 而测试里到处是 `window.api.db.run.mockReset()` 这种写法。
 * 这里重写 mockReset：复位调用记录之后，自动恢复默认实现，
 * 这样"复位"不会顺手把 service 接线 / SQL 落点的默认行为也抹掉。
 */
function resettableMock(defaultImpl) {
  const fn = jest.fn(defaultImpl);
  const nativeReset = fn.mockReset.bind(fn);
  fn.mockReset = () => {
    nativeReset();
    fn.mockImplementation(defaultImpl);
    return fn;
  };
  return fn;
}

/**
 * R1 守卫：渲染层不得直接执行写 SQL。
 *
 * 写 SQL 只允许从主进程 services/ 发出。若调用栈里出现 renderer/ 且没有
 * services/，说明渲染层绕过业务 API 直接写库了 —— 这正是 R1 要禁止的。
 */
function assertWriteFromMainProcess(sql) {
  const frames = (new Error().stack || '').split('\n').slice(1);
  const fromRenderer = frames.some((f) => /[\\/]renderer[\\/]/.test(f));
  const fromService = frames.some((f) => /[\\/]src[\\/]main[\\/]services[\\/]/.test(f));
  if (fromRenderer && !fromService) {
    throw new Error(
      `R1 违规：渲染层不得直接执行写 SQL（${String(sql).slice(0, 120)}）`
    );
  }
}

// Mock the Electron IPC bridge that preload.js normally provides.
//
// R1：渲染层没有任何写入通道。写操作全部走具名业务 API（contract / contractItems /
// shipment / ... ），本文件里的 db.run 只是**主进程 services 的 SQL 落点**，
// 供测试断言"发了哪条 SQL、带了哪些参数"——渲染层自己不会碰它。
global.window = global.window || {};

const dbQuery = resettableMock(() => []);
const dbRun = resettableMock((sql) => {
  assertWriteFromMainProcess(sql);
  return { changes: 1, lastInsertRowid: 1 };
});

window.api = {
  db: {
    // 受限只读通道（主进程强制 SELECT 白名单）
    query: dbQuery,
    // 写 SQL 落点：只由 src/main/services/* 调用（R1 守卫会拦住渲染层直连）
    run: dbRun,
  },
  file: {
    selectFiles: jest.fn(),
    saveFile: jest.fn(),
    // 外部文件一次性导入（拖拽 / 对话框选中）：主进程一次异步完成「授权 + 复制进 data/files」。
    // 渲染层拿到的就是 data/files 下的相对路径，不再二次复制。
    importFiles: jest.fn(async (entries) => {
      const list = Array.isArray(entries) ? entries : [];
      const typeOf = (ext) => {
        if (['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'].includes(ext)) return 'image';
        if (ext === '.pdf') return 'pdf';
        if (ext === '.doc' || ext === '.docx') return 'word';
        return null;
      };
      return {
        files: list.map((entry) => {
          global.__importFileSeq = (global.__importFileSeq || 0) + 1;
          const seq = global.__importFileSeq;
          const rawName = (entry && entry.name)
            || (typeof entry === 'string' ? entry.split(/[\\/]/).pop() : 'file.png');
          const dot = rawName.lastIndexOf('.');
          const ext = dot < 0 ? '.png' : rawName.slice(dot).toLowerCase();
          return {
            name: rawName,
            filePath: `files/import-${seq}${ext}`,
            fileType: typeOf(ext),
            ext,
            // 文件大小（字节）：与主进程 file:importFiles 一致地返回
            size: 1024,
          };
        }),
        failed: [],
      };
    }),
    // 默认返回一张占位图：图片缩略图组件（PendingImageGrid / RecordThumbnails）
    // 需要能渲染出 <img alt="文件名">，否则测试里查不到缩略图。
    readFile: jest.fn().mockResolvedValue({ data: 'AAAA', ext: '.png' }),
    deleteFile: jest.fn(),
    // 附件另存为 / 多选文件批量下载（选目录，原文件直落）
    downloadAttachment: jest.fn().mockResolvedValue('C:\\test\\附件.pdf'),
    downloadToDirectory: jest.fn().mockResolvedValue({ dir: 'C:\\test', saved: [{ name: '附件.pdf', path: 'C:\\test\\附件.pdf' }] }),
  },
  dialog: {
    selectExcel: jest.fn(),
    saveFile: jest.fn().mockResolvedValue('C:\\test\\export.xlsx'),
  },
  excel: {
    generateWorkbook: jest.fn().mockResolvedValue('C:\\test\\export.xlsx'),
    parseWorkbook: jest.fn().mockResolvedValue([]),
    generateRequisition: jest.fn().mockResolvedValue('C:\\test\\请购单.xlsx'),
    generateOutsourceDetail: jest.fn().mockResolvedValue('C:\\test\\外协明细.xlsx'),
  },
  word: {
    generateConfirmation: jest.fn().mockResolvedValue('C:\\test\\到货确认单.docx'),
    generateAcceptance: jest.fn().mockResolvedValue('C:\\test\\项目验收单.docx'),
  },
  // AI / 文本解析：默认返回空解析结果，组件用例按需 mockResolvedValue 覆盖
  ai: {
    parseWorkload: jest.fn().mockResolvedValue({
      rows: [],
      hints: [{ level: 'info', text: '解析完成：填入 0 行明细' }],
      dateCandidate: null,
    }),
  },
  shell: {
    openPath: jest.fn(),
    openExternal: jest.fn(),
  },
  webUtils: {
    getPathForFile: jest.fn((file) => file?.path || ''),
  },
};

// ---------------------------------------------------------------------------
// 业务域 API：默认实现直连主进程 services（见 jest-service-backend.js）
// ---------------------------------------------------------------------------

const services = require('./jest-service-backend');
const { contracts, contractItems, shipments, installations, outsource, outsourceUnits, credentials, attachments, acceptanceUploads, express, projectFiles } = services;

/** 写域业务 API 的默认返回值（业务语义上的"成功"形状）。 */
const WRITE_API_DEFAULTS = {
  'contract.list': [],
  'contract.create': { id: 1 },
  'contract.remove': { changes: 1 },
  'contract.recalcAmount': { amount: 0 },
  'contract.update': { changes: 1 },
  'contract.setStatus': { changes: 1 },
  'contractItems.create': { id: 1, sortOrder: 1 },
  'contractItems.update': { changes: 1 },
  'contractItems.remove': { changes: 1 },
  'contractItems.bulkDelete': { changes: 0 },
  'contractItems.bulkMarkSupplement': { changes: 0 },
  'contractItems.reorder': { changes: 0 },
  'contractItems.bulkImport': { count: 0 },
  'shipment.create': { id: 1 },
  'shipment.update': { changes: 1 },
  'shipment.remove': { changes: 1 },
  'shipment.batchImport': { count: 2 },
  'express.create': { id: 1, merged: false },
  'express.update': { changes: 1 },
  'express.remove': { changes: 1 },
  'express.openTracking': { url: '', phoneTail: '' },
  'installation.create': { id: 1 },
  'installation.update': { changes: 1 },
  'installation.remove': { changes: 1 },
  'installation.batchImport': { count: 2 },
  'outsource.create': { id: 1 },
  'outsource.update': { changes: 1 },
  'outsource.remove': { changes: 1 },
  'outsourceUnit.list': [],
  'outsourceUnit.create': { id: 1 },
  'outsourceUnit.update': { changes: 1 },
  'outsourceUnit.remove': { changes: 1 },
  'outsourceUnit.setStatus': { changes: 1 },
  'acceptanceUpload.list': [],
  'acceptanceUpload.candidates': [],
  'acceptanceUpload.actualCostTotal': { total: 0 },
  'acceptanceUpload.create': { id: 1 },
  'acceptanceUpload.update': { id: 1 },
  'acceptanceUpload.remove': { changes: 1 },
  'credential.createPlatform': { id: 1 },
  'credential.updatePlatform': { changes: 1 },
  'credential.removePlatform': { changes: 1 },
  'credential.removeAccount': { changes: 1 },
  'credential.bulkImport': { count: 0 },
  'attachment.create': { id: 1 },
  'attachment.remove': { changes: 1 },
  'attachment.removeByPath': { changes: 1 },
  'attachment.listBySource': [],
  'projectFile.create': { id: 1 },
  'projectFile.remove': { changes: 1 },
};

/**
 * 业务 API → 主进程 service 函数的映射。
 * 渲染层传的是单个对象参数，这里拆成 service 的位置参数。
 */
const WRITE_API_IMPLS = {
  'contract.list': () => contracts.list(),
  'contract.create': (o) => contracts.create(o.name),
  'contract.remove': (o) => contracts.remove(o.id),
  'contract.recalcAmount': (o) => contracts.recalcAmount(o.contractId),
  'contract.update': (o) => contracts.updateMetadata(o.id, o.fields),
  'contract.setStatus': (o) => contracts.setStatus(o.id, o.status),

  'contractItems.create': (o) => contractItems.create(o.contractId, o.item),
  'contractItems.update': (o) => contractItems.update(o.id, o.contractId, o.fields),
  'contractItems.remove': (o) =>
    contractItems.remove(o.id, o.contractId, {
      is_supplement: o.is_supplement,
      sort_order: o.sort_order,
    }),
  'contractItems.bulkDelete': (o) => contractItems.bulkDelete(o.ids, o.contractId),
  'contractItems.bulkMarkSupplement': (o) =>
    contractItems.bulkMarkSupplement(o.ids, o.contractId, o.startSortOrder),
  'contractItems.reorder': (o) => contractItems.reorder(o.ids, o.contractId),
  'contractItems.bulkImport': (o) => contractItems.bulkImport(o.contractId, o.items),

  'shipment.create': (o) => shipments.create(o.contractId, o.header, o.items),
  'shipment.update': (o) => shipments.update(o.shipmentId, o.header, o.items),
  'shipment.remove': (o) => shipments.remove(o.shipmentId),
  'shipment.batchImport': (o) => shipments.batchImport(o.contractId, o.imports),

  'express.create': (o) =>
    express.create(o.contractId, o.shipmentId, o.expressNo, o.carrier, o.remark, o.items),
  'express.update': (o) =>
    express.update(o.id, { expressNo: o.expressNo, carrier: o.carrier, remark: o.remark, entries: o.items }),
  'express.remove': (o) => express.remove(o.id),
  'express.openTracking': (o) => express.resolveTracking(o.id),

  'installation.create': (o) => installations.create(o.contractId, o.header, o.items),
  'installation.update': (o) => installations.update(o.recordId, o.header, o.items),
  'installation.remove': (o) => installations.remove(o.recordId),
  'installation.batchImport': (o) => installations.batchImport(o.contractId, o.imports),

  'outsource.create': (o) => outsource.create(o.contractId, o.header, o.items),
  'outsource.update': (o) => outsource.update(o.orderId, o.header, o.items),
  'outsource.remove': (o) => outsource.remove(o.orderId),

  'outsourceUnit.list': () => outsourceUnits.list(),
  'outsourceUnit.create': (o) => outsourceUnits.create(o),
  'outsourceUnit.update': (o) => outsourceUnits.update(o),
  'outsourceUnit.remove': (o) => outsourceUnits.remove(o.id),
  'outsourceUnit.setStatus': (o) => outsourceUnits.setStatus(o.id, o.isActive),

  'acceptanceUpload.list': (o) => acceptanceUploads.list(o.contractId, o.sourceType),
  'acceptanceUpload.candidates': (o) =>
    acceptanceUploads.candidates(o.contractId, o.sourceType, o.uploadId),
  'acceptanceUpload.actualCostTotal': (o) =>
    acceptanceUploads.actualCostTotal(o.contractId, o.sourceType),
  'acceptanceUpload.create': (o) => acceptanceUploads.create(o),
  'acceptanceUpload.update': (o) => acceptanceUploads.update(o),
  'acceptanceUpload.remove': (o) => acceptanceUploads.remove(o.uploadId),

  'credential.createPlatform': (o) =>
    credentials.createPlatform(o.contractId, o.platform, o.accounts, o.attachments),
  'credential.updatePlatform': (o) =>
    credentials.updatePlatform(o.platformId, o.platform, o.accounts, o.attachments, o.deletedAttachmentIds),
  'credential.removePlatform': (o) => credentials.removePlatform(o.platformId),
  'credential.removeAccount': (o) => credentials.removeAccount(o.accountId),
  'credential.bulkImport': (o) => credentials.bulkImport(o.contractId, o.groups),

  'attachment.create': (o) =>
    attachments.create(o.sourceType, o.sourceId, o.fileType, o.filePath, o.originalName),
  'attachment.remove': (o) => attachments.remove(o.id),
  'attachment.removeByPath': (o) =>
    attachments.removeByPath(o.sourceType, o.sourceId, o.filePath),
  'attachment.listBySource': (o) => attachments.listBySource(o.sourceType, o.sourceId),

  'projectFile.create': (o) =>
    projectFiles.create(o.contractId, {
      fileName: o.fileName,
      filePath: o.filePath,
      fileSize: o.fileSize,
    }),
  'projectFile.remove': (o) => projectFiles.remove(o.ids),
};

function resolveWriteApi(path) {
  return path.split('.').reduce((acc, key) => (acc ? acc[key] : undefined), window.api);
}

// 把业务 API 挂到 window.api 上（默认实现 = 真实 service）
Object.keys(WRITE_API_IMPLS).forEach((apiPath) => {
  const [domain, method] = apiPath.split('.');
  window.api[domain] = window.api[domain] || {};
  window.api[domain][method] = resettableMock(WRITE_API_IMPLS[apiPath]);
});

/**
 * 复位所有写域业务 API 的 mock（并恢复默认实现 = 真实 service）。
 * 替代原来的 `window.api.db.run.mockReset()`。
 */
global.resetWriteMocks = function resetWriteMocks() {
  Object.keys(WRITE_API_DEFAULTS).forEach((apiPath) => {
    const fn = resolveWriteApi(apiPath);
    if (typeof fn !== 'function') return;
    fn.mockReset();
  });
};

/** 取某个写域业务 API 的 mock（用于断言调用参数）。 */
global.writeApiMock = function writeApiMock(apiPath) {
  return resolveWriteApi(apiPath);
};

// ---------------------------------------------------------------------------
// 应用内确认弹窗（renderer/components/ui/ConfirmDialog）的测试驱动助手
//
// 删除确认从浏览器原生确认框换成应用内弹窗后，测试不能再 mock window.confirm，
// 改成真的去点弹窗里的按钮：
//   await global.waitForConfirmDialog();        // 等弹窗出现
//   await global.clickConfirmDialog();          // 点「确认删除」
//   await global.clickConfirmDialog('取消');     // 点「取消」
// ---------------------------------------------------------------------------

/** 找出确认弹窗容器（含「确认删除」或「继续」按钮的那个 .modal-content）。 */
function findConfirmDialogBox() {
  const boxes = Array.from(document.querySelectorAll('.modal-content'));
  for (let i = boxes.length - 1; i >= 0; i--) {
    const labels = Array.from(boxes[i].querySelectorAll('button')).map((b) => (b.textContent || '').trim());
    if (labels.includes('确认删除') || labels.includes('继续')) return boxes[i];
  }
  return null;
}

/** 等应用内确认弹窗出现，返回弹窗容器。 */
global.waitForConfirmDialog = async function waitForConfirmDialog() {
  const { waitFor } = require('@testing-library/react');
  await waitFor(() => {
    if (!findConfirmDialogBox()) throw new Error('确认弹窗未出现');
  });
  return findConfirmDialogBox();
};

/** 当前页面上有没有应用内确认弹窗（用于断言「不弹二次确认」）。 */
global.confirmDialogVisible = function confirmDialogVisible() {
  return !!findConfirmDialogBox();
};

/** 点应用内确认弹窗里的按钮（默认「确认删除」）。 */
global.clickConfirmDialog = async function clickConfirmDialog(label = '确认删除') {
  const { fireEvent } = require('@testing-library/react');
  const box = await global.waitForConfirmDialog();
  const btn = Array.from(box.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === label);
  if (!btn) throw new Error('确认弹窗里找不到按钮：' + label);
  fireEvent.click(btn);
};
