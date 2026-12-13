/**
 * generate-icons.js — 生成应用图标资源（多尺寸 PNG + 256px .ico）
 *
 * ============================ 用途 ============================
 * 「智慧工地项目管理工具」的图标全集。产物：
 *   · build/icons/icon-16.png … icon-256.png（7 个尺寸，另有 icon-512.png）
 *   · build/icon.ico（含 16/24/32/48/64/128/256 多个尺寸条目）
 * 这两处资源被三处引用：
 *   1) package.json 的 build.win.icon → build/icon.ico
 *      （决定 exe、安装包、桌面快捷方式的图标）
 *   2) package.json 的 build.extraResources → resources/icons/
 *      （打包态 BrowserWindow 的窗口/任务栏图标）
 *   3) src/main/iconPath.js → 开发态窗口图标
 *
 * ============================ 用法 ============================
 *   node scripts/generate-icons.js
 *   （等价：npm run icons:build）
 *
 * 可选参数：
 *   --out-dir <dir>   PNG 输出目录（默认 build/icons）
 *   --ico <file>      .ico 输出路径（默认 build/icon.ico）
 *
 * ============================ 为什么自己画 ============================
 * 需求要求「小尺寸也认得出」「不要细线条 / 渐变噪点 / 任何文字」。
 * 位图模型（尤其 AI 生成图）在 16px 下会糊成一团，缩放只能得到模糊结果；
 * 几何图形按目标尺寸**重新栅格化**才可能保持清晰，
 * 因此这里用几何描述 + 4 倍超采样绘制，每个尺寸独立渲染。
 *
 * ============================ 实现要点 ============================
 * · 不引入任何新依赖：PNG 编码用 Node 内置 zlib（deflate），
 *   CRC32 校验和手写实现；ICO 容器（ICONDIR + ICONDIRENTRY + 32bit BMP 负载）
 *   同样手写。运行时依赖表保持不变。
 * · PNG 存 RGB（无 alpha）：底色是实心藏蓝，不需要透明通道，体积更小。
 * · ICO 内嵌的是 32bit BMP（DIB）负载而不是 PNG：Windows 对小尺寸条目的
 *   PNG 负载支持不稳（Vista 以下不支持），BMP 负载全版本通吃。
 * · 每个尺寸独立超采样 4× 后做盒式降采样 → 边缘有抗锯齿，不锯齿成阶梯。
 */

// ---------------------------------------------------------------------------
// 参数解析
// ---------------------------------------------------------------------------

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const REPO_ROOT = path.join(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    outDir: path.join(REPO_ROOT, 'build', 'icons'),
    ico: path.join(REPO_ROOT, 'build', 'icon.ico'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out-dir') {
      opts.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--ico') {
      opts.ico = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return opts;
}

// ---------------------------------------------------------------------------
// PNG 编码（Node 内置 zlib，无第三方依赖）
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * 把 RGB 像素缓冲编码成 PNG（color type 2，8bit，每行 filter=0）。
 * @param {number} width
 * @param {number} height
 * @param {Buffer} rgb 长度 = width * height * 3
 * @returns {Buffer}
 */
function encodePng(width, height, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type: None
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// 图标几何描述
//
// 坐标系是 0..1 的归一化画布（正方形）。所有前景都是实心白色块，
// 不使用描边、渐变、圆角细分等在 16px 下会消失的细节。
// ---------------------------------------------------------------------------

const BACKGROUND = { r: 0x1e, g: 0x40, b: 0xaf }; // 藏蓝 #1e40af（与项目主色一致）

/** 前景矩形：x0,y0,x1,y1 为归一化坐标（左上 → 右下）。 */
const SHAPES = [
  // 左侧楼体（高块）
  { x0: 0.11, y0: 0.46, x1: 0.40, y1: 0.84 },
  // 塔吊主塔身（竖直杆，落地）
  { x0: 0.50, y0: 0.22, x1: 0.60, y1: 0.84 },
  // 起重臂（只向右伸出，避免小尺寸下对称成 "T"）
  { x0: 0.50, y0: 0.22, x1: 0.90, y1: 0.33 },
  // 塔顶帽（区分塔吊与普通支架）
  { x0: 0.44, y0: 0.14, x1: 0.66, y1: 0.22 },
  // 吊索（短竖杆）
  { x0: 0.82, y0: 0.33, x1: 0.87, y1: 0.50 },
  // 吊起的货块
  { x0: 0.74, y0: 0.50, x1: 0.90, y1: 0.61 },
];

const SUPERSAMPLE = 4;

/**
 * 渲染指定边长的图标，返回 RGB 缓冲。
 * @param {number} size 边长（像素）
 * @returns {Buffer} length = size * size * 3
 */
function renderIcon(size) {
  const big = size * SUPERSAMPLE;
  // 注意：Buffer 没有 .r/.g/.b 属性，必须用下标取通道，否则算出 NaN 写进像素（整张图变黑）。
  const bgR = BACKGROUND.r;
  const bgG = BACKGROUND.g;
  const bgB = BACKGROUND.b;

  // 先在超采样分辨率上判定每个子像素属于前景还是背景
  const mask = new Uint8Array(big * big);
  for (let py = 0; py < big; py += 1) {
    const ny = (py + 0.5) / big;
    for (let px = 0; px < big; px += 1) {
      const nx = (px + 0.5) / big;
      let hit = 0;
      for (let s = 0; s < SHAPES.length; s += 1) {
        const r = SHAPES[s];
        if (nx >= r.x0 && nx <= r.x1 && ny >= r.y0 && ny <= r.y1) {
          hit = 1;
          break;
        }
      }
      mask[py * big + px] = hit;
    }
  }

  // 盒式降采样：每个输出像素取 SUPERSAMPLE×SUPERSAMPLE 个子像素的平均值
  const out = Buffer.alloc(size * size * 3);
  const area = SUPERSAMPLE * SUPERSAMPLE;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        const row = (y * SUPERSAMPLE + sy) * big;
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          sum += mask[row + x * SUPERSAMPLE + sx];
        }
      }
      const alpha = sum / area; // 前景覆盖率 0..1
      const o = (y * size + x) * 3;
      // 前景纯白，背景藏蓝，按覆盖率线性混合
      out[o] = Math.round(bgR + (255 - bgR) * alpha);
      out[o + 1] = Math.round(bgG + (255 - bgG) * alpha);
      out[o + 2] = Math.round(bgB + (255 - bgB) * alpha);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// ICO 容器（ICONDIR + ICONDIRENTRY + 32bit BMP 负载）
// ---------------------------------------------------------------------------

/**
 * 单个 32bit BMP 形式的 ICO 条目（DIB：BITMAPINFOHEADER + XOR 位图 + AND 掩码）。
 * @param {Buffer} rgb 长度 = size * size * 3
 * @param {number} size
 * @returns {Buffer}
 */
function encodeIcoDib(rgb, size) {
  const header = Buffer.alloc(40);
  const xorSize = size * size * 4;
  const maskStride = Math.ceil(size / 32) * 4; // 1bpp，每行按 4 字节对齐
  const maskSize = maskStride * size;

  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight：XOR + AND 两张位图高度之和
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // biCompression = BI_RGB
  header.writeUInt32LE(xorSize + maskSize, 20); // biSizeImage

  // XOR 位图：BGRA，自下而上
  const xor = Buffer.alloc(xorSize);
  for (let y = 0; y < size; y += 1) {
    const srcRow = (size - 1 - y) * size * 3;
    const dstRow = y * size * 4;
    for (let x = 0; x < size; x += 1) {
      const s = srcRow + x * 3;
      const d = dstRow + x * 4;
      xor[d] = rgb[s + 2]; // B
      xor[d + 1] = rgb[s + 1]; // G
      xor[d + 2] = rgb[s]; // R
      xor[d + 3] = 255; // A：图标不透明
    }
  }

  // AND 掩码：全 0（不透明由 alpha 通道表达）
  const and = Buffer.alloc(maskSize);

  return Buffer.concat([header, xor, and]);
}

/**
 * 把若干尺寸的 PNG 像素数据打包成 .ico。
 * @param {Array<{size:number, rgb:Buffer}>} entries
 * @returns {Buffer}
 */
function encodeIco(entries) {
  const sorted = entries.slice().sort((a, b) => a.size - b.size);
  const dibs = sorted.map((e) => encodeIcoDib(e.rgb, e.size));

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(sorted.length, 4); // image count

  const dir = Buffer.alloc(16 * sorted.length);
  let offset = 6 + dir.length;
  sorted.forEach((e, i) => {
    const o = i * 16;
    dir[o] = e.size >= 256 ? 0 : e.size; // 256 记作 0
    dir[o + 1] = e.size >= 256 ? 0 : e.size;
    dir[o + 2] = 0; // 调色板数
    dir[o + 3] = 0; // reserved
    dir.writeUInt16LE(1, o + 4); // color planes
    dir.writeUInt16LE(32, o + 6); // bits per pixel
    dir.writeUInt32LE(dibs[i].length, o + 8); // image size
    dir.writeUInt32LE(offset, o + 12); // image offset
    offset += dibs[i].length;
  });

  return Buffer.concat([header, dir, ...dibs]);
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

const SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
/** 进 .ico 的尺寸（不含 512，Windows 图标不需要那么大的条目）。 */
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.outDir, { recursive: true });
  fs.mkdirSync(path.dirname(opts.ico), { recursive: true });

  const rendered = SIZES.map((size) => ({ size, rgb: renderIcon(size) }));

  for (const item of rendered) {
    const file = path.join(opts.outDir, `icon-${item.size}.png`);
    fs.writeFileSync(file, encodePng(item.size, item.size, item.rgb));
    process.stdout.write(`生成 ${path.relative(REPO_ROOT, file)}\n`);
  }

  const icoEntries = rendered.filter((item) => ICO_SIZES.includes(item.size));
  fs.writeFileSync(opts.ico, encodeIco(icoEntries));
  process.stdout.write(`生成 ${path.relative(REPO_ROOT, opts.ico)}（${ICO_SIZES.join('/')} 共 ${ICO_SIZES.length} 个尺寸条目）\n`);
}

if (require.main === module) {
  main();
}

module.exports = {
  renderIcon,
  encodePng,
  encodeIco,
  encodeIcoDib,
  crc32,
  SIZES,
  ICO_SIZES,
  BACKGROUND,
  SHAPES,
};
