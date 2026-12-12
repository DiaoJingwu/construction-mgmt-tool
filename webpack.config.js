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
