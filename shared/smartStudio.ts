// Dependency-free Smart Studio geometry and pixel protection contract.
// Mirrored byte-for-byte into the deployable Edge directory; no React or secrets.
export const SMART_STUDIO_VERSION = 'backgrounderase-3.0.0';
export const COIN_PRESENTATION_VERSION = 'numis-photo-v4-1200-90pct-lanczos';
// Separate processing revision invalidates provider-era caches without invalidating saved photos.
export const COIN_PROCESSING_VERSION = 'swish-coin-segmentation-v1';
export const EDGE_PRESENTATION_VERSION = 'pixel-hoover-quad-2.0.2-white-1200';
export const COIN_LEGACY_PRESENTATION_VERSION = 'numis-photo-v3-1600-94pct';
export interface CoinPhotoSettings { exposure?:number; contrast?:number; sharpening?:number; warmth?:number; rotation?:number; knownCircular?:boolean; boundary?:StudioPoint[]; holes?:StudioPoint[][] }
export interface CoinPhotoVariants { whitePng?:string; transparentPng?:string; jpeg?:string; combinedPng?:string; combinedJpeg?:string; pairKeys?:string[]; pairOriginals?:string[] }
export function coinStudioImageIsCurrent(entry:StudioResult|null|undefined):boolean { return studioImageIsUsable(entry)&&(entry?.quality.method==='manual-outline'||entry?.quality.presentationVersion===COIN_PRESENTATION_VERSION||(entry?.quality.method==='pixelhoover'&&entry.quality.presentationVersion===EDGE_PRESENTATION_VERSION)); }
// Keep diagnostic evidence distinct from the user-facing message.
export function studioFallbackWarnings(warnings:readonly string[]):string[] {
 if(warnings.some(message=>/background varies too much for reliable automatic detection/i.test(message)))return ['Background removal needs adjustment. Your original photo is safe.'];
 return [...new Set(warnings)];
}
/** Only coins run in-house photographic segmentation automatically; no paid provider is used. */
export function shouldAutoRemoveBackground(nicheId?: string): boolean { return nicheId === 'coins'; }
export const BACKGROUND_ERASE_CHECKS = ['validPng','dimensionsUnchanged','foregroundPresent','transparencyPresent'] as const;
export type StudioPoint = [number, number];
export interface StudioDetection {
 kind: 'rectangle' | 'circle' | 'contour'; outline: StudioPoint[]; holes: StudioPoint[][];
 corners: StudioPoint[]; confidence: number; complete: boolean; occluded: boolean;
 transparent: boolean; reflective: boolean; objectCount: number;
 rotation: number; aspectRatio: number | null; ratioEvidence: string;
 warnings: string[];
}
export interface StudioTransform {
 method: 'homography' | 'similarity'; inverse: number[]; margin: number;
 sourceWidth: number; sourceHeight: number; outputWidth: number; outputHeight: number;
 productBounds: [number, number, number, number];
}
export interface StudioResult {
 version: string; status: 'ready' | 'review' | 'fallback'; originalUri: string;
 enhancedUri?: string; maskUri?: string; sourceHash?: string; cacheKey?: string; engineVersion?:string; engineBuildHash?:string; runId?:string; correctionId?:string; manualVerified?:boolean; manualPreferred?:boolean; precisionRevision?:string; transparentUri?:string; processingInputHash?:string; inputMode?:'archived-original'|'bounded-copy';
 variants?:CoinPhotoVariants; settings?:CoinPhotoSettings; segmentationKey?:string; restored?:boolean; approved?:boolean;
 detection?: StudioDetection; transform?: StudioTransform; confidence: number;
 warnings: string[]; diagnostics?: string[]; quality: { sourcePixelsOnly: boolean; completeness: string;
  boundary: string; detailCheck: string; background: string; sharpness?: number; exposureGain?: number;
  method?: 'ai_cutout' | 'backgrounderase' | 'conventional' | 'pixelhoover' | 'manual-outline'; provider?: 'BackgroundErase'; presentationVersion?: string; processingVersion?: string; fidelityPassed?: boolean; checks?: Record<string, boolean>; };
}
export interface StudioRaster { width: number; height: number; data: Uint8Array }
export function studioProfile(niche: string): string {
 const profiles: Record<string, string> = {
  stamps:'Preserve every perforation, margin, postmark, gum trace and sheet/cover context. Never redraw edges, improve colour or repair faults. Originals are the evidence default.',
  coins:'Full rim, genuine holes, irregular flans and patina. Do not force irregular coins into circles.',
  tunes_flip:'Detect the actual selected CD disc, jewel case, sleeve or vinyl. Keep disc labels separate. Never use the entire photograph as the product plane.',
  collectibles:'Preserve accessories and irregular silhouette. Printed artwork is part of the product, not separate physical objects.',
  antiques:'Preserve handles, chips, cracks and irregular outlines. Transparent glass requires conservative opaque source retention.',
  clothing:'Complete garment silhouette, sleeves, folds, stains and every hem; do not make the garment symmetrical.',
  bicycles:'Both wheels, frame, cables and components; background holes between spokes and frame tubes. No perspective flattening of a 3D bike.',
  motocross:'All components, wheels and protruding parts. Preserve dents, rust and mechanical details. No flattening of 3D objects.',
  trading_cards:'All four card corners and borders. Preserve original text and damage. Perspective only on a genuine planar card.',
  fossils:'Natural irregular contour, missing anatomy and matrix; no shape reconstruction.',
  beauty:'Packaging, seals, labels and reflective surfaces; no invented transparency or label repair.',
  tech:'All device edges, screens, ports and damage; preserve screen content.',
  surplus_flip:'One selected physical item; multiple unrelated products require original-frame fallback.',
 };
 return profiles[niche] ?? 'Preserve complete product silhouette and condition evidence.';
}
function point(value: unknown): StudioPoint {
 if (!Array.isArray(value) || value.length !== 2 || value.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)) throw new Error('Invalid normalized boundary point.');
 return [value[0],value[1]];
}
export function polygonArea(points: StudioPoint[]): number {
 return Math.abs(points.reduce((sum,p,i)=>{const next=points[(i+1)%points.length];return sum+p[0]*next[1]-next[0]*p[1];},0)/2);
}
function cross(a:StudioPoint,b:StudioPoint,c:StudioPoint) { return (b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]); }
function validatePolygon(points:StudioPoint[]) {
 if(points.length<3||points.length>160||polygonArea(points)<0.0001)throw new Error('Unusable product outline.');
 for(let i=0;i<points.length;i++)for(let j=i+2;j<points.length;j++){
  if(i===0&&j===points.length-1)continue;
  const a=points[i],b=points[(i+1)%points.length],c=points[j],d=points[(j+1)%points.length];
  if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)throw new Error('Boundary crosses itself.');
 }
}
export function normalizeStudioDetection(raw: unknown): StudioDetection {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Boundary analysis missing.');
 const r=raw as Record<string,any>;
 if(!['rectangle','circle','contour'].includes(r.kind))throw new Error('Unsupported detected geometry.');
 if(!Array.isArray(r.outline))throw new Error('Product outline missing.');
 const outline=r.outline.map(point);validatePolygon(outline);
 const holes=(Array.isArray(r.holes)?r.holes:[]).slice(0,16).map((h:unknown)=>{if(!Array.isArray(h))throw new Error('Invalid mask hole.');const pts=h.map(point);validatePolygon(pts);return pts;});
 const corners=(Array.isArray(r.corners)?r.corners:[]).map(point);
 if(r.kind==='rectangle'){
  if(corners.length!==4)throw new Error('Four product-plane corners required.');
  validatePolygon(corners);const signs=corners.map((a:StudioPoint,i:number)=>cross(a,corners[(i+1)%4],corners[(i+2)%4]));
  if(!signs.every((v:number)=>v>0)||polygonArea(corners)<0.02)throw new Error('Corners must be convex and ordered top-left, top-right, bottom-right, bottom-left.');
 }
 const confidence=typeof r.confidence==='number'&&Number.isFinite(r.confidence)?Math.max(0,Math.min(1,r.confidence)):0;
 return {kind:r.kind,outline,holes,corners,confidence,complete:r.complete===true,occluded:r.occluded!==false,transparent:r.transparent===true,reflective:r.reflective===true,objectCount:Number.isInteger(r.objectCount)?r.objectCount:0,rotation:typeof r.rotation==='number'&&Math.abs(r.rotation)<=45?r.rotation:0,aspectRatio:typeof r.aspectRatio==='number'&&r.aspectRatio>=0.15&&r.aspectRatio<=6?r.aspectRatio:null,ratioEvidence:typeof r.ratioEvidence==='string'?r.ratioEvidence.slice(0,200):'',warnings:(Array.isArray(r.warnings)?r.warnings:[]).filter((v:unknown)=>typeof v==='string').slice(0,8).map((v:string)=>v.slice(0,180))};
}
export function studioRisk(d:StudioDetection): string[] {
 const reasons:string[]=[];
 if(d.confidence<0.8)reasons.push('Boundary confidence is insufficient; full original retained.');
 if(!d.complete||d.outline.some(p=>p[0]<=0.002||p[1]<=0.002||p[0]>=0.998||p[1]>=0.998))reasons.push('Product is clipped or incomplete. Missing edges cannot be reconstructed honestly.');
 if(d.occluded)reasons.push('Product is occluded. No missing product detail was invented.');
 if(d.objectCount!==1)reasons.push('Multiple or ambiguous physical objects; no items were merged or removed.');
 return reasons;
}
export function insidePolygon(x:number,y:number,points:StudioPoint[]):boolean {
 let inside=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[i],b=points[j];
  if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
 }
 return inside;
}
export function homography(from:StudioPoint[],to:StudioPoint[]):number[] {
 if(from.length!==4||to.length!==4)throw new Error('Homography requires four correspondences.');
 const matrix:number[][]=[];
 for(let i=0;i<4;i++){const [x,y]=from[i],[u,v]=to[i];matrix.push([x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]);}
 for(let col=0;col<8;col++){
  let pivot=col;for(let row=col+1;row<8;row++)if(Math.abs(matrix[row][col])>Math.abs(matrix[pivot][col]))pivot=row;
  if(Math.abs(matrix[pivot][col])<1e-10)throw new Error('Degenerate product plane.');
  [matrix[col],matrix[pivot]]=[matrix[pivot],matrix[col]];
  const divisor=matrix[col][col];for(let k=col;k<=8;k++)matrix[col][k]/=divisor;
  for(let row=0;row<8;row++){if(row===col)continue;const factor=matrix[row][col];for(let k=col;k<=8;k++)matrix[row][k]-=factor*matrix[col][k];}
 }
 return [...matrix.map(row=>row[8]),1];
}
export function project(matrix:readonly number[],x:number,y:number):StudioPoint {
 const denominator=matrix[6]*x+matrix[7]*y+matrix[8];
 if(!Number.isFinite(denominator)||Math.abs(denominator)<1e-9)throw new Error('Unstable perspective mapping.');
 return [(matrix[0]*x+matrix[1]*y+matrix[2])/denominator,(matrix[3]*x+matrix[4]*y+matrix[5])/denominator];
}
export function buildStudioTransform(d:StudioDetection,width:number,height:number,size=1024,margin=0.08):StudioTransform {
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw new Error('Invalid raster dimensions.');
 const output=Math.max(256,Math.min(1280,Math.round(size)));margin=Math.max(0.06,Math.min(0.2,margin));
 let inverse:number[],method:StudioTransform['method']='similarity';let target:StudioPoint[];
 // A single image cannot establish a true arbitrary rectangular aspect ratio.
 // Only explicit supported physical dimensions permit projective rectification.
 if(d.kind==='rectangle'&&d.aspectRatio&&/^(known_dimensions|known_product_plane)$/.test(d.ratioEvidence)){
  const w=output*(1-2*margin)*Math.min(1,d.aspectRatio),h=output*(1-2*margin)*Math.min(1,1/d.aspectRatio);
  const x=(output-w)/2,y=(output-h)/2;target=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
  inverse=homography(target,d.corners.map(p=>[p[0]*(width-1),p[1]*(height-1)]));method='homography';
 }else{
  const theta=-d.rotation*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta);
  const rotated=d.outline.map(p=>{const x=p[0]*(width-1),y=p[1]*(height-1);return [c*x-s*y,s*x+c*y] as StudioPoint;});
  const minX=Math.min(...rotated.map(p=>p[0])),maxX=Math.max(...rotated.map(p=>p[0])),minY=Math.min(...rotated.map(p=>p[1])),maxY=Math.max(...rotated.map(p=>p[1]));
  const scale=output*(1-2*margin)/Math.max(1,maxX-minX,maxY-minY);
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  inverse=[c/scale,s/scale,c*(cx-output/2/scale)+s*(cy-output/2/scale),-s/scale,c/scale,-s*(cx-output/2/scale)+c*(cy-output/2/scale),0,0,1];
  const w=(maxX-minX)*scale,h=(maxY-minY)*scale;target=[[(output-w)/2,(output-h)/2],[(output+w)/2,(output-h)/2],[(output+w)/2,(output+h)/2],[(output-w)/2,(output+h)/2]];
 }
 if(inverse.some(v=>!Number.isFinite(v)))throw new Error('Invalid geometric correction.');
 return {method,inverse,margin,sourceWidth:width,sourceHeight:height,outputWidth:output,outputHeight:output,productBounds:[target[0][0],target[0][1],target[2][0],target[2][1]]};
}
export function sampleSource(source:StudioRaster,x:number,y:number):number[] {
 const x0=Math.floor(x),y0=Math.floor(y),dx=x-x0,dy=y-y0;
 const out=[0,0,0,0];
 for(let row=0;row<2;row++)for(let col=0;col<2;col++){
  const xx=Math.max(0,Math.min(source.width-1,x0+col)),yy=Math.max(0,Math.min(source.height-1,y0+row));
  const weight=(col?dx:1-dx)*(row?dy:1-dy),offset=(yy*source.width+xx)*4;
  for(let channel=0;channel<4;channel++)out[channel]+=source.data[offset+channel]*weight;
 }
 return out;
}
function inverseMatrix(m:readonly number[]):number[] {
 const [a,b,c,d,e,f,g,h,i]=m;const cof=[e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d];
 const det=a*cof[0]+b*cof[3]+c*cof[6];if(Math.abs(det)<1e-10)throw new Error('Singular transform.');return cof.map(v=>v/det);
}
function polygonMask(points:StudioPoint[],width:number,height:number):Uint8Array {
 const mask=new Uint8Array(width*height);
 for(let y=0;y<height;y++){
  const xs:number[]=[];for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if((a[1]>y+0.5)!==(b[1]>y+0.5))xs.push(a[0]+(y+0.5-a[1])*(b[0]-a[0])/(b[1]-a[1]));}
  xs.sort((a,b)=>a-b);for(let i=0;i+1<xs.length;i+=2){const start=Math.max(0,Math.ceil(xs[i]-0.5)),end=Math.min(width,Math.ceil(xs[i+1]-0.5));if(end>start)mask.fill(255,y*width+start,y*width+end);}
 }
 return mask;
}
export function renderStudio(source:StudioRaster,d:StudioDetection,t:StudioTransform,background?:StudioRaster,exposureGain=1) {
 if(source.data.length!==source.width*source.height*4)throw new Error('Invalid RGBA source.');
 const {outputWidth:w,outputHeight:h}=t;const data=new Uint8Array(w*h*4),mask=new Uint8Array(w*h*4);
 const forward=inverseMatrix(t.inverse);const map=(points:StudioPoint[])=>points.map(p=>project(forward,p[0]*(source.width-1),p[1]*(source.height-1)));
 const productMask=polygonMask(map(d.outline),w,h);for(const hole of d.holes){const cut=polygonMask(map(hole),w,h);for(let i=0;i<cut.length;i++)if(cut[i])productMask[i]=0;}
 const gain=Math.max(1,Math.min(1.08,exposureGain));let pixels=0,invalid=0,sharpness=0,luma=0;
 const [left,top,right,bottom]=t.productBounds;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const offset=(y*w+x)*4;
  const shadow=Math.exp(-Math.pow((x-w/2)/Math.max(1,(right-left)*0.45),2)-Math.pow((y-bottom-6)/Math.max(3,(bottom-top)*0.035),2))*12;
  for(let c=0;c<3;c++)data[offset+c]=background?background.data[(Math.min(background.height-1,Math.floor(y/h*background.height))*background.width+Math.min(background.width-1,Math.floor(x/w*background.width)))*4+c]:Math.round(250-shadow);
  data[offset+3]=255;mask[offset+3]=255;
  if(!productMask[y*w+x])continue;
  const p=project(t.inverse,x+0.5,y+0.5);
  if(p[0]<0||p[1]<0||p[0]>source.width-1||p[1]>source.height-1){invalid++;continue;}
  const original=sampleSource(source,p[0],p[1]);
  // Full original-product layer is restored AFTER the background. No model output
  // is sampled for product pixels; no healing, inpainting, denoising or redraw.
  for(let c=0;c<3;c++)data[offset+c]=Math.min(255,Math.round(original[c]*gain));
  mask[offset]=mask[offset+1]=mask[offset+2]=255;pixels++;luma+=(original[0]+original[1]+original[2])/3;
  if(x>0&&mask[offset-4]===255)sharpness+=Math.abs(data[offset]-data[offset-4]);
 }
 if(pixels<w*h*0.01||invalid>0)throw new Error('Product mapping is incomplete; original must be retained.');
 return {image:{width:w,height:h,data},mask:{width:w,height:h,data:mask},quality:{sampledProductPixels:pixels,invalidMappings:invalid,sharpness:sharpness/pixels,meanLuma:luma/pixels,exposureGain:gain}};
}
// BackgroundErase transport checks are not identity, authenticity or pixel-fidelity certification.
// Old generative/geometry artefacts stay stored, but cannot become new listing selections.
export function studioImageIsUsable(entry: StudioResult | null | undefined): boolean {
 if (!entry || entry.version !== SMART_STUDIO_VERSION || !['ready','review'].includes(entry.status) || typeof entry.enhancedUri !== 'string' || !entry.enhancedUri.startsWith('https://')) return false;
 if(entry.quality?.method==='manual-outline')return entry.manualVerified===true&&entry.approved===true&&entry.status==='ready'&&entry.quality.sourcePixelsOnly===true&&entry.quality.presentationVersion==='precision-presentation-v1'&&typeof entry.correctionId==='string'&&/^[a-f0-9]{64}$/.test(entry.sourceHash??'')&&/^[a-f0-9]{64}$/.test(entry.cacheKey??'')&&entry.variants?.transparentPng===entry.transparentUri&&entry.variants?.whitePng===entry.enhancedUri&&typeof entry.transparentUri==='string'&&entry.transparentUri.startsWith('https://')&&['sourceUnchanged','foregroundPresent','transparencyPresent','closeCrop'].every(key=>entry.quality.checks?.[key]===true);
 if(entry.quality?.method==='pixelhoover')return entry.quality.presentationVersion===EDGE_PRESENTATION_VERSION&&entry.quality.sourcePixelsOnly===true&&['sourceUnchanged','foregroundPresent','transparencyPresent','closeCrop'].every(key=>entry.quality.checks?.[key]===true);
 if(entry.quality?.method==='conventional')return [COIN_PRESENTATION_VERSION,COIN_LEGACY_PRESENTATION_VERSION].includes(entry.quality.presentationVersion??'')&&entry.quality.sourcePixelsOnly===true&&['validPng','dimensionsUnchanged','foregroundPresent','transparencyPresent','completeBoundary'].every(key=>entry.quality.checks?.[key]===true);
 return entry.quality?.method === 'backgrounderase' && entry.quality.provider === 'BackgroundErase' && BACKGROUND_ERASE_CHECKS.every(key => entry.quality.checks?.[key] === true);
}
/** A seller may explicitly choose a technically sound NumisEdge result even when rim review is advised.
 * The marketplace endpoint independently checks the server run and immutable storage bytes. */
export function numisEdgeListingCandidate(entry: StudioResult | null | undefined): boolean {
 return !!entry && entry.quality?.method==='pixelhoover' && !entry.restored && studioImageIsUsable(entry)
  && /^[a-f0-9]{64}$/.test(entry.sourceHash??'') && /^[a-f0-9]{64}$/.test(entry.cacheKey??'')
  && /^[a-f0-9]{64}$/.test(entry.engineBuildHash??'') && !!entry.engineVersion && !!entry.runId
  && typeof entry.transparentUri==='string' && entry.transparentUri.startsWith('https://')
  && entry.variants?.transparentPng===entry.transparentUri && entry.variants?.whitePng===entry.enhancedUri;
}
export function studioForOriginal(original: string, attributes: Record<string,any>): StudioResult | undefined {
 const entries = attributes?._smart_studio_images;
 const matches=entries&&typeof entries==='object'?Object.values(entries).filter((entry:any)=>entry?.originalUri===original&&entry.status==='ready'&&studioImageIsUsable(entry)) as StudioResult[]:[];
 return matches.find(entry=>entry.quality.method==='manual-outline'&&entry.manualPreferred!==false)??matches[0];
}
/** Presentation never mutates canonical original references or evidence metadata. */
export function processedItemPhotos(media: readonly string[], attributes: Record<string,any>): string[] {
 const entries = attributes?._smart_studio_images;
 if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return [];
 const accepted = Object.values(entries).filter((entry:any) => entry?.status === 'ready' && !entry.restored && entry.approved!==false && studioImageIsUsable(entry) && (media.includes(entry.originalUri) || media.includes(entry.enhancedUri))) as StudioResult[];
 return [...new Set(media.flatMap(uri => (()=>{const matches=accepted.filter(entry=>entry.originalUri===uri||entry.enhancedUri===uri);const manual=matches.find(entry=>entry.quality.method==='manual-outline'&&entry.manualPreferred!==false);return manual?[manual.enhancedUri!]:matches.map(entry=>entry.enhancedUri!);})()))];
}
export interface CaptureFrame {
 version: 'sensor-frame-v1'; originalUri: string; storageUri: string; width: number; height: number; hash?: string; slotId?: string;
}
/** Legacy-safe framing metadata: stored crops stay tied to an inventory original. */
export function captureFrames(attributes: Record<string,any>): CaptureFrame[] {
 const frames = Array.isArray(attributes?._capture_frames) ? attributes._capture_frames : [];
 return frames.filter((frame:any): frame is CaptureFrame => frame?.version === 'sensor-frame-v1' && typeof frame.originalUri === 'string' && typeof frame.storageUri === 'string' && frame.storageUri.startsWith('https://') && Number.isFinite(frame.width) && frame.width > 0 && Number.isFinite(frame.height) && frame.height > 0);
}
export function isCaptureFrame(uri: string, attributes: Record<string,any>): boolean {
 return captureFrames(attributes).some(frame => frame.storageUri === uri);
}
export function originalForStudioImage(uri: string, attributes: Record<string,any>): string {
 const entries = attributes?._smart_studio_images;
 const match = entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.values(entries).find((entry:any) => (entry?.enhancedUri === uri||['manual-outline','pixelhoover'].includes(entry?.quality?.method)&&entry?.transparentUri===uri) && (entry.status === 'ready'||numisEdgeListingCandidate(entry)) && studioImageIsUsable(entry)) as StudioResult | undefined : undefined;
 const frame = captureFrames(attributes).find(value => value.storageUri === uri);
 return match?.originalUri ?? frame?.originalUri ?? uri;
}
function marketplacePhotoForOriginal(original: string, attributes: Record<string,any>): string {
 const frames = captureFrames(attributes).filter(frame => frame.originalUri === original);
 const choice = attributes?._capture_photo_choices?.[original];
 if (choice === original) return original;
 if (typeof choice === 'string' && frames.some(frame => frame.storageUri === choice)) return choice;
 return frames[frames.length - 1]?.storageUri ?? original;
}
/** Collection display compatibility: verified previews are separate from listing choices and originals. */
export function studioPresentationUri(entry:StudioResult|null|undefined):string|undefined {
 if(!entry||entry.restored||!studioImageIsUsable(entry))return undefined;
 const transparent=entry.variants?.transparentPng;
 return typeof transparent==='string'&&transparent.startsWith('https://')?transparent:entry.enhancedUri;
}
function studioPhotoVersions(entry:StudioResult):Array<string|undefined> {
 return [entry.originalUri,entry.enhancedUri,entry.maskUri,entry.transparentUri,entry.variants?.transparentPng,entry.variants?.whitePng,entry.variants?.jpeg];
}
export function displayPhotoUri(uri:string,attributes:Record<string,any>):string {
 if(attributes?._photo_niche&&attributes._photo_niche!=='coins')return uri;
 const raw=attributes?._smart_studio_images;
 const entries=raw&&typeof raw==='object'&&!Array.isArray(raw)?Object.values(raw) as StudioResult[]:[];
 const original=captureFrames(attributes).find(frame=>frame.storageUri===uri)?.originalUri??uri;
 // Resolve an alternative presentation back to its own original, never another face.
 const matching=entries.find(entry=>entry&&studioPhotoVersions(entry).includes(original)&&studioPresentationUri(entry));
 const canonical=matching?.originalUri??original;
 const matches=entries.filter(entry=>entry?.originalUri===canonical&&studioPresentationUri(entry));
 const preferred=matches.find(entry=>entry.quality.method==='manual-outline'&&entry.manualPreferred!==false)
   ??matches.find(entry=>entry.quality.method!=='manual-outline');
 return studioPresentationUri(preferred)??(matching?canonical:uri);
}
export function naturalItemPhotos(media:readonly string[],attributes:Record<string,any>):string[] {
 return originalListingPhotos(Array.isArray(media)?media:[],attributes);
}
export function displayItemPhotos(media:readonly string[],attributes:Record<string,any>):string[] {
 const photos=Array.isArray(media)?media:[];
 const originals=naturalItemPhotos(photos,attributes);
 if(attributes?._photo_niche&&attributes._photo_niche!=='coins')return originals;
 // Preserve legacy source-only records whilst excluding attribution references.
 const source=originals.length?originals:photos.filter(uri=>typeof uri==='string'&&uri.length>0&&!uri.includes('/references/'));
 return [...new Set(source.map(uri=>displayPhotoUri(uri,attributes)))];
}
export function preferredStudioImage(media:readonly string[],attributes:Record<string,any>):string|undefined {
 return preferredListingPhotos(media,attributes)[0];
}
export function preferredListingPhotos(media: readonly string[], attributes: Record<string,any>): string[] {
 media=media.filter(uri=>!privateListingOriginal(uri,attributes));
 const originals=originalListingPhotos(media,attributes);
 const numis=Object.values(attributes?._smart_studio_images??{}).filter((entry:any)=>entry?.status==='ready'&&!entry.restored&&entry.approved!==false&&studioImageIsUsable(entry)&&['conventional','pixelhoover','manual-outline'].includes(entry.quality.method??'')&&(entry.quality.method!=='pixelhoover'||numisEdgeListingCandidate(entry))&&originals.includes(entry.originalUri)) as StudioResult[];
 if(numis.length)return originals.map(uri=>{const entry=numis.find(e=>e.originalUri===uri&&e.quality.method==='manual-outline'&&e.manualPreferred!==false)??numis.find(e=>e.originalUri===uri);return (entry?.quality.method==='pixelhoover'?entry.enhancedUri:entry?.variants?.jpeg??entry?.enhancedUri)??marketplacePhotoForOriginal(uri,attributes);});
 const frames = captureFrames(attributes);
 if (frames.length) return originalListingPhotos(media,attributes).map(uri => marketplacePhotoForOriginal(uri,attributes));
 if (attributes?._stamp_suggestions != null) return originalListingPhotos(media,attributes);
 const processed = processedItemPhotos(media,attributes).filter(uri=>availableListingPhotos(media,attributes).includes(uri));
 if (processed.length) return processed; // Item-wide policy: never mix originals with processed views.
 const entries = attributes?._smart_studio_images;
 const derivatives = new Set(entries && typeof entries === 'object' ? Object.values(entries).flatMap((entry:any) => [entry?.enhancedUri,entry?.maskUri]) : []);
 return [...new Set(media.filter(uri => typeof uri === 'string' && uri.length > 0 && !derivatives.has(uri) && !/\/(?:studio|references)\//i.test(uri.split('?')[0])))];
}
/** Seller choices are independent from the processed-only inventory gallery. */
export function originalListingPhotos(media: readonly string[], attributes: Record<string,any>): string[] {
 const entries = attributes?._smart_studio_images;
 const derivatives = new Set(entries && typeof entries === 'object' ? Object.values(entries).flatMap((entry:any) => [entry?.enhancedUri,entry?.maskUri]) : []);
 return [...new Set(media.filter(uri => typeof uri === 'string' && uri.startsWith('https://') && !derivatives.has(uri) && !/\/(?:studio|references)\//i.test(uri.split('?')[0])))];
}
function privateListingOriginal(uri:string,attributes:Record<string,any>):boolean {
 return Array.isArray(attributes?._rapid_photo_roles)&&attributes._rapid_photo_roles.some((role:any)=>role?.original===uri&&role.role==='evidence');
}
export function availableListingPhotos(media: readonly string[], attributes: Record<string,any>): string[] {
 const originals=originalListingPhotos(media,attributes).filter(uri=>!privateListingOriginal(uri,attributes));
 return [...new Set(originals.flatMap(uri => {
  const entries=Object.values(attributes?._smart_studio_images??{}).filter((e:any)=>e?.originalUri===uri&&(numisEdgeListingCandidate(e)||(e.status==='ready'&&e.approved!==false&&!e.restored&&studioImageIsUsable(e)&&e.quality.method!=='pixelhoover'))) as StudioResult[];
  return [uri,...captureFrames(attributes).filter(frame=>frame.originalUri===uri).map(frame=>frame.storageUri),...entries.flatMap(entry=>{
   if(numisEdgeListingCandidate(entry))return [entry.enhancedUri!,entry.transparentUri!];
   const v=entry.variants,pair=v?.pairOriginals?.length===2&&v.pairOriginals.every(original=>originals.includes(original));
   return [entry.enhancedUri,...(['conventional','pixelhoover','manual-outline'].includes(entry.quality.method??'')?[v?.whitePng,v?.jpeg,...(entry.quality.method==='manual-outline'?[v?.transparentPng]:[]),...(pair?[v?.combinedPng,v?.combinedJpeg]:[])]:[])].filter((value):value is string=>typeof value==='string'&&value.startsWith('https://'));
  })];
 }))];
}
/** Never upgrade, replace, drop or re-order an explicit seller selection. */
export function selectedListingPhotos(media: readonly string[], attributes: Record<string,any>, selection: unknown = attributes?.ebay_listing_media): string[] {
 return Array.isArray(selection) ? [...selection] : preferredListingPhotos(media,attributes);
}
/** Capture completeness stays enforced separately; sellers choose which views buyers see. */
export function processedListingPhotoIssue(media: readonly string[], attributes: Record<string,any>, selected: readonly string[]): string | null {
 const allowed = availableListingPhotos(media,attributes);
 if (selected.length > 12 || new Set(selected).size !== selected.length) return 'Select at most 12 distinct listing photos; nothing is silently truncated.';
 return selected.some(uri => typeof uri !== 'string' || !allowed.includes(uri)) ? 'Choose originals or verified background-removed photos attached to this item.' : null;
}
export interface CapturedPresentationPhoto { uri: string; originalStorageUri?: string; studio?: StudioResult; manualCorrection?:{correctionId:string;transparentUrl:string} }
export function capturedPresentationUri(photo: CapturedPresentationPhoto, _nicheId?:string): string {
 return photo.manualCorrection?.transparentUrl??(photo.studio?.status === 'ready' && !photo.studio.restored && studioImageIsUsable(photo.studio) ? photo.studio.enhancedUri! : photo.originalStorageUri ?? photo.uri);
}
export function visibleCapturedPhotos<T extends CapturedPresentationPhoto>(photos: readonly T[]): T[] {
 // One view per retained photo: a manual cutout must never hide the other originals.
 return [...photos];
}

