// Validated controls for analysis and alpha only. Frozen production never reads this registry.
export interface EdgeParameter {key:string;label:string;group:string;baseline:number;min:number;max:number;step:number;unit:string;toggle?:boolean}
const spec=(key:string,label:string,group:string,baseline:number,min:number,max:number,step:number,unit:string,toggle=false):EdgeParameter=>({key,label,group,baseline,min,max,step,unit,toggle});
export const EDGE_PARAMETER_REGISTRY:EdgeParameter[]=[
 spec('analysisSize','Analysis resolution','Analysis',380,128,768,1,'px'),
 spec('blurRadius','Lab blur radius','Analysis',1,0,4,1,'px'),spec('blurStrength','Lab blur blend','Analysis',1,0,1,.05,'ratio'),
 spec('redWeight','Red analysis channel','Analysis',1,0,2,.05,'gain'),spec('greenWeight','Green analysis channel','Analysis',1,0,2,.05,'gain'),spec('blueWeight','Blue analysis channel','Analysis',1,0,2,.05,'gain'),spec('greyscale','Greyscale analysis','Analysis',0,0,1,1,'boolean',true),spec('contrast','Analysis contrast','Analysis',1,.25,2,.05,'gain'),spec('invert','Invert analysis','Analysis',0,0,1,1,'boolean',true),
 spec('luminanceWeight','Background luminance weight','Detection',.9,.1,2,.05,'gain'),spec('chromaWeight','Background chroma weight','Detection',1.65,.1,3,.05,'gain'),spec('gradientWeight','Sobel gradient weight','Detection',.28,0,1,.02,'gain'),spec('thresholdScale','Otsu pixel threshold','Detection',1,.5,1.5,.05,'ratio'),spec('roiRadius','Radial ROI extent','Detection',1.32,1.1,1.8,.02,'radius ratio'),
 spec('openRadius','Opening radius','Morphology',3,0,5,1,'analysis px'),spec('closeRadius','Closing radius','Morphology',2,0,5,1,'analysis px'),
 spec('tightArc','Tight arc bridge','Boundary',11,0,30,1,'degrees'),spec('wideArc','Wide arc bridge','Boundary',45,11,60,1,'degrees'),spec('textureThreshold','Patina texture protection','Boundary',2.6,1,5,.1,'Lab SD'),spec('rimEdgeThreshold','Bridge edge sensitivity','Boundary',8,2,20,.5,'Lab gradient'),
 spec('searchIn','Inward rim search','Boundary',11,1,20,.5,'analysis px'),spec('searchOut','Outward rim search','Boundary',5,1,12,.5,'analysis px'),spec('smoothnessPenalty','Rim continuity penalty','Boundary',2.8,0,6,.1,'weight'),spec('maxJump','Adjacent radial jump','Boundary',4,1,8,1,'steps'),spec('smoothWindow','Contour smoothing radius','Boundary',3,0,6,1,'degrees'),spec('smoothVariance','Contour Gaussian variance','Boundary',5,1,12,.5,'degrees squared'),
 spec('shadowEnabled','Shadow plateau removal','Shadow',1,0,1,1,'boolean',true),spec('shadowTaper','Shadow arc taper','Shadow',10,0,25,1,'degrees'),spec('shadowTexture','Shadow texture ceiling','Shadow',2.2,.5,4,.1,'Lab SD'),spec('shadowRun','Required shadow run','Shadow',4,2,8,1,'analysis px'),
 spec('rimShift','Mask inward / outward offset','Mask',0,-6,6,.5,'source px'),spec('maskOpen','Mask opening','Mask',0,0,3,1,'source px'),spec('maskClose','Mask closing','Mask',0,0,3,1,'source px'),spec('feather','Alpha edge feather','Mask',0,0,3,1,'source px'),spec('padding','Crop padding','Output',16,4,40,1,'source px')
];
export const EDGE_PARAMETER_BASELINE=Object.freeze(Object.fromEntries(EDGE_PARAMETER_REGISTRY.map(p=>[p.key,p.baseline])) as Record<string,number>);
export function validateEdgeParameters(input:unknown):Record<string,number>{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Parameter object required');
 const values={...EDGE_PARAMETER_BASELINE};for(const [key,v] of Object.entries(input)){const p=EDGE_PARAMETER_REGISTRY.find(r=>r.key===key);if(!p||typeof v!=='number'||!Number.isFinite(v)||v<p.min||v>p.max||Math.abs((v-p.min)/p.step-Math.round((v-p.min)/p.step))>1e-6)throw new Error('Invalid parameter: '+key);values[key]=v;}
 if(values.tightArc>values.wideArc)throw new Error('Tight arc cannot exceed wide arc');return values;
}
export const isBaselineParameters=(values:Record<string,number>)=>EDGE_PARAMETER_REGISTRY.every(p=>values[p.key]===p.baseline);
