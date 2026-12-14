import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const url='https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx';
const expected='8e83ca70e441ab06c318d82300c84806';
const dirs=['modules/numis-photo-proof/android/src/main/assets','modules/numis-photo-proof/ios/Resources'];
const evidence=path.join(root,'build-evidence');fs.mkdirSync(evidence,{recursive:true});
// Apple/Google builds can still be evaluated if the optional ONNX weights cannot be acquired.
for(const d of dirs){const dir=path.join(root,d);fs.mkdirSync(dir,{recursive:true});for(const f of ['u2netp.onnx','model.json'])fs.rmSync(path.join(dir,f),{force:true});}
let model={name:'U2-NetP',url,publishedMd5:expected,licenseStatus:'EVALUATION_ONLY_WEIGHTS_NOT_COMMERCIALLY_CLEARED',available:false};
try {
 const response=await fetch(url,{signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error(`HTTP ${response.status}`);
 const bytes=Buffer.from(await response.arrayBuffer());
 if(bytes.length>10000000||createHash('md5').update(bytes).digest('hex')!==expected)throw Error('Published corruption checksum mismatch');
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const pinned=process.env.NUMIS_MODEL_SHA256||'309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8';
 if(sha256!==pinned)throw Error('Evaluation SHA256 differs from reviewed baseline');
 model={...model,available:true,sha256,bytes:bytes.length,sourceSha:process.env.GITHUB_SHA||'local',sha256Pinned:true};
 for(const d of dirs){const dir=path.join(root,d);fs.writeFileSync(path.join(dir,'u2netp.onnx'),bytes);fs.writeFileSync(path.join(dir,'model.json'),JSON.stringify(model));}
} catch(error) {model.error=String(error);console.error('ONNX unavailable:',error.message);}
fs.writeFileSync(path.join(evidence,'model.json'),JSON.stringify(model,null,2));
if(!model.available&&process.argv.includes('--required'))process.exitCode=1;
