// Build-time only. Production builds never call this script or autolink the prototype.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.env.SWISH_COIN_POC !== '1') throw Error('Explicit SWISH_COIN_POC=1 required');
const target = path.join(root, 'modules/numis-photo-proof');
if (fs.existsSync(target)) throw Error('Prototype module already exists; use a clean build checkout.');
const visionOnly = process.env.NUMIS_APPLE_VISION_ONLY === '1';
if (visionOnly) {
  if (process.env.NUMIS_IOS_ONNX === '1') throw Error('Conflicting Apple Vision-only and iOS ONNX build flags');
  fs.cpSync(path.join(root, 'photographic-proof/native'), target, { recursive: true });
  const evidence = path.join(root, 'photographic-proof/build-evidence');
  fs.mkdirSync(evidence, { recursive: true });
  fs.writeFileSync(path.join(evidence, 'engines.json'), JSON.stringify({ platform: 'ios', included: ['apple-vision'], excluded: { 'onnx-u2netp': 'External ONNX pod download failed TLS hostname verification; independent optional engine disabled' }, sourceSha: process.env.GITHUB_SHA || 'local-unverified', commercialApproval: false }, null, 2));
  console.log('Apple Vision-only native module prepared; no external model download.');
  process.exit(0);
}
const url = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx';
const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
if (!response.ok) throw Error('Evaluation model download failed: ' + response.status);
const bytes = Buffer.from(await response.arrayBuffer());
if (bytes.length > 10000000 || createHash('md5').update(bytes).digest('hex') !== '8e83ca70e441ab06c318d82300c84806') throw Error('Published rembg model checksum mismatch');
// MD5 is the upstream corruption check, not authenticity evidence. Record SHA-256 for every build.
const sha256 = createHash('sha256').update(bytes).digest('hex');
// Pin the bytes observed in the first GitHub evaluation run; not a commercial licence or independent authenticity attestation.
if (sha256 !== '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8') throw Error('Evaluation model SHA-256 differs from the reviewed build baseline');
const model = { name: 'U2-NetP', sha256, url, publishedMd5: '8e83ca70e441ab06c318d82300c84806', runtime: 'ONNX Runtime Android/CPU 1.23.1; iOS 1.23.0', sourceSha: process.env.GITHUB_SHA || 'local-unverified', input: 'float32 NCHW 1x3x320x320', output: 'first float32 1x1x320x320 probability tensor', normalization: 'RGB/max(resized RGB), ImageNet mean/std', resize: 'platform high-quality filter; CPU reference uses Pillow Lanczos', licenseStatus: 'EVALUATION_ONLY_WEIGHTS_NOT_COMMERCIALLY_CLEARED', codeLicense: 'Apache-2.0 upstream U-2-Net; MIT rembg and ONNX Runtime', weightsLicenseEvidence: 'Requires independent verification of redistribution rights, model weights and training-data terms before commercial release', upstream: 'https://github.com/xuebinqin/U-2-Net', selected: false };
fs.cpSync(path.join(root, 'photographic-proof/native'), target, { recursive: true });
for (const directory of ['android/src/main/assets', 'ios/Resources']) {
  const location = path.join(target, directory); fs.mkdirSync(location, { recursive: true });
  fs.writeFileSync(path.join(location, 'u2netp.onnx'), bytes);
  fs.writeFileSync(path.join(location, 'model.json'), JSON.stringify(model, null, 2));
}
const evidence = path.join(root, 'photographic-proof/build-evidence'); fs.mkdirSync(evidence, { recursive: true });
fs.writeFileSync(path.join(evidence, 'model.json'), JSON.stringify(model, null, 2));
console.log('Isolated evaluation model prepared. SHA-256: ' + sha256 + '; commercial approval: pending.');
