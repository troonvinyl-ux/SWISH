import {useRef,useState} from 'react';
import {View,Text,Pressable,StyleSheet,Modal,ScrollView} from 'react-native';
import {Image} from 'expo-image';
import Svg,{Polyline} from 'react-native-svg';
import {Colors} from '@/constants/theme';
type Point={x:number;y:number};
export default function AdaptiveTraceEditor({uri,width,height,onSave,disabled}:{uri:string;width:number;height:number;onSave:(points:Point[])=>Promise<void>;disabled:boolean}){
 const [open,setOpen]=useState(false),[points,setPoints]=useState<Point[]>([]),[size,setSize]=useState({width:1,height:1}),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const trace=useRef<Point[]>([]);
 const add=(x:number,y:number)=>{const p={x:x/size.width,y:y/size.height},last=trace.current[trace.current.length-1];if(p.x<=0||p.y<=0||p.x>=1||p.y>=1||trace.current.length>=2000||last&&Math.hypot(p.x-last.x,p.y-last.y)<.001)return;trace.current=[...trace.current,p];setPoints(trace.current);};
 const clear=()=>{trace.current=[];setPoints([]);};
 const button=(label:string,action:()=>void,locked=false)=><Pressable style={[s.button,locked&&{opacity:.4}]} disabled={locked} accessibilityRole="button" onPress={action}><Text style={s.text}>{label}</Text></Pressable>;
 return <View>{button('Redraw actual rim with S Pen',()=>{clear();setError('');setOpen(true);},disabled)}
 <Modal visible={open} animationType="slide" onRequestClose={()=>{if(!saving)setOpen(false);}}><ScrollView style={{flex:1,backgroundColor:Colors.background}} contentContainerStyle={{padding:20,paddingTop:45,gap:10}}>
 {button('Close',()=>setOpen(false),saving)}<Text style={s.text}>Trace the complete outer rim on the original. This creates separate human-corrected evidence and does not approve or promote the candidate.</Text>
 <View onLayout={e=>setSize(e.nativeEvent.layout)} style={{width:'100%',aspectRatio:width/height,backgroundColor:'#222'}} onStartShouldSetResponder={()=>!saving} onMoveShouldSetResponder={()=>!saving} onResponderGrant={e=>add(e.nativeEvent.locationX,e.nativeEvent.locationY)} onResponderMove={e=>add(e.nativeEvent.locationX,e.nativeEvent.locationY)} onResponderRelease={e=>add(e.nativeEvent.locationX,e.nativeEvent.locationY)} onResponderTerminationRequest={()=>false}><View pointerEvents="none" style={StyleSheet.absoluteFill}><Image source={{uri}} contentFit="fill" style={StyleSheet.absoluteFill}/><Svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none"><Polyline points={points.map(p=>p.x*1000+','+p.y*1000).join(' ')} stroke="#35eb7a" strokeWidth={4} fill="none"/></Svg></View></View>
 {button('Clear / redraw',clear,saving)}{button(saving?'Saving…':'Confirm corrected outline',()=>{setSaving(true);setError('');void onSave(points).then(()=>setOpen(false)).catch(e=>setError(e instanceof Error?e.message:'Correction failed')).finally(()=>setSaving(false));},saving||points.length<3)}
 {error&&<Text style={s.text} accessibilityRole="alert">{error}</Text>}
 </ScrollView></Modal></View>;
}
const s=StyleSheet.create({text:{color:Colors.textPrimary,fontSize:16,lineHeight:25},button:{minHeight:48,padding:10,borderWidth:1,borderColor:Colors.surfaceBorder,backgroundColor:Colors.surface,borderRadius:8,justifyContent:'center'}});
