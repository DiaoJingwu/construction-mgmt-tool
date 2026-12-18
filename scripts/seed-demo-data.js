/**
 * scripts/seed-demo-data.js —— 往指定实例的本地库灌一套演示/验收用测试数据。
 *
 * 用法（PowerShell）：
 *   node scripts/seed-demo-data.js            # 灌到仓库开发库（<repo>\data\db\construction.db）
 *   node scripts/seed-demo-data.js --reset    # 先清空现有项目再灌（可重复执行）
 *   node scripts/seed-demo-data.js --target "D:\某安装目录"   # 灌到指定实例的 data 目录
 *
 * ⚠️ 数据全部走**真实 service 层**（不是裸 SQL）：
 *    合同金额重算、验收上传单驱动的确认状态、运单数量切分与合并规则、
 *    归档只读闸门等业务规则都会被真实执行，灌出来的库与手工操作的结果一致。
 *
 * ⚠️ 本脚本只在 Node 里跑，electron 模块用桩件替代（脚本不启动 GUI）。
 */

const Module = require('module');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// 参数与 electron 桩件
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const RESET = args.includes('--reset');
const targetIdx = args.indexOf('--target');
const REPO_ROOT = path.resolve(__dirname, '..');
const TARGET_ROOT = targetIdx >= 0 && args[targetIdx + 1]
  ? path.resolve(args[targetIdx + 1])
  : REPO_ROOT;

const electronStub = {
  app: {
    isPackaged: false,
    getAppPath: () => TARGET_ROOT,
    getPath: () => path.join(TARGET_ROOT, 'electron.exe'),
    getVersion: () => '0.0.0-seed',
  },
  ipcMain: { handle() {}, on() {} },
  dialog: {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showSaveDialog: async () => ({ canceled: true, filePath: null }),
  },
  shell: { openPath: async () => '', openExternal: async () => {} },
  clipboard: { writeText() {} },
};
const origLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') return electronStub;
  return origLoad.apply(this, arguments);
};

const database = require('../src/main/database');
const contracts = require('../src/main/services/contracts');
const contractItems = require('../src/main/services/contractItems');
const shipments = require('../src/main/services/shipments');
const installations = require('../src/main/services/installations');
const outsource = require('../src/main/services/outsource');
const express = require('../src/main/services/express');
const acceptanceUploads = require('../src/main/services/acceptanceUploads');
const credentials = require('../src/main/services/credentials');
const attachments = require('../src/main/services/attachments');
const { query } = database;

// ---------------------------------------------------------------------------
// 生成一张真实的 PNG（不用第三方依赖）：纯色 + 简单条纹，便于在界面上肉眼分辨
// ---------------------------------------------------------------------------
let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function makePng(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const rgb = pixel(x, y);
      raw[o++] = rgb[0]; raw[o++] = rgb[1]; raw[o++] = rgb[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type: truecolor
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
const PALETTES = [
  [[30, 64, 175], [219, 119, 6]],
  [[22, 78, 99], [190, 190, 190]],
  [[46, 125, 50], [230, 230, 230]],
];
function writeImage(filesDir, label) {
  const palette = PALETTES[Math.floor(Math.random() * PALETTES.length)];
  const buf = makePng(480, 320, (x, y) => {
    const band = ((x / 40) + (y / 40)) % 2 < 1 ? palette[0] : palette[1];
    const shade = Math.round((y / 320) * 40);
    return [Math.max(0, band[0] - shade), Math.max(0, band[1] - shade), Math.max(0, band[2] - shade)];
  });
  const filename = crypto.randomUUID() + '.png';
  fs.writeFileSync(path.join(filesDir, filename), buf);
  return path.posix.join('files', filename);
}

// ---------------------------------------------------------------------------
// 演示数据
// ---------------------------------------------------------------------------
const ITEM = (o) => ({
  category: o.category, name: o.name, spec: o.spec || '', unit: o.unit || '',
  quantity: o.qty, unit_price: o.price, remark: o.remark || '',
  is_supplement: o.supplement || 0, sort_order: o.order,
});

async function seedProjectA(filesDir) {
  const c = await contracts.create('智慧园区弱电一期工程');
  const cid = c.id;
  await contracts.updateMetadata(cid, {
    contract_no: 'HT-2026-001',
    client_name: '某某置业集团有限公司',
    signing_org: '某某智能工程有限公司',
    delivery_address: '某某市高新区科技大道 88 号',
    contact_person: '张工',
    contact_phone: '13812345678',
    our_rep: '李经理',
    project_overview: '园区 12 栋楼宇的监控、对讲与网络设备安装，含室外立杆与机房交换设备。',
  });

  const items = {};
  items.cam = (await contractItems.create(cid, ITEM({
    category: '监控设备', name: '网络摄像机', spec: 'DS-2CD3T46W', unit: '台',
    qty: 120, price: 385, order: 1, remark: '含 PoE 供电',
  }))).id;
  items.nvr = (await contractItems.create(cid, ITEM({
    category: '监控设备', name: '硬盘录像机', spec: 'DS-8608N', unit: '台',
    qty: 12, price: 1280, order: 2,
  }))).id;
  items.pole = (await contractItems.create(cid, ITEM({
    category: '监控设备', name: '监控立杆', spec: 'φ60×3m 含基础', unit: '根',
    qty: 40, price: 680, order: 3,
  }))).id;
  items.sw = (await contractItems.create(cid, ITEM({
    category: '网络设备', name: '千兆交换机', spec: 'S1730-24G', unit: '台',
    qty: 6, price: 1450, order: 4,
  }))).id;
  items.intercom = (await contractItems.create(cid, ITEM({
    category: '弱电设备', name: '楼宇对讲主机', spec: 'DS-K1T671', unit: '台',
    qty: 60, price: 520, order: 5,
  }))).id;
  items.light = (await contractItems.create(cid, ITEM({
    category: '监控设备', name: '补光灯', spec: 'ADS-50', unit: '台',
    qty: 20, price: 260, order: 1, supplement: 2, remark: '增补：夜间抓拍补充',
  }))).id;
  items.power = (await contractItems.create(cid, ITEM({
    category: '临时措施', name: '临时施工用电', spec: '施工电源', unit: '度',
    qty: 50, price: 120, order: 1, supplement: 1, remark: '合同外：施工临时用电',
  }))).id;

  const s1 = await shipments.create(cid, {
    recordDate: '2026-11-20', remark: 'SF-2026-1120',
    deliveryDate: '2026-11-22', serviceEntryDate: '2026-11-24',
  }, [
    { item_id: items.cam, quantity: 40 },
    { item_id: items.nvr, quantity: 4 },
    { item_id: items.pole, quantity: 15 },
    { item_id: items.sw, quantity: 2 },
  ]);

  const s2 = await shipments.create(cid, {
    recordDate: '2026-12-01', remark: 'SF-2026-1201',
    deliveryDate: '2026-12-03', serviceEntryDate: '2026-12-05',
  }, [
    { item_id: items.cam, quantity: 30 },
    { item_id: items.pole, quantity: 10 },
    { item_id: items.intercom, quantity: 20 },
    { item_id: items.light, quantity: 8 },
  ]);

  const s3 = await shipments.create(cid, {
    recordDate: '2026-12-08', remark: 'SF-2026-1208',
    deliveryDate: '2026-12-10', serviceEntryDate: '2026-12-12',
  }, [
    { item_id: items.light, quantity: 12 },
    { item_id: items.power, quantity: 50 },
  ]);

  // 运单：多对多（一个运单多行、一行拆多个运单）
  await express.create(cid, s1.id, 'SF7788990011', '顺丰', '加急',
    [{ item_id: items.cam, quantity: 40 }, { item_id: items.pole, quantity: 15 }]);
  await express.create(cid, s1.id, 'YT5566778899', '中通', '',
    [{ item_id: items.nvr, quantity: 4 }, { item_id: items.sw, quantity: 2 }]);
  await express.create(cid, s2.id, 'SF7788990022', '顺丰', '',
    [{ item_id: items.cam, quantity: 30 }, { item_id: items.intercom, quantity: 20 }]);
  await express.create(cid, s3.id, 'YT5566778800', '中通', '零担',
    [{ item_id: items.light, quantity: 8 }]);

  // 安装单
  const ins1 = await installations.create(cid, { recordDate: '2026-11-25', remark: 'A 区' }, [
    { item_id: items.cam, quantity: 25, position: 'A 区 1 号楼外墙' },
    { item_id: items.pole, quantity: 12, position: 'A 区道路两侧' },
  ]);
  const ins2 = await installations.create(cid, { recordDate: '2026-12-05', remark: 'B 区' }, [
    { item_id: items.cam, quantity: 20, position: 'B 区地下车库' },
    { item_id: items.intercom, quantity: 15, position: 'B 区单元门' },
  ]);

  // 外协单
  const o1 = await outsource.create(cid, {
    outsourcer: '某某安装工程队', orderDate: '2026-11-28',
    remark: '立杆基础浇筑', totalAmount: 2700, installationId: null,
  }, [
    { category: '设备安装费', name: '立杆基础浇筑', spec: '', unit: '根', quantity: 60, unit_price: 45, remark: '' },
  ]);

  // 附件（真实 PNG 文件，可直接看到缩略图）
  const img1 = writeImage(filesDir, 'A-发货现场');
  await attachments.create('shipment', s1.id, 'image', img1, '发货现场照片.png');
  const img2 = writeImage(filesDir, 'A-安装现场');
  await attachments.create('installation', ins1.id, 'image', img2, '安装现场照片.png');
  // 第二条安装记录也带一张照片：验证「外协单关联多条记录 → 图片合并」
  const img2b = writeImage(filesDir, 'A-安装现场B');
  await attachments.create('installation', ins2.id, 'image', img2b, '安装现场照片B.png');

  // 验收上传单（确认状态由它驱动）
  const img3 = writeImage(filesDir, 'A-到货确认');
  await acceptanceUploads.create({
    contractId: cid, sourceType: 'shipment', uploadDate: '2026-11-26',
    remark: '前两批发货到货确认', recordIds: [s1.id, s2.id],
    files: [{ filePath: img3, fileType: 'image', originalName: '到货确认单.png' }],
  });
  const img4 = writeImage(filesDir, 'A-安装确认');
  await acceptanceUploads.create({
    contractId: cid, sourceType: 'installation', uploadDate: '2026-12-06',
    remark: 'A 区安装验收', recordIds: [ins1.id, ins2.id],
    files: [{ filePath: img4, fileType: 'image', originalName: '安装验收单.png' }],
  });
  const img5 = writeImage(filesDir, 'A-外协结算');
  await acceptanceUploads.create({
    contractId: cid, sourceType: 'outsource', uploadDate: '2026-12-09',
    remark: '外协结算确认', recordIds: [o1.id],
    files: [{ filePath: img5, fileType: 'image', originalName: '外协结算单.png' }],
  });

  // 凭据
  await credentials.createPlatform(cid,
    { name: '智慧工地云平台', url: 'https://smart.example.com', remark: '生产环境（演示占位）' },
    [{ account: 'admin', password: 'Test@12345', remark: '演示账号，非真实口令' }],
    []);
  await credentials.createPlatform(cid,
    { name: '安防运维后台', url: 'https://ops.example.com', remark: '' },
    [
      { account: 'ops_admin', password: 'Test@12345', remark: '' },
      { account: 'ops_viewer', password: 'Test@12345', remark: '只读' },
    ],
    []);

  await contracts.recalcAmount(cid);
  return { cid, name: '智慧园区弱电一期工程' };
}

async function seedProjectB(filesDir) {
  const c = await contracts.create('市医院数据中心机房工程');
  const cid = c.id;
  await contracts.updateMetadata(cid, {
    contract_no: 'HT-2026-002',
    client_name: '某某市第一人民医院',
    signing_org: '某某智能工程有限公司',
    delivery_address: '某某市健康路 1 号院区 3 号楼',
    contact_person: '王工',
    contact_phone: '057188886666',
    our_rep: '赵经理',
    project_overview: '中心机房设备供货与安装，含精密空调、UPS 与机柜。',
  });

  const rack = (await contractItems.create(cid, ITEM({
    category: '机房设备', name: '服务器机柜', spec: '42U 标准机柜', unit: '台',
    qty: 8, price: 6800, order: 1,
  }))).id;
  const ac = (await contractItems.create(cid, ITEM({
    category: '机房设备', name: '精密空调', spec: '30kW 下送风', unit: '台',
    qty: 4, price: 12500, order: 2,
  }))).id;
  const ups = (await contractItems.create(cid, ITEM({
    category: '机房设备', name: 'UPS 电源', spec: '60kVA 在线式', unit: '台',
    qty: 2, price: 15800, order: 3,
  }))).id;
  const extra = (await contractItems.create(cid, ITEM({
    category: '辅材', name: '机房桥架与线缆辅材', spec: '含桥架、穿线管', unit: '批',
    qty: 1, price: 6000, order: 1, supplement: 1, remark: '合同外：现场辅材',
  }))).id;

  // 合同金额 = 普通 + 增补 = 54400 + 50000 + 31600 = 136000
  // 发货产值 = 122400（普通）+ 6000（合同外）= 128400 → 94.4% ≥ 90% → 触发红色告警
  const s1 = await shipments.create(cid, {
    recordDate: '2026-11-18', remark: 'SF-H-1118', deliveryDate: '2026-11-25', serviceEntryDate: '2026-11-30',
  }, [
    { item_id: rack, quantity: 6 },
    { item_id: ac, quantity: 4 },
    { item_id: ups, quantity: 2 },
  ]);
  const s2 = await shipments.create(cid, {
    recordDate: '2026-12-04', remark: 'SF-H-1204', deliveryDate: '2026-12-08', serviceEntryDate: '2026-12-10',
  }, [
    { item_id: extra, quantity: 1 },
  ]);

  await express.create(cid, s1.id, 'JD0099887766', '京东物流', '',
    [{ item_id: rack, quantity: 6 }, { item_id: ups, quantity: 2 }]);
  await express.create(cid, s1.id, 'DB3344556677', '德邦', '重货',
    [{ item_id: ac, quantity: 4 }]);
  await express.create(cid, s2.id, 'JD0099887700', '京东物流', '',
    [{ item_id: extra, quantity: 1 }]);

  await installations.create(cid, { recordDate: '2026-11-28', remark: '中心机房' }, [
    { item_id: rack, quantity: 5, position: '3 号楼 4F 中心机房 A 列' },
    { item_id: ups, quantity: 2, position: '3 号楼 4F 中心机房 UPS 区' },
  ]);

  const img = writeImage(filesDir, 'B-机房');
  await attachments.create('shipment', s1.id, 'image', img, '机柜进场照片.png');

  await contracts.recalcAmount(cid);
  return { cid, name: '市医院数据中心机房工程' };
}

async function seedProjectC() {
  const c = await contracts.create('厂区管网改造工程');
  const cid = c.id;
  await contracts.updateMetadata(cid, {
    contract_no: 'HT-2025-018',
    client_name: '某某重工机械有限公司',
    signing_org: '某某智能工程有限公司',
    delivery_address: '某某市经开区兴业路 66 号',
    contact_person: '刘工',
    contact_phone: '13900001111',
    our_rep: '李经理',
    project_overview: '厂区雨污分流管网改造，已完工归档。',
  });

  const pipe = (await contractItems.create(cid, ITEM({
    category: '管道工程', name: 'PE 排水管', spec: 'DN200', unit: '米',
    qty: 500, price: 85, order: 1,
  }))).id;
  const manhole = (await contractItems.create(cid, ITEM({
    category: '管道工程', name: '检查井', spec: 'Φ700 砖砌', unit: '座',
    qty: 12, price: 1200, order: 2,
  }))).id;

  await shipments.create(cid, {
    recordDate: '2025-11-15', remark: 'SF-2025-1115', deliveryDate: '2025-11-20', serviceEntryDate: '2025-11-22',
  }, [
    { item_id: pipe, quantity: 200 },
    { item_id: manhole, quantity: 6 },
  ]);
  await installations.create(cid, { recordDate: '2025-11-25', remark: '一标段' }, [
    { item_id: pipe, quantity: 150, position: '厂区东侧主干管' },
  ]);

  await contracts.recalcAmount(cid);
  // 归档：之后该项目的一切写入都会被 service 层闸门拒绝
  await contracts.setStatus(cid, '归档');
  return { cid, name: '厂区管网改造工程（已归档）' };
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------
(async () => {
  // 先初始化（首次运行会建库 + 跑迁移），再判断是否已有数据
  await database.initDatabase();

  const existing = query('SELECT COUNT(*) AS n FROM contracts')[0].n;
  if (existing > 0 && !RESET) {
    console.error('数据库里已有 ' + existing + ' 个项目。为避免重复灌入，请加 --reset 先清空：');
    console.error('  node scripts/seed-demo-data.js --reset');
    database.close();
    // ⚠️ 不要用 process.exit()：sql.js 的 WASM 句柄此时正在释放，
    //    强制退出会撞 libuv 断言（Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)）。
    //    改用 exitCode 让事件循环自然收尾。
    process.exitCode = 1;
    return;
  }

  const paths = require('../src/main/paths');
  const filesDir = paths.getFilesDir();
  if (!fs.existsSync(filesDir)) fs.mkdirSync(filesDir, { recursive: true });
  console.log('目标库：' + paths.getDbPath());

  if (RESET && existing > 0) {
    const ids = query('SELECT id FROM contracts').map((r) => r.id);
    for (const id of ids) {
      // 归档项目不允许删除（只读闸门），先恢复为进行中再删
      const status = query('SELECT status FROM contracts WHERE id = ?', [id])[0].status;
      if (status === '归档') {
        await contracts.setStatus(id, '进行中');
      }
      await contracts.remove(id);
    }
    console.log('已清空原有 ' + ids.length + ' 个项目');
  }

  const a = await seedProjectA(filesDir);
  const b = await seedProjectB(filesDir);
  const c = await seedProjectC();
  console.log('已灌入项目：');
  [a, b, c].forEach((p) => console.log('  · ' + p.name));

  const tables = ['contracts', 'contract_items', 'shipments', 'shipment_items', 'installations',
    'installation_items', 'outsource_orders', 'outsource_items', 'shipment_express',
    'shipment_express_items', 'acceptance_uploads', 'acceptance_upload_items',
    'credential_platforms', 'credential_accounts', 'attachments', 'outsource_record_links'];
  console.log('\n落库统计：');
  for (const t of tables) {
    console.log('  ' + t.padEnd(24) + query('SELECT COUNT(*) AS n FROM ' + t)[0].n);
  }

  // 关键口径自检：90% 告警项目的发货产值 / 合同金额
  const bRow = query('SELECT contract_amount FROM contracts WHERE id = ?', [b.cid])[0];
  const bShip = query(
    'SELECT COALESCE(SUM(si.quantity * ci.unit_price), 0) AS total ' +
    'FROM shipment_items si JOIN contract_items ci ON ci.id = si.item_id ' +
    'JOIN shipments s ON s.id = si.shipment_id WHERE s.contract_id = ?', [b.cid]
  )[0].total;
  console.log('\n告警项目发货产值占比：' + (bShip / bRow.contract_amount * 100).toFixed(1) +
    '%（阈值 90%）');
  console.log('归档项目状态：' + query('SELECT status FROM contracts WHERE id = ?', [c.cid])[0].status);

  database.close();
  console.log('\n完成。启动应用查看：npx electron .（或双击已安装的 exe）');
})().catch((err) => {
  console.error('灌数据失败：', err && err.stack ? err.stack : err);
  try { database.close(); } catch (_) { /* ignore */ }
  process.exitCode = 1;
});
