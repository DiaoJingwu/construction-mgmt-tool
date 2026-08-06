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
