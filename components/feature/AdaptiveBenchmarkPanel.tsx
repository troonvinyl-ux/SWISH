import PrecisionContributionPanel from './PrecisionContributionPanel';
import AdaptiveTraceEditor from './AdaptiveTraceEditor';
import {useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import {Image} from 'expo-image';
import {useAuth,useAlert} from '@/template';
import {invokeEvolution} from '@/services/swishEdgeService';
import {Colors,Spacing,Radius,Typography} from '@/constants/theme';

type Slot={fixtureId:string;required:boolean;attachmentId:string|null;sourceHash:string|null;run:{id:string;status:string;profile:string|null;appearance:string|null;reason:string|null;baselineStatus:string|null}|null;review:'approve'|'reject'|null};
type Overview={revision:string;buildHash:string;slots:Slot[];productionId:string;productionEnabled:boolean};
type FaceScore={status:'scored'|'unavailable';reason?:string;referencePixels?:number;coinPixelsLost?:number;backgroundPixelsRetained?:number;coinLossRate?:number;backgroundRetentionRate?:number;maskOverlap?:number;estimated?:boolean};
type Comparison={referenceMode:string;baseline:FaceScore;adaptive:FaceScore};
type Detail=Slot&{originalUrl:string|null;result:null|{proposal?:{profile:string;reason:string;diagnostics:{appearance:string;backgroundSpread:number;chromaSeparation:number;lumaSeparation:number}};baselineUrl:string|null;adaptiveUrl:string|null;correctedUrl?:string|null;traceId?:string|null;score?:Comparison|null;sourceWidth?:number;sourceHeight?:number;baseline?:{status:string;ms:number;reason?:string};adaptive?:{status:string;ms:number;reason?:string;rgbVerified?:boolean;method?:'frozen-reference'|'radial'|'blocked';reusedBaseline?:boolean};reason?:string;durationMs:number;reviewNotes?:string}};
function Button({label,action,disabled=false}:{label:string;action:()=>void;disabled?:boolean}){return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={action} style={({pressed})=>[s.button,(pressed||disabled)&&s.dim]}><Text style={s.link}>{label}</Text></Pressable>;}
function Photo({label,uri}:{label:string;uri?:string|null}){return <View style={s.cell}><Text style={s.label}>{label}</Text>{uri?<Image source={{uri}} contentFit="contain" style={s.image}/>:<View style={s.empty}><Text style={s.body}>No output</Text></View>}</View>;}
const pct=(value:number|undefined)=>typeof value==='number'?(100*value).toFixed(2)+'%':'—';
function ScoreCard({label,score}:{label:string;score:FaceScore}){
 return <View style={s.cell}><Text style={s.label}>{label}</Text>{score.status==='scored'?<>
  <Text style={s.body}>Outline agreement: {pct(score.maskOverlap)}{score.estimated?' (est.)':''}</Text>
  <Text style={s.body}>Coin lost: {score.coinPixelsLost?.toLocaleString()} px ({pct(score.coinLossRate)} of traced coin)</Text>
  <Text style={s.body}>Background retained: {score.backgroundPixelsRetained?.toLocaleString()} px ({pct(score.backgroundRetentionRate)} of background)</Text>
 </>:<Text style={s.warning}>Not measured: {score.reason??'No verified output'}</Text>}</View>;
}
export function AdaptiveBenchmarkPanel({enabled}:{enabled:boolean}){
 const {user}=useAuth(),{showAlert}=useAlert(),uid=user?.id??'';
 const [opened,setOpened]=useState(false),[overview,setOverview]=useState<Overview|null>(null),[selected,setSelected]=useState(''),[detail,setDetail]=useState<Detail|null>(null),[busy,setBusy]=useState(false),[running,setRunning]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[notes,setNotes]=useState('');
 const generation=useRef(0),identity=useRef(uid),enabledRef=useRef(enabled),flight=useRef(false),stop=useRef(false);identity.current=uid;enabledRef.current=enabled;
 useEffect(()=>{generation.current++;stop.current=true;setOpened(false);setOverview(null);setSelected('');setDetail(null);setBusy(false);setRunning(false);setProgress('');setError('');setNotes('');return()=>{generation.current++;stop.current=true;};},[uid,enabled]);
 async function execute(work:(current:()=>boolean)=>Promise<void>){
  if(!uid||!enabled||flight.current)return;
  flight.current=true;const g=generation.current,owner=uid,current=()=>generation.current===g&&identity.current===owner&&enabledRef.current;
  setBusy(true);setError('');
  try{await work(current);}catch(e){if(current())setError(e instanceof Error?e.message:'Adaptive laboratory unavailable');}
  finally{flight.current=false;if(current()){setBusy(false);setRunning(false);setProgress('');}}
 }
 async function loadFace(id:string,current:()=>boolean){
  if(!current())return;setSelected(id);setDetail(null);setNotes('');
  const result:Detail=await invokeEvolution({route:'adaptive_detail',fixtureId:id});
  if(current()){setDetail(result);setNotes(result.result?.reviewNotes??'');}
 }
 async function refresh(current:()=>boolean,preferred?:string){
  const data:Overview=await invokeEvolution({route:'adaptive_overview'});
  if(!current())return null;setOverview(data);
  const first=data.slots.find(x=>x.fixtureId===preferred)??data.slots.find(x=>x.attachmentId&&!x.run)??data.slots[0];
  if(first)await loadFace(first.fixtureId,current);return data;
 }
 const launch=()=>{setOpened(true);void execute(current=>refresh(current).then(()=>{}));};
 const runBenchmark=()=>void execute(async current=>{
  stop.current=false;setRunning(true);
  const fresh:Overview=await invokeEvolution({route:'adaptive_overview'});if(!current())return;setOverview(fresh);
  const pending=fresh.slots.filter(x=>x.attachmentId&&!x.run);
  let last=selected;
  for(const [index,item] of pending.entries()){
   if(!current()||stop.current)break;
   setProgress(`${index+1} of ${pending.length} · ${item.fixtureId}`);
   const response:{slot:Slot}=await invokeEvolution({route:'adaptive_run',fixtureId:item.fixtureId,attachmentId:item.attachmentId});
   if(!current())return;last=item.fixtureId;setOverview(prev=>prev?{...prev,slots:prev.slots.map(x=>x.fixtureId===item.fixtureId?response.slot:x)}:prev);
  }
  if(current())await refresh(current,last);
 });
 const retry=()=>void execute(async current=>{if(!detail?.attachmentId)return;await invokeEvolution({route:'adaptive_run',fixtureId:detail.fixtureId,attachmentId:detail.attachmentId,retry:true});if(current())await refresh(current,detail.fixtureId);});
 const compareSaved=()=>void execute(async current=>{
  if(!detail?.run||!detail.attachmentId||!detail.result?.traceId)return;
  await invokeEvolution({route:'adaptive_score',fixtureId:detail.fixtureId,attachmentId:detail.attachmentId,runId:detail.run.id,traceId:detail.result.traceId,retry:Boolean(detail.result.score)});
  if(current())await loadFace(detail.fixtureId,current);
 });
 const addReference=()=>{
  const target=detail;if(!target?.run||!target.attachmentId||!target.result?.traceId)return;
  const submit=(silhouette:string)=>void execute(async current=>{
   await invokeEvolution({route:'adaptive_validation_reference',fixtureId:target.fixtureId,attachmentId:target.attachmentId,runId:target.run!.id,traceId:target.result!.traceId,silhouette,confirmLearning:true});
   if(current())showAlert('Validation reference saved','Your confirmed mask can now evaluate future experimental parameter settings. It remains held out from training. Production is unchanged.',[{text:'OK'}]);
  });
  showAlert('Contribute your confirmed rim','Use your own archived coin photograph and confirmed mask as a held-out validation example. Select its real silhouette, not a forced oval. This does not train or promote a detector.',[
   {text:'Cancel',style:'cancel'},
   {text:'Regular',onPress:()=>submit('regular')},
   {text:'Irregular / other',onPress:()=>showAlert('Silhouette','Choose the actual shape.',[{text:'Irregular',onPress:()=>submit('irregular')},{text:'Hammered',onPress:()=>submit('hammered')},{text:'Clipped / polygonal',onPress:()=>showAlert('Silhouette','Choose the actual shape.',[{text:'Cancel',style:'cancel'},{text:'Clipped',onPress:()=>submit('clipped')},{text:'Polygonal',onPress:()=>submit('polygonal')}])}])}
  ]);
 };
 const review=(verdict:'approve'|'reject')=>{
  const target=detail;if(!target?.run||!target.attachmentId)return;
  const submit=()=>void execute(async current=>{await invokeEvolution({route:'adaptive_review',fixtureId:target.fixtureId,attachmentId:target.attachmentId,runId:target.run!.id,verdict,confirmRim:verdict==='approve',notes});if(current())await refresh(current,target.fixtureId);});
  showAlert(verdict==='approve'?'Approve this face visually?':'Reject this face?',verdict==='approve'?'Confirm the adaptive cutout preserves the actual irregular rim and every genuine interior feature, and removes only background. This is a visual review, not ground-truth accuracy or permission to promote.':'Record this face as unsuitable. The original and evidence will be retained.',[{text:'Cancel',style:'cancel'},{text:verdict==='approve'?'Confirm visual approval':'Reject',onPress:submit}]);
 };
 if(!enabled)return null;
 const required=overview?.slots.filter(x=>x.required)??[],attached=required.filter(x=>x.attachmentId),unique=new Set(attached.map(x=>x.sourceHash)).size,ready=required.filter(x=>x.run?.status==='ready').length,approved=required.filter(x=>x.run?.status==='ready'&&x.review==='approve').length,reviewCount=required.filter(x=>x.run?.status==='review').length,failed=required.filter(x=>x.run?.status==='failed').length;
 return <View style={s.panel}>
  <Text style={s.title}>Adaptive NumisEdge benchmark</Text>
  <Text style={s.body}>Compare the frozen detector with automatic per-photo profiles on archived originals. These trials cannot change production.</Text>
  {!opened?<Button label="Open adaptive benchmark" action={launch} disabled={busy}/>:<>
   <PrecisionContributionPanel/>
   <Button label="Refresh saved results" action={()=>void execute(current=>refresh(current,selected).then(()=>{}))} disabled={busy}/>
   {overview?<>{!overview.productionEnabled||overview.productionId!=='quad-2.0.2-production'?<Text style={s.warning}>Frozen Quad 2.0.2 is the comparison reference; the current live route differs or is disabled.</Text>:null}<Text style={s.body}>{attached.length}/16 originals attached · {ready}/16 comparable · {approved}/16 visually approved · {reviewCount} need review · {failed} failed</Text>
    {unique<attached.length?<Text style={s.warning}>Duplicate original hashes across required slots. A valid benchmark needs sixteen distinct photographs.</Text>:null}
    {attached.length<16?<Text style={s.warning}>Attach missing originals using Engine activation &amp; history below. Supplemental photographs are also included if attached.</Text>:null}
    <Button label="Run adaptive benchmark / resume" action={runBenchmark} disabled={busy||!overview.slots.some(x=>x.attachmentId&&!x.run)}/>
    {running?<Button label="Pause after current photograph" action={()=>{stop.current=true;setProgress('Pausing after current photograph…');}}/>:null}
    {progress?<Text accessibilityLiveRegion="polite" style={s.body}>{progress}</Text>:null}
    <View style={s.row}>{overview.slots.map(x=><Button key={x.fixtureId} label={`${x.fixtureId} · ${x.review==='approve'?'Approved':x.review==='reject'?'Rejected':x.run?.status??(x.attachmentId?'Pending':'Missing')}`} action={()=>void execute(current=>loadFace(x.fixtureId,current))} disabled={busy}/>)}</View>
    {detail?<View style={s.section}><Text style={s.title}>{detail.fixtureId}</Text><View style={s.row}><Photo label="Original" uri={detail.originalUrl}/><Photo label="Frozen production" uri={detail.result?.baselineUrl}/><Photo label={detail.result?.adaptive?.status==='review'?'Adaptive · review only':'Adaptive'} uri={detail.result?.adaptiveUrl}/></View>
     {detail.result?<><Text style={s.label}>{detail.result.proposal?.diagnostics.appearance??'No appearance result'} · {detail.result.proposal?.profile??detail.run?.status}</Text><Text style={s.body}>{detail.result.proposal?.reason??detail.result.reason}{detail.result.adaptive?.reason?'\n'+detail.result.adaptive.reason:''}{detail.result.baseline?.reason?'\nFrozen detector: '+detail.result.baseline.reason:''}</Text><Text style={s.body}>Frozen: {detail.result.baseline?.ms??'—'} ms · Adaptive: {detail.result.adaptive?.ms??'—'} ms · {detail.result.adaptive?.rgbVerified?'Retained radial RGB verified':detail.result.adaptive?.reusedBaseline?'Frozen reference reused (classification time only)':detail.result.adaptive?.method==='blocked'?'Detector not run: insufficient source evidence':detail.result.adaptive?.method==='radial'?'Radial attempt failed: see reason above':detail.result.adaptive?.method==='frozen-reference'?'Frozen reference failed: see reason above':'No verified radial output'}</Text><Text style={s.body}>Review: {detail.review??'Pending'} · Independent ground-truth accuracy not measured.</Text>
      {detail.originalUrl&&detail.run&&detail.result.sourceWidth&&detail.result.sourceHeight?<AdaptiveTraceEditor key={detail.run.id} uri={detail.originalUrl} width={detail.result.sourceWidth} height={detail.result.sourceHeight} disabled={busy} onSave={async (points,evidence)=>{await invokeEvolution({route:'adaptive_trace',fixtureId:detail.fixtureId,attachmentId:detail.attachmentId,runId:detail.run!.id,points,...evidence,confirm:true});await execute(current=>loadFace(detail.fixtureId,current));}}/>:null}
      {detail.result.correctedUrl?<><Photo label="Human-corrected rim (reference)" uri={detail.result.correctedUrl}/>
       {detail.result.score?<><Text style={s.label}>Comparison against your confirmed rim {detail.result.score.referenceMode==='ellipse'?'(ellipse fit)':''}</Text><View style={s.row}><ScoreCard label="Frozen production" score={detail.result.score.baseline}/><ScoreCard label="Adaptive" score={detail.result.score.adaptive}/></View><Text style={s.body}>Outline agreement is intersection over union with your traced mask, not independent accuracy. Counts use original coordinates; downsampled PNGs give estimated counts. Neither score changes production or trains the engine.</Text></>:null}
       {detail.result.traceId?<Text style={s.body}>To use this cutout on inventory, open Redraw outline for the identical saved original and choose Use corrected image. The existing correction is retrieved rather than traced again.</Text>:null}{detail.result.traceId?<Button label="Use correction for learning validation" action={addReference} disabled={busy}/>:null}
       {detail.result.traceId&&(!detail.result.score||detail.result.score.baseline.status==='unavailable'||detail.result.score.adaptive.status==='unavailable')?<Button label={detail.result.score?'Recheck comparison':'Compare saved correction'} action={compareSaved} disabled={busy}/>:null}
      </>:null}
      <TextInput style={s.input} multiline editable={!busy} accessibilityLabel="Adaptive review notes" placeholder="Rim, shadow or interior observations" placeholderTextColor={Colors.textSecondary} value={notes} onChangeText={setNotes}/>
      <View style={s.row}><Button label="Approve face visually" disabled={busy||detail.run?.status!=='ready'} action={()=>review('approve')}/><Button label="Reject face" disabled={busy||!detail.run} action={()=>review('reject')}/><Button label="Rerun face" disabled={busy||!detail.attachmentId} action={retry}/></View>
     </>:<Button label="Run this face" disabled={busy||!detail.attachmentId} action={retry}/>}
    </View>:null}
    <Text style={s.body}>A review/failed result never counts as approved. Even all sixteen visual approvals cannot promote this candidate. Independent original-coordinate masks and explicit release approval are separate gates.</Text>
   </>:null}
   {busy?<ActivityIndicator color={Colors.primary}/>:null}{error?<Text accessibilityRole="alert" style={s.warning}>{error} — saved results remain available; refresh or resume.</Text>:null}
  </>}
 </View>;
}
const s=StyleSheet.create({panel:{backgroundColor:Colors.surfaceElevated,borderColor:Colors.gold,borderWidth:1,borderRadius:Radius.lg,padding:Spacing.base,gap:Spacing.md},section:{gap:Spacing.md,borderTopWidth:1,borderColor:Colors.surfaceBorder,paddingTop:Spacing.base},title:{color:Colors.textPrimary,fontSize:Typography.size.lg,fontWeight:Typography.weight.bold},label:{color:Colors.textPrimary,fontSize:Typography.size.sm,fontWeight:Typography.weight.semibold},body:{color:Colors.textSecondary,fontSize:Typography.size.base,lineHeight:24},warning:{color:Colors.warning,fontSize:Typography.size.base,lineHeight:24},row:{flexDirection:'row',flexWrap:'wrap',gap:Spacing.sm},cell:{flex:1,minWidth:85,gap:Spacing.sm},image:{width:'100%',aspectRatio:1,backgroundColor:Colors.listingPaper,borderRadius:Radius.sm},empty:{width:'100%',aspectRatio:1,backgroundColor:Colors.surface,justifyContent:'center',alignItems:'center',borderRadius:Radius.sm},button:{minHeight:48,padding:Spacing.sm,borderColor:Colors.surfaceBorder,borderWidth:1,borderRadius:Radius.md,backgroundColor:Colors.primaryDim,justifyContent:'center'},link:{color:Colors.primary,fontSize:Typography.size.base,fontWeight:Typography.weight.semibold},dim:{opacity:.5},input:{minHeight:48,padding:Spacing.md,backgroundColor:Colors.background,color:Colors.textPrimary,borderRadius:Radius.sm,borderWidth:1,borderColor:Colors.surfaceBorder}});
