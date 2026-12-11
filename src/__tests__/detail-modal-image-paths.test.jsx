/**
 * @jest-environment jsdom
 *
 * Regression tests: detail modals must render attachment thumbnails through
 * window.api.file.readFile (base64 data URL), NOT via a raw `file:///` src.
 *
 * Bug: `<img src={`file:///${img.file_path}`}>` broke for RELATIVE paths
 * (files/<uuid>.jpg) — the browser resolved them to file:///files/... which
 * does not exist, so every thumbnail in 安装详情 / 发货详情 / 外包详情
 * rendered as a broken image showing only the alt text.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import InstallationDetailModal from '../../renderer/components/InstallationDetailModal';
import ShipmentDetailModal from '../../renderer/components/ShipmentDetailModal';

const REL_PATH = 'files/0c931736-de51-49f5-7a1a-74ac2f0b02f4.jpg';

const imageAttachment = {
  id: 42,
  file_type: 'image',
  file_path: REL_PATH,
  original_name: '现场照片.jpg',
};

const noop = () => {};

const commonProps = {
  items: [],
  attachments: [imageAttachment],
  onClose: noop,
  onDelete: noop,
  onEdit: noop,
  onUploadPdf: noop,
  onDeletePdf: noop,
  onUploadImages: noop,
  onDeleteImage: noop,
  onOpenFile: noop,
  onImageClick: noop,
};

beforeEach(() => {
  window.api.file.readFile.mockReset();
  window.api.file.readFile.mockResolvedValue({ data: 'QUJD', ext: '.jpg' });
});

describe('detail modal thumbnails resolve attachment paths via readFile', () => {
  test('InstallationDetailModal loads the image through readFile', async () => {
    render(
      <InstallationDetailModal
        {...commonProps}
        installation={{ id: 7, record_date: '2026-08-02', customer_confirmed: 0 }}
      />
    );

    await waitFor(() => {
      expect(window.api.file.readFile).toHaveBeenCalledWith(REL_PATH);
    });

    const img = await screen.findByAltText('现场照片.jpg');
    expect(img.getAttribute('src')).toBe('data:image/jpg;base64,QUJD');
    expect(img.getAttribute('src')).not.toMatch(/^file:/);
  });

  test('ShipmentDetailModal loads the image through readFile', async () => {
    render(
      <ShipmentDetailModal
        {...commonProps}
        shipment={{ id: 3, record_date: '2026-08-02', remark: 'SH-001', customer_confirmed: 0 }}
      />
    );

    await waitFor(() => {
      expect(window.api.file.readFile).toHaveBeenCalledWith(REL_PATH);
    });

    const img = await screen.findByAltText('现场照片.jpg');
    expect(img.getAttribute('src')).toBe('data:image/jpg;base64,QUJD');
  });

  test('renders a placeholder instead of a broken <img> when the file is gone', async () => {
    window.api.file.readFile.mockResolvedValue(null);

    render(
      <InstallationDetailModal
        {...commonProps}
        installation={{ id: 7, record_date: '2026-08-02', customer_confirmed: 0 }}
      />
    );

    await waitFor(() => {
      expect(window.api.file.readFile).toHaveBeenCalledWith(REL_PATH);
    });

    await waitFor(() => {
      expect(screen.queryByAltText('现场照片.jpg')).toBeNull();
    });
    // The thumbnail slot itself still exists (delete button remains reachable)
    expect(screen.getByTestId('thumbnail-42')).toBeInTheDocument();
  });
});
