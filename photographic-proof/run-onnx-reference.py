"""Build-runner evaluation of the REAL committed Flint photos, never device evidence.
Python is CI tooling only. The application/backend has no Python runtime.
"""
import hashlib
import json
import os
import time
from pathlib import Path

root = Path(__file__).resolve().parent.parent
output_root = root / 'photographic-proof/build-evidence/onnx-reference'
output_root.mkdir(parents=True, exist_ok=True)
fixture_dir = root / 'test-lab/studio'
required = ['flint-1813-obverse.jpeg', 'flint-1813-reverse.jpeg']
missing = [name for name in required if not (fixture_dir / name).is_file()]
if missing:
    report = {'phase':1,'status':'blocked_missing_originals','missing':missing,'samples':[], 'accepted':False, 'selectedEngine':None}
    (output_root/'report.json').write_text(json.dumps(report,indent=2))
    raise SystemExit('Missing original photographs: '+', '.join(missing))
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
model_path = root / 'modules/numis-photo-proof/android/src/main/assets/u2netp.onnx'
model_info = json.loads((model_path.parent / 'model.json').read_text())
if hashlib.sha256(model_path.read_bytes()).hexdigest() != model_info['sha256']:
    raise RuntimeError('Model SHA-256 mismatch')
started = time.perf_counter()
options = ort.SessionOptions()
options.intra_op_num_threads = 2
session = ort.InferenceSession(str(model_path), sess_options=options, providers=['CPUExecutionProvider'])
load_ms = (time.perf_counter()-started)*1000
samples = []
for name in ['flint-1813-obverse.jpeg', 'flint-1813-reverse.jpeg']:
    path = root / 'test-lab/studio' / name
    raw = path.read_bytes()
    sample = {'name': name, 'originalSha256': hashlib.sha256(raw).hexdigest(), 'visualDecision': 'unreviewed', 'status': 'failed'}
    target = output_root / path.stem
    target.mkdir(exist_ok=True)
    (target / 'original.jpeg').write_bytes(raw)
    started = time.perf_counter()
    try:
        decode_start = time.perf_counter()
        image = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
        image.thumbnail((2048,2048), Image.Resampling.LANCZOS)
        decode_ms = (time.perf_counter()-decode_start)*1000
        preparation_start = time.perf_counter()
        rgb = np.asarray(image.resize((320,320), Image.Resampling.LANCZOS)).astype(np.float32)
        rgb /= max(float(rgb.max()), 1e-6)
        normalized = (rgb-np.array([.485,.456,.406], dtype=np.float32))/np.array([.229,.224,.225], dtype=np.float32)
        tensor = normalized.transpose(2,0,1)[None].copy()
        prep_ms = (time.perf_counter()-preparation_start)*1000
        inference_start = time.perf_counter()
        prediction = session.run([session.get_outputs()[0].name], {session.get_inputs()[0].name:tensor})[0]
        inference_ms = (time.perf_counter()-inference_start)*1000
        assert prediction.shape == (1,1,320,320) and np.isfinite(prediction).all()
        plane = prediction[0,0]
        assert float(plane.max()-plane.min()) > 1e-6, 'Constant foreground mask'
        render_start = time.perf_counter()
        mask = Image.fromarray(np.clip((plane-plane.min())/(plane.max()-plane.min())*255,0,255).astype(np.uint8)).resize(image.size, Image.Resampling.LANCZOS)
        mask.save(target / 'source-mask.png')
        alpha = np.asarray(mask)
        ys,xs = np.where(alpha>=8)
        assert len(xs)>image.width*image.height*.005 and len(xs)<image.width*image.height*.9, 'No isolated foreground'
        bounds = [int(xs.min()),int(ys.min()),int(xs.max()+1),int(ys.max()+1)]
        assert bounds[0]>0 and bounds[1]>0 and bounds[2]<image.width and bounds[3]<image.height, 'Foreground touches photo edge'
        cutout = image.convert('RGBA'); cutout.putalpha(mask)
        # Before resampling, model changes alpha ONLY; photographic RGB is untouched.
        assert np.array_equal(np.asarray(cutout)[:,:,:3],np.asarray(image)), 'Photographic RGB changed'
        crop = cutout.crop(bounds)
        scale = 1080/max(crop.size)
        crop = crop.resize((max(1,round(crop.width*scale)),max(1,round(crop.height*scale))),Image.Resampling.LANCZOS)
        transparent = Image.new('RGBA',(1200,1200),(0,0,0,0))
        transparent.alpha_composite(crop,((1200-crop.width)//2,(1200-crop.height)//2))
        transparent.save(target/'transparent.png')
        white = Image.new('RGBA',(1200,1200),(255,255,255,255)); white.alpha_composite(transparent)
        white.convert('RGB').save(target/'white.jpg',quality=95,subsampling=0)
        white.convert('RGB').save(target/'white.png')
        sample.update(status='output_generated_not_accepted', bounds=bounds, dimensions=[1200,1200], timings={'decodeMs':decode_ms,'tensorPreparationMs':prep_ms,'inferenceMs':inference_ms,'renderMs':(time.perf_counter()-render_start)*1000,'totalMs':(time.perf_counter()-started)*1000})
    except Exception as error:
        sample['error'] = str(error)
    sample['unchangedOriginal'] = hashlib.sha256(path.read_bytes()).hexdigest() == sample['originalSha256']
    assert sample['unchangedOriginal']
    samples.append(sample)
report = {'phase':1,'environment':'GitHub Linux CPU; NOT a mobile device test','sourceSha':os.getenv('GITHUB_SHA','local-unverified'),'model':model_info,'modelLoadMs':load_ms,'samples':samples,'selectedEngine':None,'accepted':False,'appleVision':'pending installed iOS device','mlkitSubject':'pending installed Google Play Android device'}
(output_root/'report.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2))
# A failed photographic sample is not a build/test success. Keep evidence artifact for diagnosis.
if any(sample['status']=='failed' for sample in samples):
    raise SystemExit('One or more real photographic samples failed; inspect report and originals. No engine accepted.')
