const fs = require('fs');
const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');

const rendererConfig = {
  mode: process.env.NODE_ENV || 'production',
  target: 'web',
  entry: './renderer/index.js',
  output: {
    path: path.resolve(__dirname, 'dist/renderer'),
    filename: 'bundle.js',
  },
  module: {
    rules: [
      {
        test: /\.jsx?$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: ['@babel/preset-env', ['@babel/preset-react', { runtime: 'automatic', development: false }]],
          },
        },
      },
      { test: /\.css$/, use: ['style-loader', 'css-loader'] },
    ],
  },
  resolve: {
    extensions: ['.js', '.jsx'],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: './renderer/index.html',
    }),
  ],
  devtool: 'source-map',
};

/**
 * 把 src/main/init.sql 原样复制到产物目录（dist/main/init.sql）。
 *
 * 为什么必须做：src/main/database.js 用 path.join(__dirname, 'init.sql') 读建库脚本，
 * 打包后 __dirname 就是 dist/main。之前三个 webpack config 都没有复制静态资源，
 * 干净构建产出的 dist/main 里没有 init.sql —— 那个文件只是历史上手工拷进去的残留，
 * 于是打包出来的安装包缺建库脚本，新用户首次启动（走建库分支）直接失败。
 *
 * 为什么不用 copy-webpack-plugin：仓库不引入新依赖，用 webpack 5 内置的
 * processAssets 钩子把源文件作为 asset 发出来即可。
 */
class CopyInitSqlPlugin {
  constructor(options) {
    this.from = options.from;
    this.to = options.to;
  }

  apply(compiler) {
    compiler.hooks.thisCompilation.tap('CopyInitSqlPlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'CopyInitSqlPlugin',
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          const source = fs.readFileSync(this.from);
          const asset = new compiler.webpack.sources.RawSource(source);
          if (compilation.getAsset(this.to)) {
            compilation.updateAsset(this.to, asset);
          } else {
            compilation.emitAsset(this.to, asset);
          }
        }
      );
    });
  }
}

/**
 * 把 src/templates 下的模板文件复制到产物目录（dist/main/templates/）。
 *
 * 为什么必须做（与 CopyInitSqlPlugin 同一个道理）：
 * 打包后 __dirname = dist/main，模板文件如果只留在仓库的 src/templates 里，
 * 就只有 extraResources 那条路（resources/templates）能用；
 * 一旦 extraResources 配置变动、或开发态直接跑 dist/main/main.js，
 * 模板就会「文件在、但路径对不上」→ 导出报「模板文件缺失，请联系管理员」。
 *
 * 复制到 dist/main/templates 后，templatePath.js 的候选路径里有一条
 * 恒定成立（__dirname/templates），开发态与打包态都不再依赖数目录层级。
 *
 * 模板是二进制（.docx / .xlsx），按原始字节原样拷贝。
 */
class CopyTemplatesPlugin {
  constructor(options) {
    this.fromDir = options.fromDir;
    this.toDir = options.toDir;
    this.files = options.files;
  }

  apply(compiler) {
    compiler.hooks.thisCompilation.tap('CopyTemplatesPlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'CopyTemplatesPlugin',
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          for (const name of this.files) {
            const source = fs.readFileSync(path.join(this.fromDir, name));
            const asset = new compiler.webpack.sources.RawSource(source);
            const assetName = path.posix.join(this.toDir, name);
            if (compilation.getAsset(assetName)) {
              compilation.updateAsset(assetName, asset);
            } else {
              compilation.emitAsset(assetName, asset);
            }
          }
        }
      );
    });
  }
}

const mainConfig = {
  mode: process.env.NODE_ENV || 'production',
  target: 'electron-main',
  entry: './src/main/main.js',
  externals: {
    'sql.js': 'commonjs sql.js',
    'exceljs': 'commonjs exceljs',
    // electron-updater 内部有动态 require 并要读自己的 package.json,
    // 打进 bundle 会坏掉,交给 node_modules 里的真身
    'electron-updater': 'commonjs electron-updater',
    // adm-zip 打包多选附件用；它是 node 端库（fs/zlib），不进 bundle
    'adm-zip': 'commonjs adm-zip',
  },
  output: {
    path: path.resolve(__dirname, 'dist/main'),
    filename: 'main.js',
  },
  module: {
    rules: [
      {
        test: /\.js$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
          },
        },
      },
    ],
  },
  resolve: {
    extensions: ['.js'],
  },
  node: {
    __dirname: false,
    __filename: false,
  },
  plugins: [
    new CopyInitSqlPlugin({
      from: path.resolve(__dirname, 'src/main/init.sql'),
      to: 'init.sql',
    }),
    new CopyTemplatesPlugin({
      fromDir: path.resolve(__dirname, 'src/templates'),
      toDir: 'templates',
      files: ['到货确认单模板.docx', '项目验收单模板.docx', '请购单模板.xlsx'],
    }),
  ],
  devtool: 'source-map',
};

const preloadConfig = {
  mode: process.env.NODE_ENV || 'production',
  target: 'electron-preload',
  entry: './src/main/preload.js',
  output: {
    path: path.resolve(__dirname, 'dist/main'),
    filename: 'preload.js',
  },
  module: {
    rules: [
      {
        test: /\.js$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
          },
        },
      },
    ],
  },
  resolve: {
    extensions: ['.js'],
  },
  devtool: 'source-map',
};

module.exports = [mainConfig, preloadConfig, rendererConfig];
