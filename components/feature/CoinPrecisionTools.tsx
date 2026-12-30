import {useRef,useState} from 'react';
import {Modal,View,Text,Pressable,ScrollView,StyleSheet,ActivityIndicator,Linking} from 'react-native';
import {Image} from 'expo-image';
import Slider from '@react-native-community/slider';
import Svg,{Polygon,Polyline} from 'react-native-svg';
import * as ImageManipulator from 'expo-image-manipulator';
import {getSupabaseClient} from '@/template';
import {archiveEdgeOriginal,edgeFailure} from '@/services/swishEdgeService';
import {Colors} from '@/constants/theme';
type Point={x:number;y:number};
type Preview={previewId:string;sourceUrl:string;width:number;height:number;guide:Point[];profile:string;reason:string;inputMode:string};
const coords=(p:Point[])=>p.map(v=>v.x*1000+','+v.y*1000).join(' ');
function Button({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button,disabled&&{opacity:.4}]}><Text style={styles.text}>{label}</Text></Pressable>;}
export default function CoinPrecisionTools({tenantId,faces,onMeasure}:{tenantId:string;faces:{label:string;uri:string}[];onMeasure:(mm:string)=>void}){
 const [mode,setMode]=useState<'measure'|'trace'|null>(null),[width,setWidth]=useState(0),[span,setSpan]=useState(80),[reference,setReference]=useState(0),[preview,setPreview]=useState<Preview>(),[points,setPoints]=useState<Point[]>([]),[result,setResult]=useState<string>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[size,setSize]=useState({width:1,height:1});
 const trace=useRef<Point[]>([]),lock=useRef(false);
 const measure=reference?Math.round(span/reference*200)/10:0;
 const call=async(body:Record<string,unknown>)=>{const client=getSupabaseClient(),r=await client.functions.invoke('swish-edge-remove-background',{body:{tenantId,nicheId:'coins',...body}});if(r.error)throw new Error(await edgeFailure(r.error));if(!r.data)throw new Error('Precision response unavailable');return r.data;};
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Operation failed. Original retained.');}finally{lock.current=false;setBusy(false);}};
 const prepare=(uri:string)=>void run(async()=>{setPreview(undefined);setResult(undefined);setPoints([]);trace.current=[];const originalPath=await archiveEdgeOriginal(uri,tenantId);
  // Local orientation-normalized transport copy, never overwrite the original.
  let copy=await ImageManipulator.manipulateAsync(uri,[{resize:{width:1440}}],{format:ImageManipulator.SaveFormat.JPEG,compress:.88,base64:true});
  if(Math.max(copy.width,copy.height)>1440){const ratio=1440/Math.max(copy.width,copy.height);copy=await ImageManipulator.manipulateAsync(copy.uri,[{resize:{width:Math.max(1,Math.floor(copy.width*ratio)),height:Math.max(1,Math.floor(copy.height*ratio))}}],{format:ImageManipulator.SaveFormat.JPEG,compress:.88,base64:true});}
  if(!copy.base64||copy.base64.length>3_000_000)throw new Error('Unable to prepare a bounded review copy');const data=await call({route:'precision_prepare',originalPath,imageDataUrl:'data:image/jpeg;base64,'+copy.base64});if(!data.previewId)throw new Error('No precision preview');setPreview(data);});
 const add=(x:number,y:number)=>{const p={x:x/size.width,y:y/size.height},last=trace.current[trace.current.length-1];if(p.x<=0||p.x>=1||p.y<=0||p.y>=1||trace.current.length>=2000||last&&Math.hypot(p.x-last.x,p.y-last.y)<.001)return;trace.current=[...trace.current,p];setPoints(trace.current);};
 const save=()=>void run(async()=>{if(!preview)return;const data=await call({route:'precision_save',previewId:preview.previewId,points,confirm:true});if(!data.transparentUrl)throw new Error('No corrected PNG');setResult(data.transparentUrl);});
 const close=()=>{if(!busy){setMode(null);setReference(0);setPreview(undefined);setResult(undefined);setError('');setPoints([]);trace.current=[];}};
 return <View style={{gap:8}}>
 <Button label="NumisPrecision · Digital caliper" onPress={()=>{setReference(0);setMode('measure');}}/><Button label="NumisEdge · Redraw outline" disabled={!faces.length} onPress={()=>setMode('trace')}/>
 <Modal visible={!!mode} animationType="slide" onRequestClose={close}><View style={styles.modal}><Button label="Close precision tools" disabled={busy} onPress={close}/>
 {mode==='measure'?<View style={{gap:12}}><Text style={styles.title}>Digital caliper</Text><Text style={styles.text}>{reference?'Place the protected coin between the markers. Adjust to opposite edges, rotate to find the widest span.':'Adjust the marker separation against a real ruler until the line is exactly 20 mm.'}</Text><Text style={styles.text}>Use a screen protector and lift the coin. Recalibrate after changing orientation or display scale. Estimated diameter only.</Text>
 <View onLayout={e=>{const w=e.nativeEvent.layout.width;if(w!==width){setWidth(w);setReference(0);setSpan(Math.min(80,w-20));}}} style={{height:180,backgroundColor:'#f7f7f7',borderRadius:8,overflow:'hidden'}}><View style={{position:'absolute',top:10,left:width/2-span/2,width:span,height:140,borderLeftWidth:2,borderRightWidth:2,borderColor:'#087c51'}}><View style={{borderTopWidth:2,borderColor:'#087c51'}}/></View><Text style={{position:'absolute',bottom:10,alignSelf:'center',color:'#111',fontSize:18,fontWeight:'600'}}>{reference?measure.toFixed(1)+' mm':'20 mm reference'}</Text></View>
 <Slider accessibilityLabel="Marker separation" minimumValue={12} maximumValue={Math.max(12,width-20)} step={1} value={span} onValueChange={setSpan} minimumTrackTintColor="#35df7a" maximumTrackTintColor="#aaa"/><Button label={reference?'Recalibrate':'Confirm 20 mm calibration'} disabled={!width} onPress={()=>setReference(reference?0:span)}/>{reference>0&&<Button label={'Use '+measure.toFixed(1)+' mm'} onPress={()=>{onMeasure(measure.toFixed(1));close();}}/>}</View>
 :mode==='trace'?<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:8,paddingBottom:30}}><Text style={styles.title}>Trace the outer rim</Text><Text style={styles.text}>Follow the actual coin rim with your S Pen or finger. The amber detector guide is only a suggestion. Trace the whole outline, then confirm.</Text>{faces.map(f=><Button key={f.label} label={'Trace '+f.label} disabled={busy} onPress={()=>prepare(f.uri)}/>)}
 {preview&&<><Text style={styles.text}>{preview.profile} · {preview.inputMode} · {preview.reason}</Text><View onLayout={e=>setSize(e.nativeEvent.layout)} style={{width:'100%',aspectRatio:preview.width/preview.height,backgroundColor:'#222'}} onStartShouldSetResponder={()=>!busy} onMoveShouldSetResponder={()=>!busy} onResponderGrant={e=>add(e.nativeEvent.locationX,e.nativeEvent.locationY)} onResponderMove={e=>add(e.nativeEvent.locationX,e.nativeEvent.locationY)} onResponderRelease={e=>add(e.nativeEvent.locationX,e.nativeEvent.locationY)} onResponderTerminationRequest={()=>false}>
 <View pointerEvents="none" style={StyleSheet.absoluteFill}><Image source={{uri:preview.sourceUrl}} contentFit="fill" style={StyleSheet.absoluteFill}/><Svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none"><Polygon points={coords(preview.guide)} stroke="#f4b942" strokeWidth={5} fill="none"/><Polyline points={coords(points)} stroke="#35eb7a" strokeWidth={4} fill="none"/></Svg></View></View>
 <Button label="Clear / redraw" disabled={busy||!points.length} onPress={()=>{setPoints([]);trace.current=[];setResult(undefined);}}/><Button label="Confirm rim & generate PNG" disabled={busy||points.length<3} onPress={save}/></>}
 {result&&<><Image source={{uri:result}} style={{height:220,width:'100%',backgroundColor:'#aaa'}} contentFit="contain"/><Text style={styles.text}>Corrected PNG saved privately; no automatic inventory replacement or training.</Text><Button label="Open corrected PNG" onPress={()=>{void Linking.openURL(result).catch(()=>setError('Could not open corrected PNG.'));}}/></>}
 {busy&&<ActivityIndicator color={Colors.primary}/>}
 {error&&<Text accessibilityRole="alert" style={styles.text}>{error}</Text>}
 </ScrollView>:null}
 </View></Modal></View>;
}
const styles=StyleSheet.create({modal:{flex:1,padding:20,paddingTop:48,backgroundColor:Colors.background,gap:12},title:{fontWeight:'700',fontSize:22,color:Colors.textPrimary},text:{fontSize:16,lineHeight:23,color:Colors.textPrimary},button:{minHeight:48,padding:12,borderWidth:1,borderColor:Colors.surfaceBorder,backgroundColor:Colors.surface,borderRadius:8,justifyContent:'center'}});
