/**
 * @jest-environment jsdom
 *
 * Regression tests: 详情抽屉里的图片缩略图必须经 window.api.file.readFile
 * 取 base64 data URL，NOT via a raw `file:///` src.
 *
 * Bug: `<img src={`file:///${img.file_path}`}>` broke for RELATIVE paths
 * (files/<uuid>.jpg) — the browser resolved them to file:///files/... which
 * does not exist, so every thumbnail in 发货 / 安装 / 外协 详情抽屉
 * rendered as a broken image showing only the alt text.
 *
 * 详情载体已从「详情弹窗」换成「只读抽屉」（RecordDrawer），断言随之收敛到
 * .record-drawer-panel 内（列表的「图片」列也有同名缩略图，必须按抽屉面板取）。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import { clearImageCache } from '../../renderer/utils/imageCache';

const REL_PATH = 'files/0c931736-de51-49f5-7a1a-74ac2f0b02f4.jpg';

const imageAttachment = {
  id: 42,
  file_type: 'image',
  file_path: REL_PATH,
  original_name: '现场照片.jpg',
};

function mockShipmentQueries() {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) {
      return [{ id: 3, contract_id: 1, record_date: '2026-08-02', remark: 'SH-001', customer_confirmed: 0, created_at: '' }];
    }
    if (sql.includes('FROM attachments')) return [imageAttachment];
    return [];
  });
}

/** 打开发货记录页并点开第一条记录的只读抽屉，返回抽屉面板。 */
async function openShipmentDrawer() {
  mockShipmentQueries();
  const { container } = render(<ShipmentsTab contractId={1} items={[]} onDataChange={() => {}} />);
  await screen.findByText('2026-08-02');
  fireEvent.click(container.querySelector('[data-record-id="3"]'));
  const drawer = await screen.findByText(/发货详情/);
  return drawer.closest('.record-drawer-panel');
}

beforeEach(() => {
  // 缩略图走共享 LRU 缓存（utils/imageCache.js）：用例之间清一次，
  // 保证每条用例都真的走一次 readFile（这条回归要盯的就是"经 readFile 解析路径"）。
  clearImageCache();
  window.api.file.readFile.mockReset();
  window.api.file.readFile.mockResolvedValue({ data: 'QUJD', ext: '.jpg' });
});

describe('详情抽屉缩略图经 readFile 解析附件路径', () => {
  test('发货抽屉里的图片通过 readFile 读成 base64 data URL', async () => {
    const panel = await openShipmentDrawer();

    await waitFor(() => {
      expect(window.api.file.readFile).toHaveBeenCalledWith(REL_PATH);
    });

    // 列表的「图片」列也有同名缩略图 —— 必须收敛到抽屉面板内取
    const imgs = await within(panel).findAllByAltText('现场照片.jpg');
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute('src')).toBe('data:image/jpg;base64,QUJD');
    expect(imgs[0].getAttribute('src')).not.toMatch(/^file:/);
  });

  test('文件缺失时渲染占位而不是破图 <img>', async () => {
    window.api.file.readFile.mockResolvedValue(null);

    const panel = await openShipmentDrawer();

    await waitFor(() => {
      expect(window.api.file.readFile).toHaveBeenCalledWith(REL_PATH);
    });

    await waitFor(() => {
      expect(within(panel).queryByAltText('现场照片.jpg')).toBeNull();
    });
    // 缩略图位还在（只是没有图）
    expect(panel.querySelector('.record-thumb')).toBeInTheDocument();
  });
});
