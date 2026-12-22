import {useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,FlatList,Pressable,StyleSheet,Text,View} from 'react-native';
import {Image} from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import {useApp} from '@/hooks/useApp';
import {useAuth} from '@/template';
import type {useEdgeParameters} from '@/hooks/useEdgeParameters';
import {archiveEdgeOriginal} from '@/services/swishEdgeService';
import {previewEdgeParameters,readEdgeParameters,requestParameterAction,type ParameterPreview} from '@/services/swishEdgeParameterService';
import {Colors,Spacing,Radius,Typography} from '@/constants/theme';

type Props={p:ReturnType<typeof useEdgeParameters>;enabled:boolean};
type Review={photoId:string;phase:string;baseline?:ParameterPreview;candidate?:ParameterPreview;reason?:string;productionId?:string;productionEnabled?:boolean;decision?:'approve'|'reject';job?:any;error?:string};
const message=(e:unknown)=>e instanceof Error?e.message:'Photograph review failed';
const Btn=({label,onPress,disabled=false,primary=false}:{label:string;onPress:()=>void;disabled?:boolean;primary?:boolean})=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={[s.btn,primary?s.primary:null,disabled?s.disabled:null]} onPress={onPress}><Text style={[s.btnText,primary?s.primaryText:null]}>{label}</Text></Pressable>;

export function EdgeAutomaticReview({p,enabled}:Props){
 const app=useApp(),{user}=useAuth(),{photoId,online,snapshot}=p;
 const ownerId=user?.id??'';
 const ownPhotos=useMemo(()=>snapshot?.photos.filter(v=>v.user_id===ownerId)??[],[snapshot?.photos,ownerId]);
 const isOwnPhoto=ownPhotos.some(v=>v.id===photoId);
 useEffect(()=>{if(enabled&&online&&snapshot&&!isOwnPhoto)p.setPhotoId(ownPhotos[0]?.id??'');},[enabled,online,snapshot,ownerId,photoId,isOwnPhoto,ownPhotos,p.setPhotoId]);
 const [review,setReview]=useState<Review>({photoId:'',phase:'idle'}),[retry,setRetry]=useState(0),[capturing,setCapturing]=useState(false),[captureError,setCaptureError]=useState(''),[deciding,setDeciding]=useState(false),[jobError,setJobError]=useState(''),[tick,setTick]=useState(0);
 const decisionFlight=useRef(false),captureFlight=useRef(false),jobFlight=useRef(false),generation=useRef(0),backoffUntil=useRef(0),transientFailures=useRef(0);
 const baselineKey=JSON.stringify((snapshot?.registry??[]).map(v=>[v.key,v.baseline]));
 const baselineParams=useMemo(()=>Object.fromEntries(JSON.parse(baselineKey)) as Record<string,number>,[baselineKey]);
 useEffect(()=>{
  const g=++generation.current;setReview({photoId,phase:'idle'});setJobError('');setDeciding(false);backoffUntil.current=0;transientFailures.current=0;
  if(!enabled||!online||!photoId||!isOwnPhoto||!Object.keys(baselineParams).length)return()=>{generation.current++;};
  const alive=()=>generation.current===g;
  const update=(next:Partial<Review>)=>{if(alive())setReview(v=>({...v,...next,photoId}));};
  void(async()=>{
   try{
    update({phase:'Processing frozen baseline'});
    const baseline=await previewEdgeParameters(photoId,baselineParams);if(!alive())return;
    update({baseline,phase:'Inspecting the baseline photograph'});
    const result=await requestParameterAction({route:'photo_trial_plan',photoId,baselineRunId:baseline.run.id});if(!alive())return;
    if(!result?.plan)throw new Error('Automatic review is not deployed on the Edge service yet');
    const previous=result.previous?.action==='photo_trial_approved'?'approve':result.previous?.action==='photo_trial_rejected'?'reject':undefined;
    update({reason:result.plan.reason,productionId:result.productionId,productionEnabled:result.productionEnabled,decision:previous,job:result.job});
    if(!result.plan.parameters){update({phase:'ready'});return;}
    update({phase:'Testing the automatic adjustment'});
    const candidate=await previewEdgeParameters(photoId,result.plan.parameters,undefined,baseline.run.metrics?.processingInputHash);if(!alive())return;
    update({candidate,phase:'ready'});
   }catch(e){update({phase:'error',error:message(e)});}
  })();
  return()=>{generation.current++;};
 },[enabled,online,photoId,isOwnPhoto,baselineParams,retry]);
 const current=review.photoId===photoId?review:null,job=current?.job;
 const processing=!!current&&!['idle','ready','error'].includes(current.phase);
 // Every request processes at most one durable lease. The existing authenticated worker
 // can continue after the panel closes; this foreground path needs no manual per-face clicks.
 useEffect(()=>{
  if(!enabled||!online||current?.decision!=='approve'||!job?.id||!['queued','running'].includes(job.status)||jobError)return;
  let active=true;const g=generation.current,lease=Date.parse(job.lease_until??'');
  const delay=Math.max(7000,backoffUntil.current-Date.now(),job.status==='running'&&Number.isFinite(lease)?lease-Date.now()+500:0);
  const timer=setTimeout(()=>{if(!active||jobFlight.current){if(active)setTick(v=>v+1);return;}jobFlight.current=true;
   void(async()=>{try{
    const r=await requestParameterAction({route:'learning_step',jobId:job.id});
    const next=r.job??(await readEdgeParameters()).jobs.find((j:any)=>j.id===job.id);
    if(active&&g===generation.current&&next){transientFailures.current=0;backoffUntil.current=0;setReview(v=>({...v,job:next}));}
   }catch(e){if(active&&g===generation.current){const err=message(e);if(/429|500|502|503|504|cancelled by supervisor|timed out|network/i.test(err)&&transientFailures.current<3){transientFailures.current++;backoffUntil.current=Date.now()+65000;}else setJobError(err);}}
   finally{jobFlight.current=false;if(active&&g===generation.current)setTick(v=>v+1);}})();
  },delay);return()=>{active=false;clearTimeout(timer);};
 },[enabled,online,current?.decision,job?.id,job?.status,job?.cursor,job?.lease_until,jobError,tick]);
 // Camera/library actions create an owner-scoped archived original without changing benchmark slots.
 async function capture(camera:boolean){
  if(captureFlight.current)return;captureFlight.current=true;setCapturing(true);setCaptureError('');
  try{
   const tenant=app.tenant?.id;if(!tenant)throw new Error('Open your own SWISH business account first.');
   if(camera){const permission=await ImagePicker.requestCameraPermissionsAsync();if(!permission.granted)throw new Error('Camera permission is required. You can also choose a photograph.');}
   const options:ImagePicker.ImagePickerOptions={mediaTypes:['images'],quality:1,allowsEditing:false};
   const result=camera?await ImagePicker.launchCameraAsync(options):await ImagePicker.launchImageLibraryAsync(options);
   if(result.canceled||!result.assets[0])return;
   const originalPath=await archiveEdgeOriginal(result.assets[0].uri,tenant);
   const saved=await requestParameterAction({route:'register_photo',tenantId:tenant,originalPath});
   if(!saved?.photo?.id)throw new Error('Original registration was not confirmed');
   await p.refresh();p.setPhotoId(saved.photo.id);
  }catch(e){setCaptureError(message(e));}finally{captureFlight.current=false;setCapturing(false);}
 }
 async function decide(action:'approve'|'reject'){
  if(decisionFlight.current||!current?.baseline||!current.candidate||current.decision)return;
  decisionFlight.current=true;setDeciding(true);setJobError('');const g=generation.current;
  try{
   const r=await requestParameterAction({route:'photo_trial_decision',photoId,baselineRunId:current.baseline.run.id,candidateRunId:current.candidate.run.id,action});
   if(g===generation.current)setReview(v=>({...v,decision:r.decision,job:r.job,error:undefined}));
  }catch(e){if(g===generation.current)setReview(v=>({...v,error:message(e)}));}
  finally{decisionFlight.current=false;if(g===generation.current)setDeciding(false);}
 }
 const changed=!!current?.baseline&&!!current.candidate&&current.baseline.run.metrics?.outputHash!==current.candidate.run.metrics?.outputHash;
 const safeCandidate=current?.candidate?.run.metrics?.sourceMaskExact===true;
 const canDecide=changed&&safeCandidate&&current?.phase==='ready'&&!current.decision&&!deciding;
 const liveMatches=current?.productionId==='quad-2.0.2-production'&&current.productionEnabled===true;
 const outcomes=job?.results??[],total=(job?.manifest?.length??0)*(job?.candidates?.length??0),failed=outcomes.filter((v:any)=>v.status!=='ready').length;
 const locked=capturing||deciding||processing;
 return <View style={s.panel}>
  <Text style={s.title}>Automatic coin image review</Text>
  <Text style={s.body}>Take a photograph. NumisEdge checks the current baseline, tries a suitable rim adjustment, and shows the real comparison. You do not need to adjust any sliders.</Text>
  <View style={s.row}><Btn label="Take photograph" primary disabled={!online||locked} onPress={()=>{void capture(true);}}/><Btn label="Choose photograph" disabled={!online||locked} onPress={()=>{void capture(false);}}/><Btn label="Refresh photos" disabled={p.busy||locked} onPress={()=>{void p.refresh();}}/></View>
  {captureError?<Text accessibilityRole="alert" style={s.error}>{captureError}</Text>:null}
  {capturing?<View style={s.row}><ActivityIndicator color={Colors.primary}/><Text style={s.body}>Archiving original…</Text></View>:null}
  <FlatList horizontal data={ownPhotos} keyExtractor={v=>v.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.row} renderItem={({item})=><Pressable accessibilityRole="button" accessibilityLabel={'Review archived photograph '+item.source_sha256?.slice(0,8)} accessibilityState={{selected:photoId===item.id,disabled:locked}} disabled={locked} onPress={()=>p.setPhotoId(item.id)} style={[s.thumb,photoId===item.id?s.selected:null]}>{item.originalUrl?<Image source={{uri:item.originalUrl}} style={s.thumbImage} contentFit="contain"/>:null}<Text style={s.small}>{String(item.created_at??'').slice(0,10)}</Text></Pressable>}/>
  {!photoId?<Text style={s.body}>Take or choose a photograph to begin.</Text>:null}
  {processing?<View style={s.row}><ActivityIndicator color={Colors.primary}/><Text style={s.body}>{current?.phase}…</Text></View>:null}
  {current?.baseline?<View style={s.compare}>
   <View style={s.face}><Text style={s.heading}>{liveMatches?'Current production baseline':'Frozen Quad baseline'}</Text><Image source={{uri:current.baseline.urls.white||current.baseline.urls.transparent}} style={s.photo} contentFit="contain"/></View>
   <View style={s.face}><Text style={s.heading}>Proposed correction</Text>{current.candidate?<Image source={{uri:current.candidate.urls.white||current.candidate.urls.transparent}} style={s.photo} contentFit="contain"/>:<View style={s.photo}><Text style={s.small}>{processing?'Testing…':'No correction proposed'}</Text></View>}</View>
  </View>:null}
  {current?.baseline?.run.metrics?.inputMode==='bounded-copy'?<Text style={s.small}>High-resolution original retained; both previews use the same bounded review copy. Approval queues testing only.</Text>:null}
  {current?.reason?<Text style={s.body}>{current.reason}</Text>:null}
  {current?.candidate&&!changed?<Text style={s.body}>The trial did not change the rendered output. Keep the baseline.</Text>:null}
  {current?.candidate&&changed&&!safeCandidate?<Text style={s.error}>The trial did not pass source-mask verification. It cannot be approved.</Text>:null}
  {canDecide?<><Text style={s.heading}>Does the proposed image improve the rim without losing any coin detail?</Text><View style={s.row}><Btn label="Yes — approve improvement" primary disabled={current.productionId!=='quad-2.0.2-production'} onPress={()=>{void decide('approve');}}/><Btn label="No — keep baseline" onPress={()=>{void decide('reject');}}/></View><Text style={s.small}>Approval automatically queues a baseline-versus-candidate benchmark. The live engine stays unchanged until a production-ready promotion is verified.</Text></>:null}
  {deciding?<Text style={s.body}>Recording your decision…</Text>:null}
  {current?.decision==='reject'?<Text style={s.heading}>Baseline retained. No production setting changed.</Text>:null}
  {current?.decision==='approve'?<><Text style={s.heading}>Improvement approved for benchmark</Text>{job?<Text style={s.body}>{job.cursor??0} / {total} image results · {job.status}{failed?' · '+failed+' failed':''}</Text>:null}{job?.status==='complete'?<Text style={s.body}>{failed?'Benchmark contains failed outcomes. Production remains unchanged.':'Comparison benchmark finished. Production remains unchanged; arbitrary parameter profiles are not yet supported by the frozen-version promotion gate.'}</Text>:null}</>:null}
  {jobError?<><Text accessibilityRole="alert" style={s.error}>{jobError}</Text><Btn label="Resume automatic benchmark" onPress={()=>{setJobError('');transientFailures.current=0;backoffUntil.current=0;setTick(v=>v+1);}}/></>:null}
  {current?.error?<><Text accessibilityRole="alert" style={s.error}>{current.error}</Text>{current.phase==='error'?<Btn label="Retry review" onPress={()=>setRetry(v=>v+1)}/>:null}</>:null}
 </View>;
}
const s=StyleSheet.create({panel:{gap:Spacing.md,padding:Spacing.base,backgroundColor:Colors.surface,borderColor:Colors.surfaceBorder,borderWidth:1,borderRadius:Radius.lg},title:{fontSize:Typography.size.lg,fontWeight:Typography.weight.bold,color:Colors.textPrimary},heading:{fontSize:Typography.size.base,fontWeight:Typography.weight.semibold,color:Colors.textPrimary},body:{fontSize:Typography.size.base,lineHeight:24,color:Colors.textSecondary},small:{fontSize:Typography.size.sm,lineHeight:20,color:Colors.textSecondary},error:{fontSize:Typography.size.base,color:Colors.warning},row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:Spacing.sm},compare:{flexDirection:'row',gap:Spacing.sm},face:{flex:1,minWidth:0,gap:Spacing.sm},photo:{width:'100%',aspectRatio:1,backgroundColor:Colors.listingPaper,borderRadius:Radius.sm,justifyContent:'center',alignItems:'center'},thumb:{width:86,padding:4,gap:4,borderWidth:1,borderColor:Colors.surfaceBorder,borderRadius:Radius.sm},thumbImage:{width:'100%',aspectRatio:1,backgroundColor:Colors.listingPaper},selected:{borderColor:Colors.primary},btn:{minHeight:48,justifyContent:'center',padding:Spacing.md,borderRadius:Radius.md,backgroundColor:Colors.primaryDim,borderColor:Colors.surfaceBorder,borderWidth:1},btnText:{color:Colors.primary,fontSize:Typography.size.base,fontWeight:Typography.weight.semibold},primary:{backgroundColor:Colors.primary},primaryText:{color:Colors.background},disabled:{opacity:.45}});
