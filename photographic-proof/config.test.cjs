const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const configure=require('./expoConfig.cjs');
const original={...process.env};
function reset(){for(const key of ['SWISH_COIN_POC','SWISH_NICHE','SWISH_TEST_LAB','SWISH_MASTER_ADMIN','SWISH_OTA_PUBLISH'])delete process.env[key];process.env.SWISH_COIN_POC='1';}
const base={name:'SWISHFlip',android:{package:'com.swish.inventory'},ios:{bundleIdentifier:'existing.registered.identity'},extra:{supabase:{url:'private',anonKey:'public'},eas:{projectId:'production'}}};
test('proof uses distinct identities and no production backend, project or OTA',()=>{reset();const output=configure(base);assert.equal(output.android.package,'com.swish.inventory.photoproof');assert.equal(output.ios.bundleIdentifier,'com.swish.inventory.photoproof');assert.notEqual(output.scheme,'onspaceapp');assert.equal(output.extra.supabase,undefined);assert.equal(output.extra.eas,undefined);assert.equal(output.updates.enabled,false);assert.deepEqual(output.runtimeVersion,{policy:'fingerprint'});assert.equal(output.plugins[0][1].root,'photographic-proof-app');assert.equal(base.android.package,'com.swish.inventory');});
test('incompatible build flags fail closed',()=>{for(const key of ['SWISH_OTA_PUBLISH','SWISH_MASTER_ADMIN','SWISH_TEST_LAB','SWISH_NICHE']){reset();process.env[key]='1';assert.throws(()=>configure(base),/cannot be combined/);}reset();delete process.env.SWISH_COIN_POC;assert.throws(()=>configure(base),/explicit build flag/);});
test('proof uses imported originals, not missing static assets or cloud services',()=>{const source=fs.readFileSync('services/numisPhotoProofService.ts','utf8');assert(!source.includes('getSupabaseClient'));assert(!source.includes('functions.invoke'));assert(!source.includes('flint-1813'));assert(source.includes('processAsync'));const module=fs.readFileSync('photographic-proof/native/android/src/main/java/expo/modules/numisphotoproof/NumisPhotoProofModule.kt','utf8');assert(module.includes('sourceHash'));assert(module.includes('Color.argb'));assert(module.includes('onnxMask'));assert(module.includes('mlkitMask'));const swift=fs.readFileSync('photographic-proof/native/ios/NumisPhotoProofModule.swift','utf8');assert(swift.includes('VNGenerateForegroundInstanceMaskRequest'));assert(swift.includes('generateScaledMaskForImage'));assert(swift.includes('ORTSession'));});
test('proof merges barcode and subject model metadata without duplicating entries',()=>{
  const merge=require('./withProofNative').mergeMlKitDependencies;
  const m={application:[{'meta-data':[{$:{'android:name':'com.google.mlkit.vision.DEPENDENCIES','android:value':'barcode_ui,custom','tools:replace':'android:resource'}}]}]};
  merge(m);merge(m);
  const entries=m.application[0]['meta-data'];
  assert.equal(entries.length,1);
  assert.deepEqual(entries[0].$['android:value'].split(','),['barcode_ui','custom','subject_segment']);
  assert.equal(entries[0].$['tools:replace'],'android:resource,android:value');
  assert.equal(m.$['xmlns:tools'],'http://schemas.android.com/tools');
});
test('Apple Vision-only build excludes ONNX dependency without disabling TLS',()=>{
  const pod=fs.readFileSync('photographic-proof/native/ios/NumisPhotoProof.podspec','utf8');
  const swift=fs.readFileSync('photographic-proof/native/ios/NumisPhotoProofModule.swift','utf8');
  const prep=fs.readFileSync('photographic-proof/prepare-native.mjs','utf8');
  assert(pod.includes("s.dependency 'onnxruntime-objc', '1.23.0' if ENV['NUMIS_IOS_ONNX'] == '1'"));
  assert(swift.includes('#if canImport(onnxruntime_objc)'));
  assert(swift.includes('ONNX is not included in this Apple Vision-only build'));
  assert(prep.indexOf('if (visionOnly)')<prep.indexOf('await fetch(url'));
});
test.after(()=>{process.env={...original};});
