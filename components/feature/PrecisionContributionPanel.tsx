import {useRef,useState} from 'react';
import {View,Text,Pressable,StyleSheet,ActivityIndicator} from 'react-native';
import {Image} from 'expo-image';
import {invokeEvolution} from '@/services/swishEdgeService';
import {Colors} from '@/constants/theme';
type Entry={photoId:string;correctionId:string;split:string;traceMode?:string;originalUrl:string;correctionUrl:string};
const shapes=['regular','irregular','hammered','clipped','polygonal'];
export default function PrecisionContributionPanel(){
 const [queue,setQueue]=useState<Entry[]>([]),[opened,setOpened]=useState(false),[shape,setShape]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'Review unavailable');}finally{lock.current=false;setBusy(false);}};
 const refresh=async()=>{const result=await invokeEvolution({route:'precision_review_queue'});setQueue(result.queue??[]);setOpened(true);setShape('');};
 const first=queue[0];
 const review=(verdict:'approve'|'reject')=>void run(async()=>{if(!first||verdict==='approve'&&!shape)return;await invokeEvolution({route:'precision_review',photoId:first.photoId,correctionId:first.correctionId,verdict,silhouette:shape,confirm:true});await refresh();setMessage(verdict==='approve'?'Verified reference saved to the existing learning pipeline. Production unchanged.':'Contribution rejected. User’s selected inventory image remains unchanged.');});
 const button=(label:string,action:()=>void,disabled=false)=><Pressable key={label} disabled={busy||disabled} style={[s.button,(busy||disabled)&&{opacity:.45}]} onPress={action}><Text style={s.text}>{label}</Text></Pressable>;
 return <View style={s.panel}><Text style={s.title}>Contributed outlines</Text><Text style={s.text}>Review only explicitly shared originals. Confirm actual rim and silhouette before allowing the existing learning pipeline to use a reference.</Text>{button(opened?'Refresh contribution queue':'Open contribution review',()=>void run(refresh))}
 {opened&&(!first?<Text style={s.text}>No pending contributions.</Text>:<><Text style={s.text}>{queue.length} pending in this batch · {first.split} · {first.traceMode??'freehand'}</Text><View style={s.row}>{[{label:'Original',uri:first.originalUrl},{label:'Confirmed outline',uri:first.correctionUrl}].map(photo=><View key={photo.label} style={{flex:1}}><Text style={s.text}>{photo.label}</Text><Image source={{uri:photo.uri}} contentFit="contain" style={{height:190,backgroundColor:'#aaa',borderRadius:8}}/></View>)}</View><View style={s.row}>{shapes.map(v=>button((shape===v?'✓ ':'')+v,()=>setShape(v)))}</View>{button('Approve verified learning reference',()=>review('approve'),!shape)}{button('Reject contribution',()=>review('reject'))}</>)}
 {busy&&<ActivityIndicator color={Colors.primary}/>} {!!message&&<Text accessibilityLiveRegion="polite" style={s.text}>{message}</Text>}</View>;
}
const s=StyleSheet.create({panel:{gap:10,padding:12,borderWidth:1,borderColor:Colors.surfaceBorder,borderRadius:10},title:{fontSize:18,fontWeight:'700',color:Colors.textPrimary},text:{fontSize:15,color:Colors.textPrimary},row:{flexDirection:'row',flexWrap:'wrap',gap:8},button:{minHeight:44,padding:10,borderWidth:1,borderColor:Colors.surfaceBorder,borderRadius:8,justifyContent:'center'}});
