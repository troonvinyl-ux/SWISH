// Reproducible instrumentation of the experimental baseline; production remains checksum-pinned.
export const parameterPatches=[
 ['const maxDim=380',"const maxDim=ep('analysisSize',380)"],
 ['(l-bgLab[0])*.9,(a-bgLab[1])*1.65,(b-bgLab[2])*1.65',"(l-bgLab[0])*ep('luminanceWeight',.9),(a-bgLab[1])*ep('chromaWeight',1.65),(b-bgLab[2])*ep('chromaWeight',1.65)"],
 ['maxRoiR=estRadius*1.32',"maxRoiR=estRadius*ep('roiRadius',1.32)"],['sobel=Math.hypot(gx,gy)*.28',"sobel=Math.hypot(gx,gy)*ep('gradientWeight',.28)"],['filter(v=>v>0))),rawMask',"filter(v=>v>0)))*ep('thresholdScale',1),rawMask"],
 ['morphOpen(rawMask,w,h,3)',"morphOpen(rawMask,w,h,ep('openRadius',3))"],['w,h),w,h,2)',"w,h),w,h,ep('closeRadius',2))"],
 ['applyShadowPlateauCorrection(bridgedRadii,plateauCandidates,10)',"ep('shadowEnabled',1)?applyShadowPlateauCorrection(bridgedRadii,plateauCandidates,ep('shadowTaper',10)):bridgedRadii"],
 ['for(let k=-3;k<=3;k++){const idx=(i+k+360)%360,weight=Math.exp(-(k*k)/5)',"for(let k=-ep('smoothWindow',3);k<=ep('smoothWindow',3);k++){const idx=(i+k+360)%360,weight=Math.exp(-(k*k)/ep('smoothVariance',5))"],
 ['closePolarRadii(radii,11), wideClosed=closePolarRadii(radii,45)',"closePolarRadii(radii,ep('tightArc',11)), wideClosed=closePolarRadii(radii,ep('wideArc',45))"],['tex>=2.6||lDiff>=7||rimEdgeScore>=8',"tex>=ep('textureThreshold',2.6)||lDiff>=7||rimEdgeScore>=ep('rimEdgeThreshold',8)"],
 ['for(let dy=-1;dy<=1;dy++){const ny=y+dy;if(ny<0||ny>=h)continue;for(let dx=-1;dx<=1;dx++)',"for(let dy=-ep('blurRadius',1);dy<=ep('blurRadius',1);dy++){const ny=y+dy;if(ny<0||ny>=h)continue;for(let dx=-ep('blurRadius',1);dx<=ep('blurRadius',1);dx++)"],
 ['out[o]=sL/count;out[o+1]=sA/count;out[o+2]=sB/count;',"const strength=ep('blurStrength',1);out[o]=strength===1?sL/count:lab[o]*(1-strength)+sL/count*strength;out[o+1]=strength===1?sA/count:lab[o+1]*(1-strength)+sA/count*strength;out[o+2]=strength===1?sB/count:lab[o+2]*(1-strength)+sB/count*strength;"],
 ['const N=360,searchIn=11,searchOut=5',"const N=360,searchIn=ep('searchIn',11),searchOut=ep('searchOut',5)"],['smoothnessPenalty=2.8,maxJump=4',"smoothnessPenalty=ep('smoothnessPenalty',2.8),maxJump=ep('maxJump',4)"],['tex<2.2',"tex<ep('shadowTexture',2.2)"],['if(maxSmoothRun>=4)',"if(maxSmoothRun>=ep('shadowRun',4))"],['if(maxSmoothRun<4)',"if(maxSmoothRun<ep('shadowRun',4))"],
 ['originalCentroid:Point;candidateCount:number}', 'originalCentroid:Point;candidateCount:number;analysis:{width:number;height:number;lab:Float32Array}}'],
 ['originalCentroid:{x:centroid.x*scaleX,y:centroid.y*scaleY}};', 'originalCentroid:{x:centroid.x*scaleX,y:centroid.y*scaleY},analysis:{width:w,height:h,lab}};']
];
export function instrumentExperimental(source){for(const [before,after] of parameterPatches){if(source.split(before).length!==2)throw new Error('Experimental parameter anchor differs: '+before);source=source.replace(before,after);}return "import {edgeParameter as ep} from '../../../../../swishEdgeParameterScope.ts';\n"+source;}
