import React, { useState, useEffect } from 'react';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function InstallReport({ contractId, items }) {
  const [dates, setDates] = useState([]);
  const [dataMap, setDataMap] = useState({});
  const [remarkMap, setRemarkMap] = useState({});

  useEffect(() => {
    (async () => {
    const dateRows = await window.api.db.query(
      'SELECT DISTINCT record_date FROM installations WHERE contract_id = ? ORDER BY record_date',
      [contractId]
    );
    const dateList = dateRows.map(r => r.record_date);
    setDates(dateList);

    const qtyMap = {};
    const posMap = {};
    if (dateList.length > 0) {
      const rows = await window.api.db.query(
        `SELECT ii.item_id, i.record_date, SUM(ii.quantity) as quantity, GROUP_CONCAT(ii.remark) as positions
         FROM installation_items ii JOIN installations i ON ii.installation_id = i.id
         WHERE i.contract_id = ? GROUP BY ii.item_id, i.record_date ORDER BY i.record_date`,
        [contractId]
      );
      rows.forEach(r => {
        const key = `${r.item_id}-${r.record_date}`;
        qtyMap[key] = r.quantity;
        if (r.positions) posMap[key] = r.positions;
      });
    }
    setDataMap(qtyMap);
    setRemarkMap(posMap);
    })();
  }, [contractId]);

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-right">
          <button className="btn">导出Excel</button>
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
              {dates.map(d => (
                <th key={d} style={{ textAlign: 'center', width: 50 }}>{d}</th>
              ))}
              <th style={{ textAlign: 'center', width: 50 }}>已装合计</th>
              <th style={{ textAlign: 'center', width: 55 }}>已装产值</th>
              <th style={{ width: 100 }}>安装位置</th>
              <th style={{ width: 70 }}>备注</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              let totalInstalled = 0;
              const positions = [];
              return (
                <tr key={item.id} style={idx % 2 === 0 ? { background: '#f9f9f9' } : undefined}>
                  <td style={{ textAlign: 'center' }}>{item.sort_order || idx + 1}</td>
                  <td>{item.name}</td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td style={{ textAlign: 'center' }}>{item.unit}</td>
                  <td style={{ textAlign: 'center' }}>{item.quantity}</td>
                  {dates.map(d => {
                    const qty = dataMap[`${item.id}-${d}`] || 0;
                    if (qty > 0) {
                      totalInstalled += qty;
                      const pos = remarkMap[`${item.id}-${d}`];
                      if (pos) positions.push(pos);
                    }
                    return (
                      <td key={d} style={{ textAlign: 'center', fontWeight: qty ? 600 : undefined }}>
                        {qty || ''}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{totalInstalled || 0}</td>
                  <td style={{ textAlign: 'center' }}>{totalInstalled > 0 ? formatCurrency(totalInstalled * item.unit_price) : '-'}</td>
                  <td style={{ fontSize: 11 }}>{positions.join('; ')}</td>
                  <td>{item.remark}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ background: '#fff8e1', fontWeight: 600 }}>
              <td colSpan={4} style={{ textAlign: 'right' }}>合计</td>
              <td style={{ textAlign: 'center' }}>{items.reduce((s, i) => s + i.quantity, 0)}</td>
              {dates.map(d => {
                const dayTotal = items.reduce((sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0), 0);
                return <td key={d} style={{ textAlign: 'center' }}>{dayTotal || 0}</td>;
              })}
              {(() => {
                const grandTotal = items.reduce((sum, item) => {
                  return sum + dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                }, 0);
                const grandValue = items.reduce((sum, item) => {
                  const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + installed * item.unit_price;
                }, 0);
                return (
                  <>
                    <td style={{ textAlign: 'center' }}>{grandTotal}</td>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(grandValue)}</td>
                    <td></td>
                    <td></td>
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
