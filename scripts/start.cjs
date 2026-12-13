// CRA's start script uses middleware hooks removed from webpack-dev-server.
process.env.BABEL_ENV = process.env.NODE_ENV = 'development';
require('react-scripts/config/env');

const webpack = require('webpack');
const DevServer = require('webpack-dev-server');
const paths = require('react-scripts/config/paths');
const getHttpsConfig = require('react-scripts/config/getHttpsConfig');
const createConfig = require('react-scripts/config/webpack.config');

async function start() {
  const https = getHttpsConfig();
  const config = createConfig('development');
  // CRA otherwise treats the dev client's CommonJS logger as a static file.
  const rules = config.module.rules.find(rule => rule.oneOf).oneOf;
  rules.unshift({ test: /\.cjs$/, type: 'javascript/auto' });
  const server = new DevServer({
    host: process.env.HOST || '127.0.0.1',
    port: Number(process.env.PORT || 3000),
    server: https ? { type: 'https', options: https === true ? {} : https } : 'http',
    static: { directory: paths.appPublic, publicPath: paths.publicUrlOrPath },
    historyApiFallback: { disableDotRule: true, index: paths.publicUrlOrPath },
    open: process.env.BROWSER !== 'none',
  }, webpack(config));
  await server.start();
  return server;
}

if (require.main === module) {
  start().catch(error => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = start;
