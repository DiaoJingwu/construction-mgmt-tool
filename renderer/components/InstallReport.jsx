import React, { useState, useEffect } from 'react';
import { getItemMarkerInfo } from '../utils/marker';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function InstallReport({ contractId, items }) {
  const [dates, setDates] = useState([]);
  const [dataMap, setDataMap] = useState({});
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    (async () => {
    const dateRows = await window.api.db.query(
      'SELECT DISTINCT record_date FROM installations WHERE contract_id = ? ORDER BY record_date',
      [contractId]
    );
    const dateList = dateRows.map(r => r.record_date);
    setDates(dateList);

    const qtyMap = {};
    if (dateList.length > 0) {
      const rows = await window.api.db.query(
        `SELECT ii.item_id, i.record_date, SUM(ii.quantity) as quantity
         FROM installation_items ii JOIN installations i ON ii.installation_id = i.id
         WHERE i.contract_id = ? GROUP BY ii.item_id, i.record_date ORDER BY i.record_date`,
        [contractId]
      );
      rows.forEach(r => {
        const key = `${r.item_id}-${r.record_date}`;
        qtyMap[key] = r.quantity;
      });
    }
    setDataMap(qtyMap);
    })();
  }, [contractId]);

  const handleExportExcel = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      // Fetch contract name for the default save filename (same pattern as
      // ShipmentsTab.handleDownloadTemplate / InstallationsTab.handleDownloadTemplate).
      const [contractRow] = await window.api.db.query(
        'SELECT name FROM contracts WHERE id = ?', [contractId]
      );
      const contractName = contractRow?.name || '未命名合同';

      // Build the column header: 7 fixed cols + N date cols + 3 summary cols.
      const header = ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价'];
      for (const d of dates) header.push(d);
      header.push('已装合计', '已装产值', '剩余');

      const rows = [header];

      // Per-item rows
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const marker = getItemMarkerInfo(item.is_supplement);
        const displayName = marker.prefix + (item.name || item.category || '');
        let totalInstalled = 0;
        const row = [
          idx + 1,
          displayName,
          item.spec || '',
          item.unit || '',
          item.quantity,
          Number(item.unit_price || 0),
          Number(item.total_price || 0),
        ];
        for (const d of dates) {
          const qty = dataMap[`${item.id}-${d}`] || 0;
          if (qty > 0) totalInstalled += qty;
          row.push(qty || '');
        }
        row.push(
          totalInstalled,
          totalInstalled > 0 ? Number((totalInstalled * (item.unit_price || 0)).toFixed(2)) : '',
          Math.max(0, (item.quantity || 0) - totalInstalled)
        );
        rows.push(row);
      }

      // Footer 合计 row — match on-screen totals exactly.
      const footer = ['合计', '', '', ''];
      footer.push(
        items.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
        '',
        Number(items.reduce((s, i) => s + (Number(i.total_price) || 0), 0).toFixed(2))
      );
      // Per-date column totals show day value (qty * unit_price summed across items)
      for (const d of dates) {
        const dayValue = items.reduce(
          (sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0) * (item.unit_price || 0),
          0
        );
        footer.push(Number(dayValue.toFixed(2)));
      }
      const grandValue = items.reduce((sum, item) => {
        const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
        return sum + installed * (item.unit_price || 0);
      }, 0);
      const remainingValue = items.reduce((sum, item) => {
        const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
        return sum + Math.max(0, (item.quantity || 0) - installed) * (item.unit_price || 0);
      }, 0);
      footer.push(
        Number(grandValue.toFixed(2)),
        Number(grandValue.toFixed(2)),
        Number(remainingValue.toFixed(2))
      );
      rows.push(footer);

      // Column widths sized to match the on-screen table.
      const widths = [
        { wch: 6 }, { wch: 18 }, { wch: 14 }, { wch: 6 },
        { wch: 8 }, { wch: 10 }, { wch: 12 },
      ];
      for (let i = 0; i < dates.length; i++) widths.push({ wch: 12 });
      widths.push({ wch: 10 }, { wch: 12 }, { wch: 8 });

      const result = await window.api.excel.generateWorkbook({
        sheets: [{ name: '安装报表', rows, widths }],
        defaultName: `${contractName}-安装报表.xlsx`,
      });
      if (result) await window.api.shell.openPath(result);
    } catch (e) {
      alert('导出安装报表失败: ' + (e.message || e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-right">
          <button className="btn" onClick={handleExportExcel} disabled={exporting}>
            {exporting ? '导出中...' : '导出Excel'}
          </button>
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ fontSize: 12, minWidth: 750 }}>
          <thead>
            <tr style={{ background: '#e3f2fd' }}>
              <th style={{ textAlign: 'center', width: 32 }}>序号</th>
              <th style={{ width: 110 }}>设备名称</th>
              <th style={{ width: 80 }}>规格型号</th>
              <th style={{ textAlign: 'center', width: 32 }}>单位</th>
              <th style={{ textAlign: 'center', width: 42 }}>合同量</th>
              <th style={{ textAlign: 'center', width: 48 }}>单价</th>
              <th style={{ textAlign: 'center', width: 55 }}>总价</th>
              {dates.map(d => (
                <th key={d} style={{ textAlign: 'center', width: 50 }}>{d}</th>
              ))}
              <th style={{ textAlign: 'center', width: 50 }}>已装合计</th>
              <th style={{ textAlign: 'center', width: 55 }}>已装产值</th>
              <th style={{ textAlign: 'center', width: 42 }}>剩余</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              let totalInstalled = 0;
              return (
                <tr key={item.id} style={idx % 2 === 0 ? { background: '#f9f9f9' } : undefined}>
                  <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                  <td>{item.name}</td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td style={{ textAlign: 'center' }}>{item.unit}</td>
                  <td style={{ textAlign: 'center' }}>{item.quantity}</td>
                  <td style={{ textAlign: 'center' }}>{formatCurrency(item.unit_price)}</td>
                  <td style={{ textAlign: 'center' }}>{formatCurrency(item.total_price)}</td>
                  {dates.map(d => {
                    const qty = dataMap[`${item.id}-${d}`] || 0;
                    if (qty > 0) totalInstalled += qty;
                    return (
                      <td key={d} style={{ textAlign: 'center', fontWeight: qty ? 600 : undefined }}>
                        {qty || ''}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{totalInstalled || 0}</td>
                  <td style={{ textAlign: 'center' }}>{totalInstalled > 0 ? formatCurrency(totalInstalled * item.unit_price) : '-'}</td>
                  <td style={{ textAlign: 'center', color: totalInstalled >= item.quantity ? '#888' : '#1565c0' }}>
                    {Math.max(0, item.quantity - totalInstalled) || 0}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ background: '#fff8e1', fontWeight: 600 }}>
              <td colSpan={4} style={{ textAlign: 'right' }}>合计</td>
              <td style={{ textAlign: 'center' }}>{items.reduce((s, i) => s + i.quantity, 0)}</td>
              <td></td>
              <td style={{ textAlign: 'center' }}>{formatCurrency(items.reduce((s, i) => s + i.total_price, 0))}</td>
              {dates.map(d => {
                const dayValue = items.reduce((sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0) * item.unit_price, 0);
                return <td key={d} style={{ textAlign: 'center' }}>{formatCurrency(dayValue)}</td>;
              })}
              {(() => {
                const grandValue = items.reduce((sum, item) => {
                  const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + installed * item.unit_price;
                }, 0);
                const remainingValue = items.reduce((sum, item) => {
                  const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + Math.max(0, item.quantity - installed) * item.unit_price;
                }, 0);
                return (
                  <>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(grandValue)}</td>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(grandValue)}</td>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(remainingValue)}</td>
                  </>
                );
              })()}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
