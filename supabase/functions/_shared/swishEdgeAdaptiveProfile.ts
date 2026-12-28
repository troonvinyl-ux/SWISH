// Candidate-only, deterministic per-photo evidence. Not a production registry entry.
// Colour describes appearance under the current light; it cannot establish alloy or denomination.
export type AdaptiveProfile='baseline'|'warm-metal-shadow'|'chromatic-separation'|'review';
export interface AppearanceRaster {width:number;height:number;data:Uint8ClampedArray}
type RGB=[number,number,number];
const median=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]??0;};
const luminance=([r,g,b]:RGB)=>.2126*r+.7152*g+.0722*b;
const chroma=([r,g,b]:RGB):[number,number]=>[r-g,g-b];
const colourDistance=(a:RGB,b:RGB)=>Math.hypot(...chroma(a).map((v,i)=>v-chroma(b)[i]));
const central=(samples:RGB[]):RGB=>[0,1,2].map(c=>median(samples.map(v=>v[c]))) as RGB;
const spread=(samples:RGB[],mid:RGB)=>median(samples.map(p=>Math.hypot(luminance(p)-luminance(mid),colourDistance(p,mid))));
export function proposeAdaptiveProfile(input:AppearanceRaster){
 const {width:w,height:h,data}=input;
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<64||h<64||w*h>3_000_000||data.length!==4*w*h)throw new Error('Invalid photograph raster');
 // Sample fixed bounded zones, not a fitted circle or a mask. Keep the detector's irregular contour.
 const inner:RGB[]=[],border:RGB[]=[],ring:RGB[]=[],sectors:RGB[][]=Array.from({length:12},()=>[]);
 const size=Math.min(w,h),stride=Math.max(1,Math.floor(size/96));
 for(let y=0;y<h;y+=stride)for(let x=0;x<w;x+=stride){
  const i=(y*w+x)*4;if(data[i+3]<250)continue;
  const p:RGB=[data[i],data[i+1],data[i+2]],dx=(x-(w-1)/2)/size,dy=(y-(h-1)/2)/size,r=Math.hypot(dx,dy);
  if(r<.14)inner.push(p);
  if(Math.min(x,y,w-1-x,h-1-y)<size*.09)border.push(p);
  if(r>.32&&r<.39)ring.push(p);
  if(r>.275&&r<.335){const a=Math.atan2(dy,dx);sectors[Math.min(11,Math.floor((a+Math.PI)/(2*Math.PI)*12))].push(p);}
 }
 const centre=central(inner),background=central(border),outer=central(ring);
 const centreL=luminance(centre),backgroundL=luminance(background),ringL=luminance(outer);
 const chromaSeparation=colourDistance(centre,background),lumaSeparation=Math.abs(centreL-backgroundL);
 const backgroundSpread=spread(border,background);
 const sectorL=sectors.filter(s=>s.length>=3).map(s=>luminance(central(s)));
 const darker=sectorL.filter(l=>backgroundL-l>20).length;
 const shadowContrast=sectorL.length?Math.max(...sectorL)-Math.min(...sectorL):0;
 const [rg,gb]=chroma(centre);
 const appearance=rg>18&&gb>7?'warm copper/bronze-like':rg< -9&&gb>8?'green patina-like':Math.abs(rg)<12&&Math.abs(gb)<12?'neutral silver/grey-like':'mixed/uncertain';
 const diagnostics={appearance,centreL,backgroundL,ringL,chromaSeparation,lumaSeparation,backgroundSpread,shadowContrast,darkerSectors:darker};
 // Review is a confidence/approval state, not a detector selection. Only
 // missing sampling evidence intentionally blocks a run. A suspected support
 // is not confirmed geometry; allow an unapproved, uncropped radial preview.
 const answer=(profile:AdaptiveProfile,reason:string,blockReason?:string)=>({profile,reason,diagnostics,
  parameters:profile==='baseline'||profile==='review'?{}:{blurRadius:0},
  forceRadial:profile!=='baseline'&&!blockReason,blockReason});
 if(inner.length<25||border.length<25||sectorL.length<10)return answer('review','Insufficient original-image evidence','Insufficient original-image evidence');
 // An all-around dark ring within a bright frame can be a precision label or support.
 // No unverified crop or circle; use a separately validated four-corner measurement route.
 if(backgroundL-ringL>52&&darker>=10&&backgroundSpread<20)return answer('review','Possible label/support or oversized object; uncropped preview only, confirm geometry before accepting a mask');
 if(backgroundSpread>18)return answer('review','Textured or multicoloured background; generate a conservative radial preview for manual review');
 if(chromaSeparation<15&&lumaSeparation<20)return answer('review','Weak separation; attempt conservative radial preview, retake on contrasting background if unreliable');
 if(appearance==='warm copper/bronze-like'&&darker>0&&darker<10&&shadowContrast>24&&chromaSeparation>=20)return answer('warm-metal-shadow','Local shadow plus warm-metal colour separation; trial sharper radial edge');
 if(appearance==='warm copper/bronze-like'&&chromaSeparation>=30&&lumaSeparation<=36)return answer('chromatic-separation','Strong colour separation with similar brightness; trial unblurred Lab edge');
 return answer('baseline','Neutral, ambiguous or high-contrast subject; retain reviewed conditional detector');
}

