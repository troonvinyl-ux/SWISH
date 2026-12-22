import {edgeParameter as ep} from './swishEdgeParameterScope.ts';
import {refineDualRim} from './swishEdgeDualRim.ts';
import {simplePolygon} from './phq_evolution_2_0_2_baseline__src_lib_pixelhoover_polygon.ts';
export interface RawImageBuffer {width:number;height:number;data:Uint8ClampedArray}
export interface Point {x:number;y:number}
export interface CoinRemovalResult {image:RawImageBuffer;boundaryPolygon:Point[];centroid:Point;originalBounds:{left:number;top:number;right:number;bottom:number}}
export function detectCoinFence(original:RawImageBuffer):{originalPolygon:Point[];originalCentroid:Point;candidateCount:number;analysis:{width:number;height:number;lab:Float32Array}}{
const {width:origW,height:origH,data:origData}=original;
const maxDim=ep('analysisSize',380),scale=Math.min(1,maxDim/Math.max(origW,origH)),w=Math.max(32,Math.round(origW*scale)),h=Math.max(32,Math.round(origH*scale));
const smallData=downscaleBilinear(origData,origW,origH,w,h);
const rawLab=rgbaToLab(smallData,w,h),lab=blurLab3x3(rawLab,w,h);
const {center:estCenter,radius:estRadius}=locateCoinByGradientVoting(lab,w,h);
const bgLab=sampleLocalRingLab(lab,w,h,estCenter,estRadius);
const signal=new Float32Array(w*h),bgDistances=new Float32Array(w*h),maxRoiR=estRadius*ep('roiRadius',1.32);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
const idx=y*w+x;if(Math.hypot(x-estCenter.x,y-estCenter.y)>maxRoiR)continue;
const l=lab[idx*3],a=lab[idx*3+1],b=lab[idx*3+2];
const dist=Math.hypot((l-bgLab[0])*ep('luminanceWeight',.9),(a-bgLab[1])*ep('chromaWeight',1.65),(b-bgLab[2])*ep('chromaWeight',1.65));bgDistances[idx]=dist;
let sobel=0;if(x>0&&x<w-1&&y>0&&y<h-1){const lum=(xx:number,yy:number)=>lab[(yy*w+xx)*3];
const gx=-lum(x-1,y-1)+lum(x+1,y-1)-2*lum(x-1,y)+2*lum(x+1,y)-lum(x-1,y+1)+lum(x+1,y+1);
const gy=-lum(x-1,y-1)-2*lum(x,y-1)-lum(x+1,y-1)+lum(x-1,y+1)+2*lum(x,y+1)+lum(x+1,y+1);sobel=Math.hypot(gx,gy)*ep('gradientWeight',.28);}
signal[idx]=Math.max(dist,sobel);}
const thresh=computeOtsuThreshold(new Float32Array(Array.from(signal).filter(v=>v>0)))*ep('thresholdScale',1),rawMask=new Uint8Array(w*h);
for(let i=0;i<w*h;i++)rawMask[i]=signal[i]>=thresh?1:0;
const openedMask=morphOpen(rawMask,w,h,ep('openRadius',3)),coinMask=extractCentralComponent(openedMask,w,h,estCenter),sealedMask=morphClose(fillInteriorHoles(coinMask,w,h),w,h,ep('closeRadius',2));
const centroid={...estCenter},maxSearchR=Math.hypot(w,h)*.5;
function trace(){
 const baseRadii=new Float32Array(360);
 for(let deg=0;deg<360;deg++){
 const rad=deg*Math.PI/180,ux=Math.cos(rad),uy=Math.sin(rad);
 for(let r=1;r<maxSearchR;r+=.5){const x=Math.round(centroid.x+ux*r),y=Math.round(centroid.y+uy*r);if(x<0||x>=w||y<0||y>=h)break;if(sealedMask[y*w+x])baseRadii[deg]=r;}
 }
 return closePolarRadiiSmart(baseRadii,lab,centroid,w,h,bgLab);
}
for(let pass=0;pass<2;pass++){
 const rr=trace();let sx=0,sy=0;
 for(let d=0;d<180;d++){const a=d*Math.PI/180,delta=(rr[d]-rr[d+180])*.5;sx+=Math.cos(a)*delta;sy+=Math.sin(a)*delta;}
 centroid.x+=sx/90;centroid.y+=sy/90;
}
const bridgedRadii=trace();
function sampleChannel(x:number,y:number,c:number){
 x=Math.max(0,Math.min(w-1.001,x));y=Math.max(0,Math.min(h-1.001,y));
 const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
 const i=(iy*w+ix)*3+c;
 return (lab[i]*(1-fx)+lab[i+3]*fx)*(1-fy)+(lab[i+w*3]*(1-fx)+lab[i+w*3+3]*fx)*fy;
}
const plateauCandidates=detectShadowPlateauRimCandidates(lab,w,h,centroid,bridgedRadii);
const refinedGuideRadii=ep('shadowEnabled',1)?applyShadowPlateauCorrection(bridgedRadii,plateauCandidates,ep('shadowTaper',10)):bridgedRadii;
const snappedRadii=trackClosedRimDP(lab,w,h,centroid,refinedGuideRadii);
const smoothRadii=new Float32Array(360);
for(let i=0;i<360;i++){let sum=0,wSum=0;for(let k=-ep('smoothWindow',3);k<=ep('smoothWindow',3);k++){const idx=(i+k+360)%360,weight=Math.exp(-(k*k)/ep('smoothVariance',5));sum+=snappedRadii[idx]*weight;wSum+=weight;}smoothRadii[i]=sum/wSum;}
const scaleX=origW/w,scaleY=origH/h,fullPolygon:Point[]=[];let minX=origW,minY=origH,maxX=0,maxY=0;
for(let deg=0;deg<360;deg++){const rad=deg*Math.PI/180,fx=Math.max(0,Math.min(origW-1,(centroid.x+Math.cos(rad)*smoothRadii[deg])*scaleX)),fy=Math.max(0,Math.min(origH-1,(centroid.y+Math.sin(rad)*smoothRadii[deg])*scaleY));fullPolygon.push({x:fx,y:fy});if(fx<minX)minX=fx;if(fy<minY)minY=fy;if(fx>maxX)maxX=fx;if(fy>maxY)maxY=fy;}
return {candidateCount:plateauCandidates.length,originalPolygon:fullPolygon,originalCentroid:{x:centroid.x*scaleX,y:centroid.y*scaleY},analysis:{width:w,height:h,lab}};
}
function closePolarRadii(radii: Float32Array, windowDeg = 22): Float32Array {
  const n = radii.length;
  const dilated = new Float32Array(n);
  const closed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let maxR = 0;
    for (let k = -windowDeg; k <= windowDeg; k++) {
      const r = radii[(i + k + n) % n];
      if (r > maxR) maxR = r;
    }
    dilated[i] = maxR;
  }
  for (let i = 0; i < n; i++) {
    let minR = Infinity;
    for (let k = -windowDeg; k <= windowDeg; k++) {
      const r = dilated[(i + k + n) % n];
      if (r < minR) minR = r;
    }
    closed[i] = Math.max(radii[i], minR);
  }
  return closed;
}
function closePolarRadiiSmart(radii: Float32Array, lab: Float32Array, centroid: Point, w:number,h:number,bgLab:[number,number,number]):Float32Array {
const tightClosed=closePolarRadii(radii,ep('tightArc',11)), wideClosed=closePolarRadii(radii,ep('wideArc',45));
const out=new Float32Array(360);
for(let deg=0;deg<360;deg++){
if(wideClosed[deg]<=tightClosed[deg]+0.5){out[deg]=tightClosed[deg];continue;}
const rad=deg*Math.PI/180, cos=Math.cos(rad),sin=Math.sin(rad);
const midR=(tightClosed[deg]+wideClosed[deg])*0.5;
const mx=Math.max(2,Math.min(w-3,Math.round(centroid.x+cos*midR))),my=Math.max(2,Math.min(h-3,Math.round(centroid.y+sin*midR)));
const tex=localLuminanceStd(lab,w,h,mx,my),lDiff=Math.abs(lab[(my*w+mx)*3]-bgLab[0]);
let rimEdgeScore=0;
for(let dr=-2;dr<=2;dr++){
const rr=wideClosed[deg]+dr,rx=Math.max(1,Math.min(w-2,Math.round(centroid.x+cos*rr))),ry=Math.max(1,Math.min(h-2,Math.round(centroid.y+sin*rr)));
const gx=lab[(ry*w+rx+1)*3]-lab[(ry*w+rx-1)*3],gy=lab[((ry+1)*w+rx)*3]-lab[((ry-1)*w+rx)*3];
rimEdgeScore=Math.max(rimEdgeScore,Math.hypot(gx,gy));}
out[deg]=tex>=ep('textureThreshold',2.6)||lDiff>=7||rimEdgeScore>=ep('rimEdgeThreshold',8)?wideClosed[deg]:tightClosed[deg];}

const rawConfirmed=new Uint8Array(360); const candidateRadii=new Float32Array(360);
for(let deg=0;deg<360;deg++){const oppDeg=(deg+180)%360,oppWin:number[]=[];
for(let k=-8;k<=8;k++)oppWin.push(out[(oppDeg+k+360)%360]);
oppWin.sort((a,b)=>a-b);const oppMedianR=oppWin[Math.floor(oppWin.length/2)];candidateRadii[deg]=oppMedianR*0.95;if(out[deg]<oppMedianR*0.86){
const candidateR=oppMedianR*0.95,rad=deg*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
const midR=(out[deg]+candidateR)*0.5;
const mx=Math.max(2,Math.min(w-3,Math.round(centroid.x+cos*midR)));
const my=Math.max(2,Math.min(h-3,Math.round(centroid.y+sin*midR)));
const midTex=localLuminanceStd(lab,w,h,mx,my);
let candidateRimGrad=0;
for(let dr=-2;dr<=2;dr++){
const rr=candidateR+dr;
const gL=sampleLabChannel(lab,w,h,centroid.x+cos*(rr+1.5),centroid.y+sin*(rr+1.5),0)-sampleLabChannel(lab,w,h,centroid.x+cos*(rr-1.5),centroid.y+sin*(rr-1.5),0);
const gA=sampleLabChannel(lab,w,h,centroid.x+cos*(rr+1.5),centroid.y+sin*(rr+1.5),1)-sampleLabChannel(lab,w,h,centroid.x+cos*(rr-1.5),centroid.y+sin*(rr-1.5),1);
const gB=sampleLabChannel(lab,w,h,centroid.x+cos*(rr+1.5),centroid.y+sin*(rr+1.5),2)-sampleLabChannel(lab,w,h,centroid.x+cos*(rr-1.5),centroid.y+sin*(rr-1.5),2);
candidateRimGrad=Math.max(candidateRimGrad,Math.hypot(gL,gA*1.5,gB*1.5));
}
if(midTex>=3.2||candidateRimGrad>=10)rawConfirmed[deg]=1;
}}
const symOut=new Float32Array(360);
for(let deg=0;deg<360;deg++){
if(out[deg]>=candidateRadii[deg]*(0.86/0.95)){symOut[deg]=out[deg];continue;}
let neighborSupport=0;
for(let k=-7;k<=7;k++)if(rawConfirmed[(deg+k+360)%360]===1)neighborSupport++;
symOut[deg]=neighborSupport>=5?candidateRadii[deg]:out[deg];
}
return symOut;
}
function localLuminanceStd(lab:Float32Array,w:number,h:number,cx:number,cy:number):number{
let sum=0,sumSq=0,count=0;
for(let dy=-2;dy<=2;dy++){const y=cy+dy;if(y<0||y>=h)continue;for(let dx=-2;dx<=2;dx++){const x=cx+dx;if(x<0||x>=w)continue;const l=lab[(y*w+x)*3];sum+=l;sumSq+=l*l;count++;}}
const mean=sum/count;return Math.sqrt(Math.max(0,sumSq/count-mean*mean));
}
function downscaleBilinear(src:Uint8ClampedArray,srcW:number,srcH:number,dstW:number,dstH:number):Uint8ClampedArray{
const dst=new Uint8ClampedArray(dstW*dstH*4),xRatio=(srcW-1)/Math.max(1,dstW-1),yRatio=(srcH-1)/Math.max(1,dstH-1);
for(let y=0;y<dstH;y++){const sy=y*yRatio,y0=Math.floor(sy),y1=Math.min(srcH-1,y0+1),wy=sy-y0;
for(let x=0;x<dstW;x++){const sx=x*xRatio,x0=Math.floor(sx),x1=Math.min(srcW-1,x0+1),wx=sx-x0,i00=(y0*srcW+x0)*4,i10=(y0*srcW+x1)*4,i01=(y1*srcW+x0)*4,i11=(y1*srcW+x1)*4,out=(y*dstW+x)*4;
for(let c=0;c<3;c++){const top=src[i00+c]*(1-wx)+src[i10+c]*wx;const bot=src[i01+c]*(1-wx)+src[i11+c]*wx;dst[out+c]=Math.round(top*(1-wy)+bot*wy);}dst[out+3]=255;}}
return dst;
}
function rgbaToLab(rgba:Uint8ClampedArray,w:number,h:number):Float32Array{
const lab=new Float32Array(w*h*3);
for(let i=0;i<w*h;i++){let r=rgba[i*4]/255,g=rgba[i*4+1]/255,b=rgba[i*4+2]/255;
r=r>.04045?Math.pow((r+.055)/1.055,2.4):r/12.92;g=g>.04045?Math.pow((g+.055)/1.055,2.4):g/12.92;b=b>.04045?Math.pow((b+.055)/1.055,2.4):b/12.92;
let x=(r*.4124+g*.3576+b*.1805)/.95047,y=(r*.2126+g*.7152+b*.0722)/1.0,z=(r*.0193+g*.1192+b*.9505)/1.08883;
const f=(t:number)=>t>.008856?Math.cbrt(t):7.787*t+16/116,fx=f(x),fy=f(y),fz=f(z);
lab[i*3]=116*fy-16;lab[i*3+1]=500*(fx-fy);lab[i*3+2]=200*(fy-fz);}
return lab;}
function blurLab3x3(lab:Float32Array,w:number,h:number):Float32Array{
const out=new Float32Array(lab.length);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sL=0,sA=0,sB=0,count=0;
for(let dy=-ep('blurRadius',1);dy<=ep('blurRadius',1);dy++){const ny=y+dy;if(ny<0||ny>=h)continue;for(let dx=-ep('blurRadius',1);dx<=ep('blurRadius',1);dx++){const nx=x+dx;if(nx<0||nx>=w)continue;const idx=(ny*w+nx)*3;sL+=lab[idx];sA+=lab[idx+1];sB+=lab[idx+2];count++;}}
const o=(y*w+x)*3;const strength=ep('blurStrength',1);out[o]=strength===1?sL/count:lab[o]*(1-strength)+sL/count*strength;out[o+1]=strength===1?sA/count:lab[o+1]*(1-strength)+sA/count*strength;out[o+2]=strength===1?sB/count:lab[o+2]*(1-strength)+sB/count*strength;}
return out;}
function sampleBorderLab(lab:Float32Array,w:number,h:number):[number,number,number]{
const ls:number[]=[],as:number[]=[],bs:number[]=[],margin=Math.max(4,Math.round(Math.min(w,h)*.04));
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const isBorder=x<margin||x>=w-margin||y<margin||y>=h-margin,isTopLeftGlareZone=x<w*.35&&y<h*.25;if(isBorder&&!isTopLeftGlareZone){const idx=(y*w+x)*3;ls.push(lab[idx]);as.push(lab[idx+1]);bs.push(lab[idx+2]);}}
const median=(arr:number[])=>{const sorted=arr.slice().sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]??0;};
return [median(ls),median(as),median(bs)];}
function computeOtsuThreshold(values:Float32Array):number{
let maxVal=1;for(let i=0;i<values.length;i++)if(values[i]>maxVal)maxVal=values[i];
const bins=256,hist=new Int32Array(bins);
for(let i=0;i<values.length;i++){const b=Math.min(bins-1,Math.floor((values[i]/maxVal)*(bins-1)));hist[b]++;}
let sum=0;for(let i=0;i<bins;i++)sum+=i*hist[i];let sumB=0,wB=0,maxVar=0,bestBin=0;const total=values.length;
for(let i=0;i<bins;i++){wB+=hist[i];if(wB===0)continue;const wF=total-wB;if(wF===0)break;sumB+=i*hist[i];const mB=sumB/wB,mF=(sum-sumB)/wF,variance=wB*wF*(mB-mF)*(mB-mF);if(variance>maxVar){maxVar=variance;bestBin=i;}}
return(bestBin/(bins-1))*maxVal;}
function morphDisk(mask:Uint8Array,w:number,h:number,radius:number,dilate:boolean):Uint8Array{
const out=new Uint8Array(w*h),r2=radius*radius,offsets:Array<[number,number]>=[];
for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++)if(dx*dx+dy*dy<=r2)offsets.push([dx,dy]);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){let result=dilate?0:1;for(let k=0;k<offsets.length;k++){const nx=x+offsets[k][0],ny=y+offsets[k][1];if(nx<0||nx>=w||ny<0||ny>=h){if(!dilate){result=0;break;}continue;}const val=mask[ny*w+nx];if(dilate&&val===1){result=1;break;}if(!dilate&&val===0){result=0;break;}}out[y*w+x]=result;}
return out;}
function morphOpen(mask:Uint8Array,w:number,h:number,radius:number):Uint8Array{return morphDisk(morphDisk(mask,w,h,radius,false),w,h,radius,true);}
function morphClose(mask:Uint8Array,w:number,h:number,radius:number):Uint8Array{return morphDisk(morphDisk(mask,w,h,radius,true),w,h,radius,false);}
function extractCentralComponent(mask:Uint8Array,w:number,h:number,center:Point):Uint8Array{
const visited=new Uint8Array(w*h),queue=new Int32Array(w*h);let bestScore=-1,bestPixels:number[]=[];const cx=center.x,cy=center.y,maxDist=Math.hypot(cx,cy);
for(let i=0;i<w*h;i++){if(mask[i]===0||visited[i])continue;let head=0,tail=0;queue[tail++]=i;visited[i]=1;const component:number[]=[];let sumX=0,sumY=0;
while(head<tail){const curr=queue[head++];component.push(curr);const x=curr%w,y=(curr-x)/w;sumX+=x;sumY+=y;const neighbors=[curr-1,curr+1,curr-w,curr+w];for(let n=0;n<4;n++){const next=neighbors[n];if(next<0||next>=w*h||visited[next]||mask[next]===0)continue;const nx=next%w;if(Math.abs(nx-x)>1)continue;visited[next]=1;queue[tail++]=next;}}
const meanX=sumX/component.length,meanY=sumY/component.length,centerWeight=1-Math.min(.8,Math.hypot(meanX-cx,meanY-cy)/maxDist),score=component.length*centerWeight;if(score>bestScore){bestScore=score;bestPixels=component;}}
const out=new Uint8Array(w*h);for(let i=0;i<bestPixels.length;i++)out[bestPixels[i]]=1;return out;}
function fillInteriorHoles(mask:Uint8Array,w:number,h:number):Uint8Array{
const exterior=new Uint8Array(w*h),queue=new Int32Array(w*h);let head=0,tail=0;
for(let x=0;x<w;x++){if(mask[x]===0&&!exterior[x]){exterior[x]=1;queue[tail++]=x;}const bot=(h-1)*w+x;if(mask[bot]===0&&!exterior[bot]){exterior[bot]=1;queue[tail++]=bot;}}
for(let y=0;y<h;y++){const left=y*w;if(mask[left]===0&&!exterior[left]){exterior[left]=1;queue[tail++]=left;}const right=y*w+(w-1);if(mask[right]===0&&!exterior[right]){exterior[right]=1;queue[tail++]=right;}}
while(head<tail){const curr=queue[head++],x=curr%w,neighbors=[curr-1,curr+1,curr-w,curr+w];for(let n=0;n<4;n++){const next=neighbors[n];if(next<0||next>=w*h||exterior[next]||mask[next]===1)continue;const nx=next%w;if(Math.abs(nx-x)>1)continue;exterior[next]=1;queue[tail++]=next;}}
const filled=new Uint8Array(w*h);for(let i=0;i<w*h;i++)filled[i]=exterior[i]===1?0:1;return filled;}
function computeMaskCentroid(mask:Uint8Array,w:number,h:number):Point{
let sumX=0,sumY=0,count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]===1){sumX+=x;sumY+=y;count++;}
return count>0?{x:sumX/count,y:sumY/count}:{x:w/2,y:h/2};}
function computeExteriorBgThreshold(
  bgDistances: Float32Array, sealedMask: Uint8Array, w: number, h: number
): number {
  const exteriorDists: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (sealedMask[i] === 0) exteriorDists.push(bgDistances[i]);
  }
  if (exteriorDists.length === 0) return 15;
  exteriorDists.sort((a, b) => a - b);
  const p85 = exteriorDists[Math.floor(exteriorDists.length * 0.85)];
  return Math.max(12, Math.min(26, p85 * 0.95));
}
function sampleBilinearScalar(arr:Float32Array,w:number,h:number,x:number,y:number):number{
const cx=Math.max(0,Math.min(w-1.001,x)),cy=Math.max(0,Math.min(h-1.001,y)),x0=Math.floor(cx),y0=Math.floor(cy),wx=cx-x0,wy=cy-y0,v00=arr[y0*w+x0],v10=arr[y0*w+x0+1],v01=arr[(y0+1)*w+x0],v11=arr[(y0+1)*w+x0+1];
return(v00*(1-wx)+v10*wx)*(1-wy)+(v01*(1-wx)+v11*wx)*wy;}
function rasterizePolygon(polygon:Point[],w:number,h:number):Uint8Array{
const mask=new Uint8Array(w*h),n=polygon.length;if(n<3)return mask;
for(let y=0;y<h;y++){const py=y+.5,nodes:number[]=[];let j=n-1;for(let i=0;i<n;i++){const yi=polygon[i].y,yj=polygon[j].y,xi=polygon[i].x,xj=polygon[j].x;if((yi<py&&yj>=py)||(yj<py&&yi>=py))nodes.push(xi+((py-yi)/(yj-yi))*(xj-xi));j=i;}
nodes.sort((a,b)=>a-b);for(let i=0;i<nodes.length-1;i+=2){const startX=Math.max(0,Math.ceil(nodes[i]-.5)),endX=Math.min(w-1,Math.floor(nodes[i+1]-.5));for(let x=startX;x<=endX;x++)mask[y*w+x]=1;}}
return mask;}


function locateCoinByGradientVoting(lab:Float32Array,w:number,h:number):{center:Point;radius:number}{
const minDim=Math.min(w,h),minR=Math.round(minDim*.14),maxR=Math.round(minDim*.44),step=2,gw=Math.ceil(w/step),gh=Math.ceil(h/step),acc=new Float32Array(gw*gh),radAcc=new Float32Array(gw*gh);
for(let y=2;y<h-2;y+=2)for(let x=2;x<w-2;x+=2){
const at=(yy:number,xx:number,c:number)=>lab[(yy*w+xx)*3+c];
const gxL=at(y,x+1,0)-at(y,x-1,0),gyL=at(y+1,x,0)-at(y-1,x,0),gxC=Math.hypot(at(y,x+1,1)-at(y,x-1,1),at(y,x+1,2)-at(y,x-1,2)),gyC=Math.hypot(at(y+1,x,1)-at(y-1,x,1),at(y+1,x,2)-at(y-1,x,2));
const mag=Math.hypot(gxL,gyL)+Math.hypot(gxC,gyC)*1.5;if(mag<6)continue;
const angle=Math.atan2(gyL,gxL),cos=Math.cos(angle),sin=Math.sin(angle);
for(const dir of [-1,1])for(let r=minR;r<=maxR;r+=3){const cx=Math.round((x+dir*cos*r)/step),cy=Math.round((y+dir*sin*r)/step);if(cx<1||cx>=gw-1||cy<1||cy>=gh-1)continue;const normDist=Math.hypot(cx-gw/2,cy-gh/2)/Math.hypot(gw/2,gh/2),weight=mag*(1-.55*normDist),i=cy*gw+cx;acc[i]+=weight;radAcc[i]+=r*weight;}}
let bestScore=-1,bestIdx=Math.floor(gh/2)*gw+Math.floor(gw/2);for(let i=0;i<acc.length;i++)if(acc[i]>bestScore){bestScore=acc[i];bestIdx=i;}
const radius=bestScore>0?radAcc[bestIdx]/bestScore:minDim*.28;return {center:{x:(bestIdx%gw)*step,y:Math.floor(bestIdx/gw)*step},radius:Math.max(minR,Math.min(maxR,radius))};}
function sampleLocalRingLab(lab:Float32Array,w:number,h:number,center:Point,radius:number):[number,number,number]{const ls:number[]=[],as:number[]=[],bs:number[]=[],rInner=radius*1.18,rOuter=radius*1.48;
for(let y=Math.max(0,Math.floor(center.y-rOuter));y<=Math.min(h-1,Math.ceil(center.y+rOuter));y++)for(let x=Math.max(0,Math.floor(center.x-rOuter));x<=Math.min(w-1,Math.ceil(center.x+rOuter));x++){const d=Math.hypot(x-center.x,y-center.y);if(d>=rInner&&d<=rOuter){const i=(y*w+x)*3;ls.push(lab[i]);as.push(lab[i+1]);bs.push(lab[i+2]);}}
if(ls.length<20)return sampleBorderLab(lab,w,h);const median=(a:number[])=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)];return [median(ls),median(as),median(bs)];}

function trackClosedRimDP(lab:Float32Array,w:number,h:number,center:Point,guideRadii:Float32Array):Float32Array{
const N=360,searchIn=ep('searchIn',11),searchOut=ep('searchOut',5),step=.5,M=Math.round((searchIn+searchOut)/step)+1;
const energy=new Float32Array(N*M);
for(let deg=0;deg<N;deg++){
const rad=deg*Math.PI/180,ux=Math.cos(rad),uy=Math.sin(rad),baseR=guideRadii[deg];
const rayGrad=new Float32Array(M);let maxG=0;
for(let m=0;m<M;m++){
const r=baseR-searchIn+m*step;if(r<5)continue;
const xo=center.x+ux*(r+1.5),yo=center.y+uy*(r+1.5),xi=center.x+ux*(r-1.5),yi=center.y+uy*(r-1.5);
const dL=sampleLabChannel(lab,w,h,xo,yo,0)-sampleLabChannel(lab,w,h,xi,yi,0);
const dA=(sampleLabChannel(lab,w,h,xo,yo,1)-sampleLabChannel(lab,w,h,xi,yi,1))*1.5;
const dB=(sampleLabChannel(lab,w,h,xo,yo,2)-sampleLabChannel(lab,w,h,xi,yi,2))*1.5;
const g=Math.hypot(dL,dA,dB);rayGrad[m]=g;if(g>maxG)maxG=g;
}
let passedOuterRim=false;const outerThreshold=Math.max(5.5,maxG*.30);
for(let m=M-1;m>=0;m--){
const outerBias=1+(m/M)*.45;
if(!passedOuterRim){energy[deg*M+m]=rayGrad[m]*outerBias;if(rayGrad[m]>=outerThreshold&&m<M-2&&rayGrad[m]>=rayGrad[m+1])passedOuterRim=true;}
else energy[deg*M+m]=rayGrad[m]*.35;
}}
const dp=new Float32Array(N*M),back=new Int16Array(N*M),smoothnessPenalty=ep('smoothnessPenalty',2.8),maxJump=ep('maxJump',4);
for(let m=0;m<M;m++)dp[m]=energy[m];
for(let pass=0;pass<2;pass++){
if(pass===1){for(let m=0;m<M;m++){let bestScore=-Infinity,bestPrev=m;
for(let pm=Math.max(0,m-maxJump);pm<=Math.min(M-1,m+maxJump);pm++){const jump=(m-pm)*step,score=dp[(N-1)*M+pm]-smoothnessPenalty*jump*jump;if(score>bestScore){bestScore=score;bestPrev=pm;}}
dp[m]=bestScore+energy[m];back[m]=bestPrev;}}
for(let deg=1;deg<N;deg++){for(let m=0;m<M;m++){let bestScore=-Infinity,bestPrev=m;
for(let pm=Math.max(0,m-maxJump);pm<=Math.min(M-1,m+maxJump);pm++){const jump=(m-pm)*step,score=dp[(deg-1)*M+pm]-smoothnessPenalty*jump*jump;if(score>bestScore){bestScore=score;bestPrev=pm;}}
dp[deg*M+m]=bestScore+energy[deg*M+m];back[deg*M+m]=bestPrev;}}}
let bestEnd=0;for(let m=1;m<M;m++)if(dp[(N-1)*M+m]>dp[(N-1)*M+bestEnd])bestEnd=m;
const result=new Float32Array(N);let currM=bestEnd;
for(let deg=N-1;deg>=0;deg--){result[deg]=guideRadii[deg]-searchIn+currM*step;currM=back[deg*M+currM];}
return result;
}
function sampleLabChannel(lab:Float32Array,w:number,h:number,x:number,y:number,ch:number):number{
const cx=Math.max(0,Math.min(w-1.001,x)),cy=Math.max(0,Math.min(h-1.001,y)),x0=Math.floor(cx),y0=Math.floor(cy),wx=cx-x0,wy=cy-y0;
const v00=lab[(y0*w+x0)*3+ch],v10=lab[(y0*w+x0+1)*3+ch],v01=lab[((y0+1)*w+x0)*3+ch],v11=lab[((y0+1)*w+x0+1)*3+ch];
return (v00*(1-wx)+v10*wx)*(1-wy)+(v01*(1-wx)+v11*wx)*wy;
}

// Recovered V3 detector: exact thresholds from the successful diagnostic.
interface PlateauRimCandidate {deg:number;candidateRimR:number}
function detectShadowPlateauRimCandidates(lab:Float32Array,w:number,h:number,center:Point,guideRadii:Float32Array):PlateauRimCandidate[]{
const candidates:PlateauRimCandidate[]=[];
for(let deg=0;deg<360;deg++){
const gR=guideRadii[deg];if(gR<15)continue;
const rad=deg*Math.PI/180,ux=Math.cos(rad),uy=Math.sin(rad);
const lOutside=sampleLabChannel(lab,w,h,center.x+ux*(gR+3),center.y+uy*(gR+3),0);
const lAtGuide=sampleLabChannel(lab,w,h,center.x+ux*gR,center.y+uy*gR,0);
if(lOutside<42||lAtGuide>lOutside-6)continue;
const maxInwardPx=Math.max(8,Math.round(gR*.22));
let consecutiveSmooth=0,maxSmoothRun=0,plateauInnerOffset=0;
for(let offset=-2;offset>=-maxInwardPx;offset--){
const r=gR+offset;
const sx=Math.max(2,Math.min(w-3,Math.round(center.x+ux*r))),sy=Math.max(2,Math.min(h-3,Math.round(center.y+uy*r)));
const l=lab[(sy*w+sx)*3],tex=localLuminanceStd(lab,w,h,sx,sy);
if(l>=26&&l<=45&&tex<ep('shadowTexture',2.2)){consecutiveSmooth++;if(consecutiveSmooth>maxSmoothRun){maxSmoothRun=consecutiveSmooth;plateauInnerOffset=offset;}}
else{if(maxSmoothRun>=ep('shadowRun',4))break;consecutiveSmooth=0;}
}
if(maxSmoothRun<ep('shadowRun',4))continue;
let bestRimR=-1,bestGrad=0;
for(let extra=1;extra<=7;extra+=.5){
const r=gR+plateauInnerOffset-extra;if(r<gR*.76)break;
const delta=(ch:number)=>sampleLabChannel(lab,w,h,center.x+ux*(r+1.5),center.y+uy*(r+1.5),ch)-sampleLabChannel(lab,w,h,center.x+ux*(r-1.5),center.y+uy*(r-1.5),ch);
const dL=delta(0),grad=Math.hypot(dL,delta(1)*1.5,delta(2)*1.5);
if(dL>8&&grad>bestGrad){bestGrad=grad;bestRimR=r;}
}
if(bestRimR>0&&bestGrad>=13)candidates.push({deg,candidateRimR:bestRimR});
}
const raw=new Map(candidates.map(c=>[c.deg,c]));
return candidates.filter(curr=>{
let count=1;
for(const dir of [-1,1]){
let prev=curr.candidateRimR;let gap=0;
for(let k=1;k<=25;k++){
const nb=raw.get((curr.deg+dir*k+360)%360);
if(!nb||Math.abs(nb.candidateRimR-prev)>2.2){if(++gap>1)break;continue;}gap=0;
count++;prev=nb.candidateRimR;
}}
return count>=14;
});
}
function applyShadowPlateauCorrection(guideRadii:Float32Array,candidates:PlateauRimCandidate[],taperDeg=10):Float32Array {
if(!candidates.length)return guideRadii;
const n=guideRadii.length,corrected=new Float32Array(guideRadii);
const activeMask=new Uint8Array(n),arcTargetR=new Float32Array(guideRadii);
for(const c of candidates){activeMask[c.deg]=1;arcTargetR[c.deg]=c.candidateRimR;}
for(let deg=0;deg<n;deg++){
if(activeMask[deg])continue;
const p1=(deg-1+n)%n,p2=(deg-2+n)%n,n1=(deg+1)%n,n2=(deg+2)%n;
const left=activeMask[p1]?p1:activeMask[p2]?p2:-1,right=activeMask[n1]?n1:activeMask[n2]?n2:-1;
if(left!==-1&&right!==-1){activeMask[deg]=1;arcTargetR[deg]=(arcTargetR[left]+arcTargetR[right])*.5;}
}
for(let deg=0;deg<n;deg++){
if(activeMask[deg]){corrected[deg]=arcTargetR[deg];continue;}
let bestWeight=0,nearestTargetR=guideRadii[deg];
for(let d=1;d<=taperDeg;d++){
for(const k of [(deg+d)%n,(deg-d+n)%n]){
if(activeMask[k]){
const weight=.5*(1+Math.cos(d/(taperDeg+1)*Math.PI));
if(weight>bestWeight){bestWeight=weight;nearestTargetR=guideRadii[deg]+arcTargetR[k]-guideRadii[k];}
}}}
if(bestWeight>0)corrected[deg]=guideRadii[deg]*(1-bestWeight)+nearestTargetR*bestWeight;
}
return corrected;
}
export function removeCoinBackground(original:RawImageBuffer,paddingPx=16,maxOutputSize=512):CoinRemovalResult {
 return cutoutFromFence(original,detectCoinFence(original),paddingPx,maxOutputSize);
}
export function cutoutFromFence(original:RawImageBuffer,fence:{originalPolygon:Point[];originalCentroid:Point},paddingPx=16,maxOutputSize=512):CoinRemovalResult {
 const {width:origW,height:origH,data:origData}=original;
 const {originalCentroid}=fence;
 const proposed=refineDualRim(original,fence.originalPolygon);
 const fullPolygon=proposed!==fence.originalPolygon&&simplePolygon(proposed)?proposed:fence.originalPolygon;
 let minX=origW,minY=origH,maxX=0,maxY=0;
 for(const pt of fullPolygon){minX=Math.min(minX,pt.x);minY=Math.min(minY,pt.y);maxX=Math.max(maxX,pt.x);maxY=Math.max(maxY,pt.y);}
 const originalBounds={left:Math.floor(minX),top:Math.floor(minY),right:Math.ceil(maxX),bottom:Math.ceil(maxY)};
 const bw=originalBounds.right-originalBounds.left,bh=originalBounds.bottom-originalBounds.top;
 const rawSquare=Math.max(bw,bh)+paddingPx*2,scale=Math.min(1,maxOutputSize/rawSquare),outSize=Math.round(rawSquare*scale);
 const offsetX=rawSquare/2-(originalBounds.left+originalBounds.right)/2,offsetY=rawSquare/2-(originalBounds.top+originalBounds.bottom)/2;
 const boundaryPolygon=fullPolygon.map(p=>({x:(p.x+offsetX)*scale,y:(p.y+offsetY)*scale}));
 // Rasterize at SOURCE resolution before sampling. The zero-filled output
 // ensures that neither exterior RGB nor exterior alpha can leak through.
 const mask=rasterizePolygon(fullPolygon,origW,origH);
 // A refinement may only remove foreground, never introduce it.
 if(fullPolygon!==fence.originalPolygon){const before=rasterizePolygon(fence.originalPolygon,origW,origH);for(let p=0;p<mask.length;p++)mask[p]&=before[p];}
 const outData=new Uint8ClampedArray(outSize*outSize*4);
 for(let y=0;y<outSize;y++){const sy=Math.round(y/scale-offsetY);if(sy<0||sy>=origH)continue;
 for(let x=0;x<outSize;x++){const sx=Math.round(x/scale-offsetX);if(sx<0||sx>=origW||!mask[sy*origW+sx])continue;
 const i=(sy*origW+sx)*4,j=(y*outSize+x)*4;outData[j]=origData[i];outData[j+1]=origData[i+1];outData[j+2]=origData[i+2];outData[j+3]=255;}}
 return {image:{width:outSize,height:outSize,data:outData},boundaryPolygon,centroid:{x:(originalCentroid.x+offsetX)*scale,y:(originalCentroid.y+offsetY)*scale},originalBounds};
}
