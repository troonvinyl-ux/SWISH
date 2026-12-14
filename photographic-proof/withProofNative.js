const { withGradleProperties, withPodfileProperties } = require('@expo/config-plugins');
module.exports = function withProofNative(config) {
  config = withGradleProperties(config, mod => {
    const old = mod.modResults.find(p => p.type === 'property' && p.key === 'android.minSdkVersion');
    if (old) old.value = String(Math.max(24, Number(old.value) || 24));
    else mod.modResults.push({ type: 'property', key: 'android.minSdkVersion', value: '24' });
    return mod;
  });
  return withPodfileProperties(config, mod => {
    mod.modResults['ios.deploymentTarget'] = '17.0'; return mod;
  });
};
