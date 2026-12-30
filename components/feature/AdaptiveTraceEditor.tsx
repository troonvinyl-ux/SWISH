import {useRef,useState} from 'react';
import {View,Text,Pressable,StyleSheet,Modal} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Colors} from '@/constants/theme';
import PrecisionTraceSurface,{type TraceSurfaceResult} from './PrecisionTraceSurface';
import type {TracePoint} from '@/shared/coinPrecisionTrace';
const blank:TraceSurfaceResult={points:[],closed:false,valid:false};
export default function AdaptiveTraceEditor({uri,width,height,onSave,disabled}:{uri:string;width:number;height:number;onSave:(points:TracePoint[],evidence?:{traceMode:'ellipse';drawnPoints:TracePoint[]})=>Promise<void>;disabled:boolean}){
 const [open,setOpen]=useState(false),[trace,setTrace]=useState<TraceSurfaceResult>(blank),[reset,setReset]=useState(0),[undo,setUndo]=useState(0),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const locking=useRef(false);
 const clear=()=>{setTrace(blank);setReset(v=>v+1);setError('');};
 const close=()=>{if(!locking.current)setOpen(false);};
 const save=async()=>{if(locking.current||!trace.closed||!trace.valid)return;locking.current=true;setSaving(true);setError('');try{await onSave(trace.points,trace.traceMode==='ellipse'&&trace.drawnPoints?{traceMode:'ellipse',drawnPoints:trace.drawnPoints}:undefined);setOpen(false);}catch(e){setError(e instanceof Error?e.message:'Correction failed');}finally{locking.current=false;setSaving(false);}};
 const button=(label:string,action:()=>void,locked=false)=><Pressable style={[s.button,locked&&{opacity:.4}]} disabled={locked} accessibilityRole="button" onPress={action}><Text style={s.text}>{label}</Text></Pressable>;
 return <View>{button('Redraw actual rim with S Pen',()=>{clear();setOpen(true);},disabled)}
 <Modal visible={open} animationType="slide" onRequestClose={close}>
  <SafeAreaView style={s.modal}>
   <View style={s.header}><Text style={s.heading}>Redraw actual coin rim</Text>{button('Close',close,saving)}</View>
   <Text style={s.text}>Start on the rim and trace back to the green starting dot. Lift the pen when the line closes. Fit an ellipse if the coin is oval or round.</Text>
   {open?<PrecisionTraceSurface uri={uri} width={width} height={height} disabled={saving} resetKey={reset} undoKey={undo} onChange={setTrace}/>:null}
   <View style={s.actions}>{button('Undo',()=>{setUndo(v=>v+1);setError('');},saving||!trace.points.length)}{button('Clear / redraw',clear,saving||!trace.points.length)}{button(saving?'Saving…':'Confirm corrected outline',()=>void save(),saving||!trace.closed||!trace.valid)}</View>
   {error&&<Text accessibilityRole="alert" style={[s.text,{color:Colors.warning}]}>{error}</Text>}
  </SafeAreaView>
 </Modal></View>;
}
const s=StyleSheet.create({modal:{flex:1,backgroundColor:Colors.background,padding:12,gap:8},header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},heading:{flex:1,fontWeight:'700',fontSize:20,color:Colors.textPrimary},text:{color:Colors.textPrimary,fontSize:14,lineHeight:21},button:{minHeight:48,padding:10,borderWidth:1,borderColor:Colors.surfaceBorder,backgroundColor:Colors.surface,borderRadius:8,justifyContent:'center'},actions:{flexDirection:'row',flexWrap:'wrap',gap:8,justifyContent:'space-between'}});
