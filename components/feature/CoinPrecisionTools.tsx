import {useRef,useState} from 'react';
import {Modal,View,Text,Pressable,StyleSheet,ActivityIndicator,Linking} from 'react-native';
import {Image} from 'expo-image';
import Slider from '@react-native-community/slider';
import PrecisionTraceSurface,{type TraceSurfaceResult} from './PrecisionTraceSurface';
import * as ImageManipulator from 'expo-image-manipulator';
import {getSupabaseClient} from '@/template';
import {archiveEdgeOriginal,edgeFailure} from '@/services/swishEdgeService';
import {Colors} from '@/constants/theme';
type Point={x:number;y:number};
export type PrecisionCorrection={correctionId:string;transparentUrl:string;sourceHash:string;inputMode:string;learningConsented?:boolean;contributionEligible?:boolean};
type Preview={previewId:string;sourceUrl:string;width:number;height:number;guide:Point[];profile:string;reason:string;inputMode:string;priorCorrection?:PrecisionCorrection|null};
const blank:TraceSurfaceResult={points:[],closed:false,valid:false};
function Button({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button,disabled&&{opacity:.4}]}><Text style={styles.text}>{label}</Text></Pressable>;}
export default function CoinPrecisionTools({tenantId,faces,onMeasure,onUse}:{tenantId:string;faces:{label:string;uri:string}[];onMeasure?:(mm:string)=>void;onUse?:(uri:string,correction:PrecisionCorrection)=>void|Promise<void>}){
 const [mode,setMode]=useState<'measure'|'trace'|null>(null),[width,setWidth]=useState(0),[span,setSpan]=useState(80),[reference,setReference]=useState(0),[preview,setPreview]=useState<Preview>(),[trace,setTrace]=useState<TraceSurfaceResult>(blank),[reset,setReset]=useState(0),[undo,setUndo]=useState(0),[result,setResult]=useState<PrecisionCorrection>(),[faceUri,setFaceUri]=useState(''),[consented,setConsented]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 const measure=reference?Math.round(span/reference*200)/10:0;
 const call=async(body:Record<string,unknown>)=>{const client=getSupabaseClient(),r=await client.functions.invoke('swish-edge-remove-background',{body:{tenantId,nicheId:'coins',...body}});if(r.error)throw new Error(await edgeFailure(r.error));if(!r.data)throw new Error('Precision response unavailable');return r.data;};
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Operation failed. Original retained.');}finally{lock.current=false;setBusy(false);}};
 const prepare=(uri:string)=>void run(async()=>{setFaceUri(uri);setPreview(undefined);setResult(undefined);setConsented(false);setTrace(blank);setReset(v=>v+1);const originalPath=await archiveEdgeOriginal(uri,tenantId);
  // Local orientation-normalized transport copy, never overwrite the original.
  let copy=await ImageManipulator.manipulateAsync(uri,[{resize:{width:1440}}],{format:ImageManipulator.SaveFormat.JPEG,compress:.88,base64:true});
  if(Math.max(copy.width,copy.height)>1440){const ratio=1440/Math.max(copy.width,copy.height);copy=await ImageManipulator.manipulateAsync(copy.uri,[{resize:{width:Math.max(1,Math.floor(copy.width*ratio)),height:Math.max(1,Math.floor(copy.height*ratio))}}],{format:ImageManipulator.SaveFormat.JPEG,compress:.88,base64:true});}
  if(!copy.base64||copy.base64.length>3_000_000)throw new Error('Unable to prepare a bounded review copy');const data=await call({route:'precision_prepare',originalPath,imageDataUrl:'data:image/jpeg;base64,'+copy.base64});if(!data.previewId)throw new Error('No precision preview');setPreview(data);if(data.priorCorrection){setResult(data.priorCorrection);setConsented(data.priorCorrection.learningConsented===true);}});
 const save=()=>void run(async()=>{if(!preview||!trace.closed||!trace.valid)return;const data=await call({route:'precision_save',previewId:preview.previewId,points:trace.points,...(trace.traceMode==='ellipse'&&trace.drawnPoints?{traceMode:'ellipse',drawnPoints:trace.drawnPoints}:{}),confirm:true});if(!data.transparentUrl)throw new Error('No corrected PNG');setResult(data);setConsented(data.learningConsented===true);});
 const choose=()=>void run(async()=>{if(!result||!faceUri||!onUse)return;await onUse(faceUri,result);setMode(null);setPreview(undefined);setResult(undefined);});
 const contribute=()=>void run(async()=>{if(!result)return;const data=await call({route:'precision_consent',correctionId:result.correctionId,consented:!consented});setConsented(data.consented===true);});
 const close=()=>{if(!busy){setMode(null);setReference(0);setPreview(undefined);setResult(undefined);setError('');setTrace(blank);setReset(v=>v+1);}};
 return <View style={{gap:8}}>
 {onMeasure&&<Button label="NumisPrecision · Digital caliper" onPress={()=>{setReference(0);setMode('measure');}}/>}<Button label="NumisEdge · Redraw outline" disabled={!faces.length} onPress={()=>setMode('trace')}/>
 <Modal visible={!!mode} animationType="slide" onRequestClose={close}><View style={styles.modal}><Button label="Close precision tools" disabled={busy} onPress={close}/>
 {mode==='measure'?<View style={{gap:12}}><Text style={styles.title}>Digital caliper</Text><Text style={styles.text}>{reference?'Place the protected coin between the markers. Adjust to opposite edges, rotate to find the widest span.':'Adjust the marker separation against a real ruler until the line is exactly 20 mm.'}</Text><Text style={styles.text}>Use a screen protector and lift the coin. Recalibrate after changing orientation or display scale. Estimated diameter only.</Text>
 <View onLayout={e=>{const w=e.nativeEvent.layout.width;if(w!==width){setWidth(w);setReference(0);setSpan(Math.min(80,w-20));}}} style={{height:180,backgroundColor:'#f7f7f7',borderRadius:8,overflow:'hidden'}}><View style={{position:'absolute',top:10,left:width/2-span/2,width:span,height:140,borderLeftWidth:2,borderRightWidth:2,borderColor:'#087c51'}}><View style={{borderTopWidth:2,borderColor:'#087c51'}}/></View><Text style={{position:'absolute',bottom:10,alignSelf:'center',color:'#111',fontSize:18,fontWeight:'600'}}>{reference?measure.toFixed(1)+' mm':'20 mm reference'}</Text></View>
 <Slider accessibilityLabel="Marker separation" minimumValue={12} maximumValue={Math.max(12,width-20)} step={1} value={span} onValueChange={setSpan} minimumTrackTintColor="#35df7a" maximumTrackTintColor="#aaa"/><Button label={reference?'Recalibrate':'Confirm 20 mm calibration'} disabled={!width} onPress={()=>setReference(reference?0:span)}/>{reference>0&&<Button label={'Use '+measure.toFixed(1)+' mm'} onPress={()=>{onMeasure?.(measure.toFixed(1));close();}}/>}</View>
 :mode==='trace'?<View style={{flex:1,gap:8}}><Text style={styles.title}>Trace the outer rim</Text>
 <Text style={styles.text}>{preview?'Trace back to the green starting dot. Amber is the suggested guide.':'Choose the original coin face to trace.'}</Text>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{faces.map(f=><Button key={f.label} label={'Trace '+f.label} disabled={busy} onPress={()=>prepare(f.uri)}/>)}</View>
 {preview&&!result?<><PrecisionTraceSurface key={preview.previewId} uri={preview.sourceUrl} width={preview.width} height={preview.height} guide={preview.guide} disabled={busy} resetKey={reset} undoKey={undo} onChange={setTrace}/>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}><Button label="Undo" disabled={busy||!trace.points.length} onPress={()=>{setUndo(v=>v+1);setError('');}}/><Button label="Clear / redraw" disabled={busy||!trace.points.length} onPress={()=>{setTrace(blank);setReset(v=>v+1);setError('');}}/><Button label="Confirm rim & generate PNG" disabled={busy||!trace.closed||!trace.valid} onPress={save}/></View></>:null}
 {result&&<><Image source={{uri:result.transparentUrl}} style={{flex:1,width:'100%',backgroundColor:'#aaa'}} contentFit="contain"/><Text style={styles.text}>Corrected outline. The original remains unchanged. Choose this image or redraw.</Text>{onUse&&<Button label="Use corrected image" disabled={busy} onPress={choose}/>}<Button label="Redraw instead" disabled={busy} onPress={()=>{setResult(undefined);setTrace(blank);setReset(v=>v+1);}}/>{(result.contributionEligible||consented)&&<><Text style={styles.text}>Optional: share this original and confirmed outline for owner-reviewed engine improvement.</Text><Button label={consented?'Withdraw learning consent':'Contribute to improve NumisEdge'} disabled={busy} onPress={contribute}/></>}<Button label="Open corrected PNG" onPress={()=>{void Linking.openURL(result.transparentUrl).catch(()=>setError('Could not open corrected PNG.'));}}/></>}
 {busy&&<ActivityIndicator color={Colors.primary}/>}
 {error&&<Text accessibilityRole="alert" style={styles.text}>{error}</Text>}
 </View>:null}
 </View></Modal></View>;
}
const styles=StyleSheet.create({modal:{flex:1,padding:20,paddingTop:48,backgroundColor:Colors.background,gap:12},title:{fontWeight:'700',fontSize:22,color:Colors.textPrimary},text:{fontSize:16,lineHeight:23,color:Colors.textPrimary},button:{minHeight:48,padding:12,borderWidth:1,borderColor:Colors.surfaceBorder,backgroundColor:Colors.surface,borderRadius:8,justifyContent:'center'}});
