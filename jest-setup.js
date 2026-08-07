// Polyfill TextEncoder/TextDecoder for jsdom
if (typeof TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util');
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
}

// Mock the Electron IPC bridge that preload.js normally provides
global.window = global.window || {};
window.api = {
  db: {
    query: jest.fn(),
    run: jest.fn(),
  },
  file: {
    selectFiles: jest.fn(),
    saveFile: jest.fn(),
    readFile: jest.fn(),
    deleteFile: jest.fn(),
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
  contract: {
    update: jest.fn().mockResolvedValue({ changes: 1 }),
  },
  shipment: {
    batchImport: jest.fn().mockResolvedValue({ count: 2 }),
  },
  installation: {
    batchImport: jest.fn().mockResolvedValue({ count: 2 }),
  },
  word: {
    generateConfirmation: jest.fn().mockResolvedValue('C:\\test\\到货确认单.docx'),
    generateAcceptance: jest.fn().mockResolvedValue('C:\\test\\项目验收单.docx'),
  },
  shell: {
    openPath: jest.fn(),
  },
  webUtils: {
    getPathForFile: jest.fn((file) => file?.path || ''),
  },
};
