// Offline shared SWISH candidate adapter, deliberately not registered in production.
import {proposeAdaptiveProfile,type AppearanceRaster} from './adaptiveProfile.ts';
import {prepareHooverRaster} from '../../supabase/functions/_shared/phq_quad_2_0_2_production__src_lib_pixelhoover_studio.ts';
import {detectCoinFence,cutoutFromFence} from '../../supabase/functions/_shared/phq_evolution_2_0_2_baseline__src_lib_pixelhoover_removeCoinBackground.ts';
import {withEdgeParameters} from '../../supabase/functions/_shared/swishEdgeParameterScope.ts';
import {EDGE_PARAMETER_BASELINE,validateEdgeParameters} from '../../supabase/functions/_shared/swishEdgeParameters.ts';

export function runAdaptiveTrial(source:AppearanceRaster){
 const proposal=proposeAdaptiveProfile(source);
 if(proposal.profile==='review')return {proposal,output:null};
 if(proposal.profile==='baseline'){
  const output=prepareHooverRaster(source.data,source.width,source.height);
  if(!output.ok)throw new Error(output.reason);
  return {proposal,output};
 }
 // Profiles change detector evidence only; the existing cutout renderer receives
 // the unmodified original raster and its irregular exterior fence.
 const parameters=validateEdgeParameters({...EDGE_PARAMETER_BASELINE,...proposal.parameters});
 const output=withEdgeParameters(parameters,()=>cutoutFromFence(source,detectCoinFence(source)));
 return {proposal,output};
}
