const {getDefaultConfig} = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
config.resolver.resolveRequest = (context, name, platform) => {
  if (name === 'ws' && ['ios', 'android'].includes(platform)) {
    return {type: 'sourceFile', filePath: require.resolve('./src/nativeWebSocket')};
  }
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
