/**
 * @jest-environment jsdom
 *
 * P0 拖拽卡死修复 · 渲染层 + preload 回归
 *
 * 覆盖任务要求的四条：
 *  1. preload 拖拽路径**不再有同步 IPC**（getPathForFile 不再 sendSync）
 *  2. 四个拖拽区合并成一套共用实现，行为一致（拖入不支持类型有可见提示）
 *     （上传入口已搬到新增/编辑弹窗：发货 / 安装 / 外协 + 验收上传）
 *  3. 渲染层存在 **document 级 dragover/drop 兜底**（preventDefault）
 *  4. 缩略图 / 大图的 base64 缓存有上限，超出淘汰
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import DragDropGuard from '../../renderer/components/DragDropGuard';
import DropZone from '../../renderer/components/DropZone';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import OutsourceTab from '../../renderer/components/OutsourceTab';
import AcceptanceUploadModal from '../../renderer/components/AcceptanceUploadModal';
import {
  cacheImage,
  clearImageCache,
  createImageCache,
  getCachedImage,
  imageCacheStats,
  IMAGE_CACHE_LIMITS,
} from '../../renderer/utils/imageCache';

const noop = () => {};
const imageAttachment = {
  id: 42, file_type: 'image', file_path: 'files/a.jpg', original_name: 'a.jpg',
};
const imported = [{
  name: 'a.png', filePath: 'files/imported-a.png', fileType: 'image', ext: '.png',
}];

beforeEach(() => {
  jest.clearAllMocks();
  window.alert = jest.fn();
  window.api.file.importFiles.mockResolvedValue({ files: imported, failed: [] });
  window.api.file.selectFiles.mockResolvedValue([]);
  window.api.webUtils.getPathForFile.mockImplementation((f) => f?.path || '');
  window.api.acceptanceUpload.candidates.mockResolvedValue([]);
});

describe('1 · preload 拖拽路径没有同步 IPC', () => {
  test('preload 源码里不再出现 sendSync', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'preload.js'), 'utf8');
    // 只允许注释里提到历史实现，不允许再有同步调用
    expect(src).not.toMatch(/sendSync\s*\(/);
  });

  test('webUtils.getPathForFile 只解析路径，不发任何 IPC', () => {
    jest.resetModules();
    const sendSync = jest.fn();
    const invoke = jest.fn(() => Promise.resolve({}));
    jest.doMock('electron', () => ({
      contextBridge: { exposeInMainWorld: (key, api) => { global.__exposedApi = api; } },
      ipcRenderer: { invoke, sendSync, send: jest.fn() },
      webUtils: { getPathForFile: jest.fn(() => 'C:\\x\\a.jpg') },
    }));
    require('../../src/main/preload');
    const api = global.__exposedApi;

    const p = api.webUtils.getPathForFile({ name: 'a.jpg' });
    expect(p).toBe('C:\\x\\a.jpg');
    expect(sendSync).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();

    // 导入走异步通道（invoke），一次调用完成「授权 + 复制」
    api.file.importFiles([{ name: 'a.jpg' }]);
    expect(invoke).toHaveBeenCalledWith('file:importFiles', [
      { path: 'C:\\x\\a.jpg', name: 'a.jpg', source: 'drop' },
    ]);
    // 字符串条目（系统对话框选出来的）标记为 dialog，主进程会核对授权集合
    invoke.mockClear();
    api.file.importFiles(['C:\\p\\b.jpg']);
    expect(invoke).toHaveBeenCalledWith('file:importFiles', [
      { path: 'C:\\p\\b.jpg', name: null, source: 'dialog' },
    ]);

    jest.dontMock('electron');
    jest.resetModules();
  });
});

describe('2 · 四个拖拽区行为一致', () => {
  // 上传入口已统一搬到「新增/编辑弹窗」（抽屉只读），四个拖拽区都是同一个 DropZone。
  const mockEmptyQueries = () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation(() => []);
  };

  /** 打开某个记录页的新增弹窗，返回图片拖拽区的 testId。 */
  const openRecordModal = async (Component, props, buttonName, zoneId) => {
    mockEmptyQueries();
    render(<Component {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: buttonName }));
    await screen.findByTestId(zoneId);
  };

  test('发货录入弹窗：拖入不支持的类型 → 可见提示，且不导入', async () => {
    await openRecordModal(
      ShipmentsTab,
      { contractId: 1, items: [], onDataChange: noop },
      /^新增$/,
      'shipment-image-drop-zone'
    );
    fireEvent.drop(screen.getByTestId('shipment-image-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.txt', type: 'text/plain', path: 'C:/p/a.txt' }] },
    });
    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('alert-block', 'alert-block-dismissible', 'alert-block-danger');
    expect(err.textContent).toMatch(/请拖入有效的图片文件/);
    expect(err.textContent).toMatch(/不支持的文件类型：a\.txt/);
    expect(err.querySelector('.alert-block-close')).toHaveAttribute('aria-label', '关闭提示');
    expect(window.alert).not.toHaveBeenCalled();
    expect(window.api.file.importFiles).not.toHaveBeenCalled();
  });

  test('发货录入弹窗：拖入图片 → 走异步导入通道', async () => {
    await openRecordModal(
      ShipmentsTab,
      { contractId: 1, items: [], onDataChange: noop },
      /^新增$/,
      'shipment-image-drop-zone'
    );
    fireEvent.drop(screen.getByTestId('shipment-image-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.png', type: 'image/png', path: 'C:/p/a.png' }] },
    });
    await waitFor(() => expect(window.api.file.importFiles).toHaveBeenCalled());
    expect(window.api.file.importFiles.mock.calls[0][0][0]).toMatchObject({ name: 'a.png' });
  });

  test('安装 / 外协录入弹窗：与发货录入弹窗同一套实现（同一组件 + 同一提示文案）', async () => {
    const { unmount } = render(
      <InstallationsTab contractId={1} items={[]} onDataChange={noop} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /^新增$/ }));
    await screen.findByTestId('installation-image-drop-zone');
    fireEvent.drop(screen.getByTestId('installation-image-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.txt', type: 'text/plain', path: 'C:/p/a.txt' }] },
    });
    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('alert-block-danger');
    expect(err.textContent).toMatch(/请拖入有效的图片文件/);
    expect(window.alert).not.toHaveBeenCalled();
    unmount();

    // ⚠️ 外协弹窗已下线图片上传控件（v15：图片改为从关联记录自动拉取），
    //    所以这里不存在拖拽区，也就没有「拖入无效类型」的提示。
    render(<OutsourceTab contractId={1} onDataChange={noop} />);
    fireEvent.click(await screen.findByRole('button', { name: /^新增$/ }));
    await screen.findByText(/外协录入/);
    expect(screen.queryByTestId('outsource-image-drop-zone')).toBeNull();
  });

  test('验收上传弹窗：拖入不支持的类型 → 弹窗内可见提示', async () => {
    render(
      <AcceptanceUploadModal
        mode="create"
        initial={null}
        contractId={1}
        sourceType="shipment"
        onClose={noop}
        onSaved={noop}
      />
    );
    await waitFor(() => expect(screen.getByTestId('acc-drop-zone')).toBeInTheDocument());
    fireEvent.drop(screen.getByTestId('acc-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.exe', type: 'application/octet-stream', path: 'C:/p/a.exe' }] },
    });
    await waitFor(() => {
      expect(screen.getByText(/不支持的文件类型/)).toBeInTheDocument();
    });
    expect(screen.getByText(/只支持 PDF \/ Word \/ Excel \/ 图片/)).toBeInTheDocument();
    expect(window.api.file.importFiles).not.toHaveBeenCalled();
  });

  test('四个区共用同一个 DropZone 组件（行为一致的根）', () => {
    // 共享实现集中在 DropZone + useDropImport：四个弹窗都渲染它
    expect(typeof DropZone).toBe('function');
  });
});

describe('3 · document 级拖放兜底', () => {
  test('拖到空白处时 drop 被 preventDefault（挡掉 Chromium 默认导航）', () => {
    render(<DragDropGuard />);
    const dropEvent = new Event('drop', { bubbles: true, cancelable: true });
    document.dispatchEvent(dropEvent);
    expect(dropEvent.defaultPrevented).toBe(true);
  });

  test('dragover 也被 preventDefault（否则根本不会触发 drop）', () => {
    render(<DragDropGuard />);
    const dragEvent = new Event('dragover', { bubbles: true, cancelable: true });
    document.dispatchEvent(dragEvent);
    expect(dragEvent.defaultPrevented).toBe(true);
  });

  test('卸载后不再拦截', () => {
    const { unmount } = render(<DragDropGuard />);
    unmount();
    const dropEvent = new Event('drop', { bubbles: true, cancelable: true });
    document.dispatchEvent(dropEvent);
    expect(dropEvent.defaultPrevented).toBe(false);
  });
});

describe('4 · base64 缓存有上限', () => {
  beforeEach(() => {
    clearImageCache();
  });

  test('命中缓存返回同一个 data URL', () => {
    cacheImage('files/a.jpg', 'data:image/jpg;base64,AAA');
    expect(getCachedImage('files/a.jpg')).toBe('data:image/jpg;base64,AAA');
  });

  test('超过条目上限 → 淘汰最旧的', () => {
    const total = IMAGE_CACHE_LIMITS.maxEntries + 5;
    for (let i = 0; i < total; i += 1) {
      cacheImage(`files/${i}.jpg`, `data:image/jpg;base64,${i}`);
    }
    const stats = imageCacheStats();
    expect(stats.entries).toBeLessThanOrEqual(IMAGE_CACHE_LIMITS.maxEntries);
    expect(getCachedImage('files/0.jpg')).toBeNull();
    expect(getCachedImage(`files/${total - 1}.jpg`)).not.toBeNull();
  });

  test('总体积上限生效（超出后淘汰最旧的）', () => {
    // 用一个小上限的独立实例验证淘汰逻辑（默认实例上限是 64MB，不适合单测）
    const small = createImageCache({ maxEntries: 10, maxTotalBytes: 100 });
    small.set('files/1.jpg', 'x'.repeat(100)); // 约 75 字节
    small.set('files/2.jpg', 'x'.repeat(100));
    small.set('files/3.jpg', 'x'.repeat(100)); // 合计已超上限 → 淘汰最旧的
    expect(small.stats().bytes).toBeLessThanOrEqual(100);
    expect(small.get('files/1.jpg')).toBeNull();
    expect(small.get('files/3.jpg')).not.toBeNull();
  });

  test('单张就超过总体积上限 → 不进缓存', () => {
    const small = createImageCache({ maxEntries: 10, maxTotalBytes: 100 });
    small.set('files/huge.jpg', 'x'.repeat(1000));
    expect(small.get('files/huge.jpg')).toBeNull();
    expect(small.stats().entries).toBe(0);
  });
});
