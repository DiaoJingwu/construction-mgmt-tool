import React, { useState, useEffect } from 'react';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function ShipmentReport({ contractId, items }) {
  const [dates, setDates] = useState([]);
  const [dataMap, setDataMap] = useState({});

  useEffect(() => {
    (async () => {
    const dateRows = await window.api.db.query(
      'SELECT DISTINCT record_date FROM shipments WHERE contract_id = ? ORDER BY record_date',
      [contractId]
    );
    const dateList = dateRows.map(r => r.record_date);
    setDates(dateList);

    const map = {};
    if (dateList.length > 0) {
      const rows = await window.api.db.query(
        `SELECT si.item_id, s.record_date, SUM(si.quantity) as quantity
         FROM shipment_items si JOIN shipments s ON si.shipment_id = s.id
         WHERE s.contract_id = ? GROUP BY si.item_id, s.record_date ORDER BY s.record_date`,
        [contractId]
      );
      rows.forEach(r => {
        const key = `${r.item_id}-${r.record_date}`;
        map[key] = r.quantity;
      });
    }
    setDataMap(map);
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
        <table style={{ fontSize: 12, minWidth: 800 }}>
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
              <th style={{ textAlign: 'center', width: 50 }}>已发合计</th>
              <th style={{ textAlign: 'center', width: 55 }}>已发产值</th>
              <th style={{ textAlign: 'center', width: 42 }}>剩余</th>
              <th style={{ width: 70 }}>备注</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              let totalShipped = 0;
              return (
                <tr key={item.id} style={idx % 2 === 0 ? { background: '#f9f9f9' } : undefined}>
                  <td style={{ textAlign: 'center' }}>{item.sort_order || idx + 1}</td>
                  <td>{item.name}</td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td style={{ textAlign: 'center' }}>{item.unit}</td>
                  <td style={{ textAlign: 'center' }}>{item.quantity}</td>
                  <td style={{ textAlign: 'center' }}>{formatCurrency(item.unit_price)}</td>
                  <td style={{ textAlign: 'center' }}>{formatCurrency(item.total_price)}</td>
                  {dates.map(d => {
                    const qty = dataMap[`${item.id}-${d}`] || 0;
                    if (qty > 0) totalShipped += qty;
                    return (
                      <td key={d} style={{ textAlign: 'center', fontWeight: qty ? 600 : undefined }}>
                        {qty || ''}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{totalShipped || 0}</td>
                  <td style={{ textAlign: 'center' }}>{totalShipped > 0 ? formatCurrency(totalShipped * item.unit_price) : '-'}</td>
                  <td style={{ textAlign: 'center', color: totalShipped >= item.quantity ? '#888' : '#1565c0' }}>
                    {Math.max(0, item.quantity - totalShipped) || 0}
                  </td>
                  <td>{item.remark}</td>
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
                const dayTotal = items.reduce((sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0), 0);
                return <td key={d} style={{ textAlign: 'center' }}>{dayTotal || 0}</td>;
              })}
              {(() => {
                const grandTotal = items.reduce((sum, item) => {
                  return sum + dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                }, 0);
                const grandValue = items.reduce((sum, item) => {
                  const shipped = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + shipped * item.unit_price;
                }, 0);
                const remaining = items.reduce((sum, item) => {
                  const shipped = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + Math.max(0, item.quantity - shipped);
                }, 0);
                return (
                  <>
                    <td style={{ textAlign: 'center' }}>{grandTotal}</td>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(grandValue)}</td>
                    <td style={{ textAlign: 'center' }}>{remaining}</td>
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
