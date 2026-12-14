"""CPU diagnostic/evaluation; never labels a generated mask as accepted or device-tested."""
import argparse, hashlib, json, time, shutil, os, platform
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def load(p):
    with Image.open(p) as src:
        im=ImageOps.exif_transpose(src).convert('RGB')
    im.thumbnail((2048,2048),Image.Resampling.LANCZOS)
    return im

def grabcut(im):
    import cv2
    cv2.setNumThreads(2)
    cv2.setRNGSeed(12345)
    rgb=np.array(im); h,w=rgb.shape[:2]; mx=max(1,int(w*.025)); my=max(1,int(h*.025))
    mask=np.zeros((h,w),np.uint8)
    bg=np.zeros((1,65),np.float64); fg=np.zeros((1,65),np.float64)
    cv2.grabCut(rgb,mask,(mx,my,w-2*mx,h-2*my),bg,fg,5,cv2.GC_INIT_WITH_RECT)
    return Image.fromarray(np.where((mask==cv2.GC_FGD)|(mask==cv2.GC_PR_FGD),255,0).astype(np.uint8))

def onnx_model(path, metadata):
    import onnxruntime as ort
    info=json.loads(metadata.read_text())
    if not info.get('available') or sha(path)!=info['sha256']: raise ValueError('Model missing or integrity failed')
    options=ort.SessionOptions();options.intra_op_num_threads=2;options.inter_op_num_threads=1
    session=ort.InferenceSession(str(path),sess_options=options,providers=['CPUExecutionProvider'])
    def predict(im):
        rgb=np.array(im.resize((320,320),Image.Resampling.LANCZOS),dtype=np.float32)
        rgb/=max(float(rgb.max()),1e-6)
        tensor=((rgb-np.array([.485,.456,.406],np.float32))/np.array([.229,.224,.225],np.float32)).transpose(2,0,1)[None].copy()
        result=session.run([session.get_outputs()[0].name],{session.get_inputs()[0].name:tensor})[0]
        if result.shape!=(1,1,320,320) or not np.isfinite(result).all(): raise ValueError('Unexpected mask shape or probabilities')
        p=result[0,0];lo=float(p.min());hi=float(p.max())
        if hi-lo<=1e-6: raise ValueError('Constant mask')
        return Image.fromarray(np.clip((p-lo)/(hi-lo)*255,0,255).astype(np.uint8)).resize(im.size,Image.Resampling.LANCZOS)
    return predict,info

def render(im, mask, output):
    if im.size!=mask.size: raise ValueError('Mask dimensions differ from source')
    mask.save(output/'source-mask.png')
    alpha=np.array(mask); y,x=np.where(alpha>=8); w,h=im.size
    if not len(x) or not .005<len(x)/(w*h)<.90: raise ValueError('Foreground coverage outside diagnostic limits')
    box=(int(x.min()),int(y.min()),int(x.max()+1),int(y.max()+1))
    if box[0]<=0 or box[1]<=0 or box[2]>=w or box[3]>=h: raise ValueError('Foreground touches image edge')
    cut=im.convert('RGBA');cut.putalpha(mask)
    if not np.array_equal(np.array(cut)[:,:,:3],np.array(im)): raise ValueError('Photographic RGB changed')
    crop=cut.crop(box); scale=1080/max(crop.size)
    crop=crop.resize(tuple(max(1,round(s*scale)) for s in crop.size),Image.Resampling.LANCZOS)
    t=Image.new('RGBA',(1200,1200));t.alpha_composite(crop,((1200-crop.width)//2,(1200-crop.height)//2));t.save(output/'transparent.png')
    white=Image.new('RGBA',t.size,'white');white.alpha_composite(t);white=white.convert('RGB');white.save(output/'white.png');white.save(output/'white.jpg',quality=95,subsampling=0)
    return box

def main():
    p=argparse.ArgumentParser();p.add_argument('--engine',choices=['grabcut','onnx'],required=True);p.add_argument('--input-dir',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--diagnostic',action='store_true');p.add_argument('--model',type=Path);p.add_argument('--metadata',type=Path);args=p.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    samples=[];images=sorted(x for x in args.input_dir.glob('*') if x.suffix.lower() in {'.jpg','.jpeg','.png','.webp'});report={'engine':args.engine,'inputKind':'screenshot-derived diagnostic' if args.diagnostic else 'operator-supplied originals, provenance pending review','diagnosticOnly':args.diagnostic,'deviceAcceptance':False,'productionAccepted':False,'environment':platform.platform(),'sourceSha':os.environ.get('GITHUB_SHA','local'),'samples':samples}
    try:
        start=time.perf_counter()
        if args.engine=='onnx': predictor,model=onnx_model(args.model,args.metadata);report['model']=model
        else: predictor=grabcut
        report['loadMs']=(time.perf_counter()-start)*1000
        if not images: raise ValueError('No input photographs. No acceptance result.')
        for i,src in enumerate(images):
            out=args.output/f'{i:03d}-{src.stem}';out.mkdir(exist_ok=True);original=out/('input'+src.suffix.lower());shutil.copyfile(src,original)
            row={'name':src.name,'inputSha256':sha(src),'inputDimensions':None,'visualDecision':'unreviewed','status':'failed'};samples.append(row);started=time.perf_counter()
            try:
                im=load(src);row['inputDimensions']=list(im.size);inference=time.perf_counter();mask=predictor(im);row['inferenceMs']=(time.perf_counter()-inference)*1000;row['bounds']=render(im,mask,out);row['status']='output_generated_not_accepted';row['assetHashes']={f.name:sha(f) for f in out.iterdir() if f.is_file()}
            except Exception as e: row['error']=str(e)
            row['totalMs']=(time.perf_counter()-started)*1000;row['unchangedInput']=sha(src)==row['inputSha256']==sha(original)
            if not row['unchangedInput']: row['status']='failed';row['error']='Input modified'
    except Exception as e: report['blocker']=str(e)
    report['outputsGenerated']=sum(x['status']=='output_generated_not_accepted' for x in samples)
    report['acceptedSamples']=0
    # Two ordered sample outputs are a diagnostic pair; never treat this as physical scale calibration.
    if len(samples)==2 and report['outputsGenerated']==2:
        pair=Image.new('RGB',(2400,1200),'white')
        for i,folder in enumerate(sorted(x for x in args.output.iterdir() if x.is_dir())): pair.paste(Image.open(folder/'white.png').convert('RGB'),(1200*i,0))
        pair.save(args.output/'combined.png')
    (args.output/'report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
    if 'blocker' in report or report['outputsGenerated']!=len(images): return 1
    return 0

if __name__=='__main__':raise SystemExit(main())
