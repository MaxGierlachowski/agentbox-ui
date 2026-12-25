// The nativewind preset without its worklets plugin, which takes no options there.
const nativewindForWeb = () => ({
  plugins: [
    ...require('nativewind/babel')().plugins.filter((plugin) => plugin !== 'react-native-reanimated/plugin'),
    // A browser never reads the copy of each worklet's source that phones need: about 10 % of the bundle.
    ['react-native-worklets/plugin', { omitNativeOnlyData: true, substituteWebPlatformChecks: true }],
  ],
})

module.exports = function (api) {
  const web = api.caller((caller) => caller?.platform === 'web')
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind', ...(web ? { worklets: false } : {}) }],
      web ? nativewindForWeb : 'nativewind/babel',
    ],
  }
}
