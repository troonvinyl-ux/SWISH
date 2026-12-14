// Only used by the isolated proof app; never by production.
function mergeMlKitDependencies(manifest) {
  const app = manifest.application?.[0];
  if (!app) throw Error('Proof Android manifest has no application');
  manifest.$ ??= {};
  manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  app['meta-data'] ??= [];
  const name = 'com.google.mlkit.vision.DEPENDENCIES';
  const existing = app['meta-data'].find(entry => entry.$?.['android:name'] === name);
  const entry = existing ?? { $: { 'android:name': name } };
  const deps = new Set((entry.$['android:value'] || '').split(',').map(x=>x.trim()).filter(Boolean));
  deps.add('barcode_ui'); deps.add('subject_segment');
  entry.$['android:value'] = [...deps].join(',');
  const replace = new Set((entry.$['tools:replace'] || '').split(',').map(x=>x.trim()).filter(Boolean));
  replace.add('android:value');
  entry.$['tools:replace'] = [...replace].join(',');
  if (!existing) app['meta-data'].push(entry);
  return manifest;
}
module.exports = function withProofNative(config) {
  const { withAndroidManifest, withGradleProperties, withPodfileProperties } = require('@expo/config-plugins');
  config = withAndroidManifest(config, mod => {
    mergeMlKitDependencies(mod.modResults.manifest);
    return mod;
  });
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
module.exports.mergeMlKitDependencies = mergeMlKitDependencies;
