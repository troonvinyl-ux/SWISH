import {useEffect,useRef,useState} from 'react';
import {View,Text,Pressable,StyleSheet,type GestureResponderEvent} from 'react-native';
import {Image} from 'expo-image';
import Svg,{Circle,Polygon,Polyline} from 'react-native-svg';
import {advanceTrace,beginTrace,emptyTrace,finishTrace,traceCoordinate,traceOrigin,undoTrace,type TracePoint,type TraceSize,type TraceState} from '@/shared/coinPrecisionTrace';
import {validateOutline} from '@/supabase/functions/_shared/swishPrecisionGeometry';
import {fitPrecisionEllipse,type EllipseFit} from '@/supabase/functions/_shared/swishPrecisionEllipse';
import {Colors} from '@/constants/theme';

export type TraceSurfaceResult={points:TracePoint[];closed:boolean;valid:boolean;traceMode?:'freehand'|'ellipse';drawnPoints?:TracePoint[]};
export default function PrecisionTraceSurface({uri,width,height,guide=[],disabled=false,resetKey=0,undoKey=0,onChange}:{uri:string;width:number;height:number;guide?:TracePoint[];disabled?:boolean;resetKey?:number;undoKey?:number;onChange:(result:TraceSurfaceResult)=>void}){
 const [available,setAvailable]=useState<TraceSize>({width:0,height:0}),[state,setState]=useState<TraceState>(emptyTrace),[loaded,setLoaded]=useState(false),[imageError,setImageError]=useState(false),[fit,setFit]=useState<EllipseFit>(),[fitError,setFitError]=useState('');
 const current=useRef<TraceState>(emptyTrace()),active=useRef(false),origin=useRef<TracePoint|null>(null),pointerId=useRef<string|null>(null),callback=useRef(onChange);callback.current=onChange;
 const ratio=width>0&&height>0?Math.min(available.width/width,available.height/height):0;
 const size={width:Math.max(0,width*ratio),height:Math.max(0,height*ratio)};
 const sizeRef=useRef(size);sizeRef.current=size;
 const publish=(next:TraceState)=>{
  current.current=next;setState(next);setFit(undefined);setFitError('');
  let valid=false;if(next.closed){try{validateOutline(next.points);valid=true;}catch{/* Do not send a crossing to the server. */}}
  callback.current({points:next.points,closed:next.closed,valid,traceMode:'freehand'});
 };
 // Reset explicit trace actions and when the archived photograph changes.
 useEffect(()=>{active.current=false;pointerId.current=null;publish(emptyTrace());},[uri,resetKey]);
 useEffect(()=>{setLoaded(false);setImageError(false);},[uri]);
 const previousUndo=useRef(undoKey);
 useEffect(()=>{if(undoKey===previousUndo.current)return;previousUndo.current=undoKey;active.current=false;pointerId.current=null;publish(undoTrace(current.current,sizeRef.current));},[undoKey]);
 useEffect(()=>{active.current=false;pointerId.current=null;},[available.width,available.height,disabled]);
 const start=(event:GestureResponderEvent)=>{
  if(disabled||!loaded||size.width<2||size.height<2)return;
  const e=event.nativeEvent;
  if(e.touches?.length>1)return;
  origin.current=traceOrigin(e.pageX,e.pageY,e.locationX,e.locationY);pointerId.current=e.identifier;
  const begun=beginTrace(current.current,traceCoordinate(e.pageX,e.pageY,e.locationX,e.locationY,origin.current,sizeRef.current),sizeRef.current);
  active.current=begun.accepted;publish(begun.state);
 };
 const move=(event:GestureResponderEvent)=>{
  if(disabled||!active.current)return;const e=event.nativeEvent;
  if(e.touches?.length>1||e.identifier!==pointerId.current){active.current=false;pointerId.current=null;publish(finishTrace(current.current));return;}
  const next=advanceTrace(current.current,traceCoordinate(e.pageX,e.pageY,e.locationX,e.locationY,origin.current,sizeRef.current),sizeRef.current);
  if(next!==current.current)publish(next);if(next.closed)active.current=false;
 };
 const end=()=>{
  // A release event is not a reliable drawing coordinate on every Android device.
  // Keep the last real move instead of appending an extra point.
  active.current=false;pointerId.current=null;publish(finishTrace(current.current));
 };
 const scale=(points:TracePoint[])=>points.map(p=>p.x*size.width+','+p.y*size.height).join(' ');
 const first=state.points[0],last=state.points[state.points.length-1],line=scale(fit?.points??state.points);
 let invalid='';if(state.closed){try{validateOutline(state.points);}catch(e){invalid=e instanceof Error?e.message:'Invalid outline. Undo or redraw.';}}
 const toggleEllipse=()=>{
  if(disabled||!state.closed||invalid)return;
  if(fit){setFit(undefined);setFitError('');callback.current({points:state.points,closed:true,valid:true,traceMode:'freehand'});return;}
  try{const next=fitPrecisionEllipse(state.points,width,height);setFit(next);setFitError('');callback.current({points:next.points,closed:true,valid:true,traceMode:'ellipse',drawnPoints:next.drawnPoints});}
  catch(e){setFitError(e instanceof Error?e.message:'Unable to fit this outline. Keep the original trace.');}
 };
 return <View style={styles.surface}>
  <View style={styles.fit} onLayout={e=>{const {width:w,height:h}=e.nativeEvent.layout;setAvailable(prev=>prev.width===w&&prev.height===h?prev:{width:w,height:h});}}>
   {size.width>0&&size.height>0?<View style={{width:size.width,height:size.height,backgroundColor:'#222',overflow:'hidden'}}>
    <Image source={{uri}} contentFit="fill" onLoad={()=>{setLoaded(true);setImageError(false);}} onError={()=>{setImageError(true);setLoaded(false);}} style={StyleSheet.absoluteFill}/>
    {/* The ink overlay has an explicit pixel-sized viewport and is stacked ABOVE the photograph. */}
    <View pointerEvents="none" style={[StyleSheet.absoluteFill,{zIndex:1}]}>
     <Svg width={size.width} height={size.height} viewBox={'0 0 '+size.width+' '+size.height} style={StyleSheet.absoluteFill}>
      {guide.length>=3?<Polygon points={scale(guide)} stroke="#ffbf43" strokeWidth={2} strokeDasharray="6 4" fill="none"/>:null}
      {state.points.length>=2?(state.closed?<><Polygon points={line} fill="rgba(53,235,122,0.12)" stroke="#101010" strokeWidth={7} strokeLinejoin="round"/><Polygon points={line} fill="none" stroke={invalid?'#ff5959':'#35ff78'} strokeWidth={4} strokeLinejoin="round"/></>:<><Polyline points={line} stroke="#101010" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none"/><Polyline points={line} stroke="#35ff78" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none"/></>):null}
      {first&&!state.closed?<Circle cx={first.x*size.width} cy={first.y*size.height} r={7} fill="#35ff78" stroke="#101010" strokeWidth={2}/>:null}
      {last&&!state.closed?<Circle cx={last.x*size.width} cy={last.y*size.height} r={5} fill="#ffe600" stroke="#101010" strokeWidth={2}/>:null}
     </Svg>
    </View>
    {/* The transparent topmost responder has no children, so Android pen/mouse/touch events share one coordinate origin. */}
    <View collapsable={false} accessibilityLabel="Draw the outer coin rim" style={[StyleSheet.absoluteFill,{zIndex:2}]} onStartShouldSetResponder={()=>!disabled&&loaded&&!state.closed} onMoveShouldSetResponder={()=>false} onResponderGrant={start} onResponderMove={move} onResponderRelease={end} onResponderTerminate={end} onResponderTerminationRequest={()=>false}/>
   </View>:null}
  </View>
  <Text accessibilityLiveRegion="polite" style={[styles.status,invalid||imageError||fitError||fit?.warning?{color:Colors.warning}:null]}>
   {imageError?'Photograph unavailable — close and reopen the benchmark face.':!loaded?'Loading original photograph…':invalid?invalid:fitError?fitError:fit?(fit.warning?'Ellipse differs from your drawn rim. Inspect the oval carefully; use the original trace if the flan is irregular.':'Smooth elliptical outline · inspect the actual rim before confirming.'):state.closed?'Outline closed · '+state.points.length+' points':state.message||(!state.points.length?'Touch the rim to begin. Trace back to the green starting dot.':state.points.length+' points drawn · yellow dot is the current end')}
  </Text>
  {state.closed&&!invalid&&<Pressable accessibilityRole="button" accessibilityLabel={fit?'Use original hand-drawn outline':'Fit one smooth ellipse'} disabled={disabled} onPress={toggleEllipse} style={[styles.fitButton,disabled&&{opacity:.5}]}><Text style={styles.fitButtonText}>{fit?'Use original trace':'Fit ellipse (smooth oval)'}</Text></Pressable>}
 </View>;
}
const styles=StyleSheet.create({surface:{flex:1,minHeight:100,gap:6},fit:{flex:1,minHeight:60,alignItems:'center',justifyContent:'center',backgroundColor:'#202020'},status:{fontSize:14,color:Colors.textPrimary,minHeight:38},fitButton:{minHeight:44,padding:10,borderWidth:1,borderRadius:8,borderColor:Colors.primary,backgroundColor:Colors.surface,justifyContent:'center'},fitButtonText:{color:Colors.primary,fontSize:15,fontWeight:'600',textAlign:'center'}});
