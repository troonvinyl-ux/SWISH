import {useCallback,useEffect,useMemo,useState} from 'react';
export interface EdgeMaskPoint {x:number;y:number}
export function useEdgeMaskEditor(photoId:string,width:number,height:number){
 const [points,setPoints]=useState<EdgeMaskPoint[]>([]),[size,setSize]=useState({width:1,height:1});
 useEffect(()=>setPoints([]),[photoId]);
 const transform=useMemo(()=>{const scale=Math.min(size.width/Math.max(1,width),size.height/Math.max(1,height));return {scale:Math.max(.000001,scale),left:(size.width-width*scale)/2,top:(size.height-height*scale)/2};},[size,width,height]);
 const layout=useCallback((w:number,h:number)=>setSize({width:Math.max(1,w),height:Math.max(1,h)}),[]);
 const addPoint=useCallback((x:number,y:number)=>{if(width<1||height<1)return;const sx=(x-transform.left)/transform.scale,sy=(y-transform.top)/transform.scale;if(sx<0||sy<0||sx>=width||sy>=height)return;setPoints(prev=>prev.length<2000?[...prev,{x:Math.round(sx*100)/100,y:Math.round(sy*100)/100}]:prev);},[width,height,transform]);
 const undo=useCallback(()=>setPoints(prev=>prev.slice(0,-1)),[]),clear=useCallback(()=>setPoints([]),[]);
 const displayPoints=useMemo(()=>points.map(p=>({x:p.x*transform.scale+transform.left,y:p.y*transform.scale+transform.top})),[points,transform]);
 return {points,displayPoints,size,layout,addPoint,undo,clear};
}
