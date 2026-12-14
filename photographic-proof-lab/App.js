import React,{useEffect,useRef,useState} from 'react';
import {View,Text,ScrollView,Image,Pressable,StyleSheet,ActivityIndicator} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {requireOptionalNativeModule} from 'expo-modules-core';
import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import JSZip from 'jszip';
const native=requireOptionalNativeModule('NumisPhotoProof');
const root=FS.documentDirectory+'numis-lab/';
const receipt=root+'rows.json';
const message=e=>e instanceof Error?e.message:String(e);
const safe=s=>s.replace(/[^a-zA-Z0-9._-]/g,'_');
const Button=({label,onPress,disabled})=><Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button,disabled&&{opacity:.45}]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
function Lab(){
 const [caps,setCaps]=useState([]),[rows,setRows]=useState([]),[busy,setBusy]=useState(true),[note,setNote]=useState('Starting local lab');
 const lock=useRef(true), stored=useRef([]);
 useEffect(()=>{(async()=>{try{if(!native)throw Error('Native module not linked; install the new native build.');await FS.makeDirectoryAsync(root,{intermediates:true});const f=await FS.getInfoAsync(receipt);if(f.exists){stored.current=JSON.parse(await FS.readAsStringAsync(receipt));setRows(stored.current);}setCaps(await native.capabilitiesAsync());setNote('Choose up to two genuine original photographs. No account or cloud access.');}catch(e){setNote(message(e));}finally{lock.current=false;setBusy(false);}})();},[]);
 const run=async(fn)=>{if(lock.current)return;lock.current=true;setBusy(true);try{await fn();}catch(e){setNote(message(e));}finally{lock.current=false;setBusy(false);}};
 const save=async(next)=>{await FS.writeAsStringAsync(receipt,JSON.stringify(next));stored.current=next;setRows(next);};
 const compare=()=>run(async()=>{
  const picked=await DocumentPicker.getDocumentAsync({type:'image/*',multiple:true,copyToCacheDirectory:true});if(picked.canceled)return;
  const selected=caps.filter(c=>c.available);if(!selected.length)throw Error('No engine available in this build.');
  for(const photo of picked.assets.slice(0,2)){
   const id=Date.now()+'-'+Math.random().toString(36).slice(2);const source=root+id+'-'+safe(photo.name||'original.image');await FS.copyAsync({from:photo.uri,to:source});
   for(const c of selected){const started=Date.now();const cache=FS.cacheDirectory+id+'-'+c.engine+'.image';let result=null,error=null;
    setNote('Processing '+photo.name+' · '+c.engine);
    try{await FS.copyAsync({from:source,to:cache});result=await native.processAsync(cache,c.engine);if(result.sourceHash!==result.originalHashAfter||result.width!==1200||result.height!==1200||!result.maskUri||!result.whitePngUri||!result.transparentUri)throw Error('Output contract failed');}
    catch(e){error=message(e);result=null;}finally{await FS.deleteAsync(cache,{idempotent:true}).catch(()=>{});}
    await save([...stored.current,{id:id+'-'+c.engine,name:photo.name,source,engine:c.engine,result,error,decision:'unreviewed',wallMs:Date.now()-started}]);
   }
  }setNote('Compare the original, mask and output. Mark the rim and surface visually; no automatic acceptance.');
 });
 const review=(id,decision)=>run(()=>save(stored.current.map(r=>r.id===id?{...r,decision}:r)));
 const share=()=>run(async()=>{if(!(await Sharing.isAvailableAsync()))throw Error('Sharing unavailable');const zip=new JSZip(),manifest=[];let bytes=0;
  for(const row of stored.current.slice(-4)){const files={};const sources=[['original.image',row.source],...(row.result?[['mask.png',row.result.maskUri],['transparent.png',row.result.transparentUri],['white.png',row.result.whitePngUri],['white.jpg',row.result.whiteUri]]:[])];
   for(const [name,uri] of sources){const info=await FS.getInfoAsync(uri);if(!info.exists||info.isDirectory)throw Error('Evidence file missing');bytes+=info.size;if(bytes>64*1024*1024)throw Error('Latest comparison exceeds 64 MB');const p='samples/'+safe(row.id)+'/'+name;zip.file(p,await FS.readAsStringAsync(uri,{encoding:FS.EncodingType.Base64}),{base64:true});files[name]=p;}
   const r=row.result;manifest.push({id:row.id,name:row.name,engine:row.engine,error:row.error,decision:row.decision,wallMs:row.wallMs,files,result:r?{sourceHash:r.sourceHash,originalHashAfter:r.originalHashAfter,assetHashes:r.assetHashes,modelVersion:r.modelVersion,device:r.device,timings:r.timings,cached:r.cached,width:r.width,height:r.height}:null});}
  zip.file('report.json',JSON.stringify({scope:'latest four attempts',productionAccepted:false,deviceAcceptance:false,totalAttempts:stored.current.length,samples:manifest},null,2));const path=FS.cacheDirectory+'numis-lab-'+Date.now()+'.zip';await FS.writeAsStringAsync(path,await zip.generateAsync({type:'base64'}),{encoding:FS.EncodingType.Base64});await Sharing.shareAsync(path,{mimeType:'application/zip'});
 });
 return <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={styles.content}><Text style={styles.title}>NumisPath Photo Lab</Text><Text style={styles.muted}>Isolated evaluation · no production account or listing access</Text><Text style={styles.text}>{note}</Text>{caps.map(c=><View key={c.engine} style={styles.card}><Text style={styles.text}>{c.engine} · {c.available?'available':'unavailable'}</Text><Text style={styles.muted}>{c.reason}</Text>{c.available&&<Button label="Prepare engine" disabled={busy} onPress={()=>run(async()=>{const r=await native.prepareAsync(c.engine);setNote(c.engine+': '+(r.ready?'ready':r.message||'not ready')+' · '+Math.round(r.modelLoadMs)+' ms');})}/>}</View>)}<Button label="Import coin photographs" disabled={busy||!caps.some(c=>c.available)} onPress={compare}/>{busy&&<ActivityIndicator color="#e1bd70"/>}<Button label="Export latest comparison ZIP" disabled={busy||!rows.length} onPress={share}/>{rows.slice().reverse().map(r=><View key={r.id} style={styles.card}><Text style={styles.text}>{r.name} · {r.engine}</Text><Text style={styles.muted}>{r.error||`${r.result.cached?'Cached':Math.round(r.result.timings.totalMs)+' ms'} · ${r.decision}`}</Text><View style={styles.images}>{[['Original',r.source],['White',r.result?.whitePngUri],['Mask',r.result?.maskUri]].map(([label,uri])=>uri&&<View key={label} style={{flex:1}}><Image source={{uri}} style={styles.image} resizeMode="contain"/><Text style={styles.muted}>{label}</Text></View>)}</View><View style={{flexDirection:'row',gap:8}}><Button label="Usable" disabled={busy||!r.result} onPress={()=>review(r.id,'usable')}/><Button label="Reject" disabled={busy} onPress={()=>review(r.id,'rejected')}/></View></View>)}</ScrollView></SafeAreaView>;
}
export default function App(){return <SafeAreaProvider><Lab/></SafeAreaProvider>}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#101e2b'},content:{padding:16,gap:12},title:{fontSize:26,fontWeight:'700',color:'#e1bd70'},text:{color:'#f5f5f5',fontSize:16},muted:{color:'#bac7cf',fontSize:13},card:{backgroundColor:'#1b2e3c',padding:12,borderRadius:10,gap:8},button:{padding:12,backgroundColor:'#e1bd70',borderRadius:8,alignItems:'center'},buttonText:{fontWeight:'600',color:'#101e2b'},images:{flexDirection:'row',gap:5},image:{width:'100%',aspectRatio:1,backgroundColor:'#fff'}});
