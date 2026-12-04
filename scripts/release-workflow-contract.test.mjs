import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const yaml=require('js-yaml');
const read=file=>yaml.load(fs.readFileSync('.github/workflows/'+file,'utf8')); // rejects duplicate mapping keys

test('release workflow YAML rejects duplicate environment keys, including disabled iOS jobs',()=>{
 for(const file of ['build-swish-release-apk.yml','build-swish-unified.yml','publish-swish-ota.yml'])assert.ok(read(file).jobs);
 assert.throws(()=>yaml.load('env:\n  EXPO_TOKEN: first\n  EXPO_TOKEN: second\n'),/duplicated mapping key/);
});
test('tools are initialized before release scripts and OTA publication remains owner-reviewed/manual',()=>{
 const build=read('build-swish-unified.yml');
 for(const job of ['verify','android']) {
  const steps=build.jobs[job].steps;
  const signing=steps.findIndex(step=>step.run?.includes('resolve-android-signing.sh'));
  for(const action of ['actions/checkout@','actions/setup-node@','actions/setup-java@'])assert.ok(steps.findIndex(step=>step.uses?.startsWith(action))<signing);
 }
 const ota=read('publish-swish-ota.yml');
 assert.deepEqual(Object.keys(ota.on),['workflow_dispatch']);
 assert.equal(ota.jobs.publish.environment,'swish-ota-approval');
 assert.equal(ota.on.workflow_dispatch.inputs.platform.default,'android');
 const steps=ota.jobs.publish.steps;
 const publish=steps.findIndex(step=>step.name?.startsWith('Publish one atomic'));
 assert.ok(steps.some(step=>step.name?.startsWith('Resolve approved public backend configuration') && step.run?.includes("EXPO_PUBLIC_SUPABASE_URL")), 'OTA publisher must resolve the same approved public backend configuration as its APK baseline');
 assert.ok(steps.findIndex(step=>step.run?.includes('verify-ota-owner-approval.mjs'))<publish);
 assert.ok(steps.findIndex(step=>step.run?.includes('verify-unified-ota.mjs'))<publish);
});
test('native release inputs trigger the existing APK entry workflow',()=>{
 const paths=read('build-swish-release-apk.yml').on.push.paths;
 for(const path of ['app.json','app.config.js','eas.json','package.json','pnpm-lock.yaml','plugins/**','release/android-installed-baseline.json'])assert.ok(paths.includes(path));
});
test('private niche testing dispatcher restores Coin, Tech and Bike APK builds without changing the unified route',()=>{
 const workflow=read('build-niche-apk.yml');
 const input=workflow.on.workflow_dispatch.inputs.target;
 assert.equal(input.default,'all');
 assert.deepEqual(input.options,['all','coins','tech','bicycles']);
 for(const [job,niche] of [['coin-flip','coins'],['tech-flip','tech'],['bike-flip','bicycles']]) {
  assert.equal(workflow.jobs[job].uses,'./.github/workflows/_niche-android.yml');
  assert.equal(workflow.jobs[job].with.niche,niche);
  assert.equal(workflow.jobs[job].with.testing_signing,true);
  assert.match(workflow.jobs[job].if,new RegExp(`inputs\\.target == 'all'.*inputs\\.target == '${niche}'`));
 }
 assert.equal(workflow.jobs.unified,undefined);
});
test('private niche OTA publication is preview-only and requires each signed niche baseline',()=>{
 const workflow=read('publish-niche-ota.yml');
 assert.equal(workflow.on.workflow_dispatch.inputs.target.default,'all');
 assert.deepEqual(workflow.on.workflow_dispatch.inputs.target.options,['all','coins','tech','bicycles']);
 assert.equal(workflow.on.workflow_dispatch.inputs.baseline_run.default,'47218332298');
 const job=workflow.jobs.publish;
 assert.equal(job.environment,'swish-ota-approval');
 assert.equal(job.env.SWISH_RELEASE_CHANNEL,'preview-unified');
 assert.equal(job.env.SWISH_OTA_PUBLISH,'1');
 assert.match(job.strategy.matrix,/fromJSON\(inputs\.target == 'coins'.*inputs\.target == 'tech'.*inputs\.target == 'bicycles'/);
 assert.match(job.strategy.matrix,/swish-coins-apk.*swish-tech-apk.*swish-bicycles-apk/);
 const steps=job.steps;
 const baseline=steps.find(step=>step.name?.startsWith('Require compatibility with the signed APK baseline'));
 const publish=steps.find(step=>step.name?.startsWith('Publish compatible niche update'));
 assert.match(baseline.run,/runtimeVersion/);
 assert.match(baseline.run,/android\?\.package/);
 assert.match(baseline.run,/preview-\$\{niche\}/);
 assert.match(publish.run,/--channel "\$channel"/);
 assert.match(publish.run,/--environment preview/);
});
test('EAS profiles select the unified shell without invalid empty environment values',()=>{
 const eas=JSON.parse(fs.readFileSync('eas.json','utf8'));
 for(const name of ['unified-preview','unified-ios-testing','unified-store']) {
  const profile=eas.build[name];
  assert.equal(profile.env.SWISH_NICHE,undefined);
  assert.equal(profile.env.SWISH_MASTER_ADMIN,'0');
  assert.equal(profile.env.SWISH_TEST_LAB,'0');
  for(const value of Object.values(profile.env))assert.ok(typeof value==='string'&&value.length>0);
 }
});

test('unified APK pins EAS-managed fingerprint into Gradle and OTA validates managed source',()=>{
 const android=read('build-swish-unified.yml').jobs.android.steps;
 const generated=android.findIndex(step=>step.name?.startsWith('Generate native project'));
 const runtime=android.findIndex(step=>step.name?.startsWith('Resolve Android runtime from the exact post-prebuild'));
 const apk=android.findIndex(step=>step.name?.startsWith('Verify actual APK'));
 assert.ok(generated>=0 && runtime>generated && apk>runtime, 'native APK fingerprint is resolved after prebuild and verified after compilation');
 assert.match(android[runtime].run,/runtimeversion:resolve --platform android --workflow managed/);
 assert.match(android[runtime].run,/EXPO_UPDATES_FINGERPRINT_OVERRIDE/);
 assert.match(android[runtime].run,/EXPO_UPDATES_WORKFLOW_OVERRIDE=managed/);
 assert.match(android[runtime].run,/fs\.appendFileSync\(process\.env\.GITHUB_ENV/);
 const ota=read('publish-swish-ota.yml').jobs.publish.steps;
 assert.ok(!ota.some(step=>step.run?.includes('expo prebuild')), 'OTA is verified from clean managed checkout, not regenerated native source');
 const verify=ota.findIndex(step=>step.name?.startsWith('Verify actual selected-platform artifacts'));
 const publish=ota.findIndex(step=>step.name?.startsWith('Publish one atomic'));
 assert.ok(verify>=0 && publish>verify, 'runtime and native artifact verification must precede OTA publication');
 assert.match(ota[verify].run,/verify-unified-ota\.mjs/);
 assert.match(ota[publish].run,/RUNNER_TEMP\/swish-ota-publication/, 'publication receipt must survive EAS clearing dist during export');
 assert.match(ota[publish].run,/impact_file=.*unified-ota-impact\.json/, 'baseline compatibility evidence must survive EAS clearing dist during export');
 assert.match(ota[publish].run,/test -s "\$receipt_file"/, 'successful publication must leave a non-empty JSON receipt');
});
