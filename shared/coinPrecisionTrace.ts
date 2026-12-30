// Screen-space sampling for a normalized, source-coordinate coin outline.
// This is capture assistance only: it never rounds the coin or repairs crossings.
export type TracePoint={x:number;y:number};
export type TraceSize={width:number;height:number};
export type TraceState={points:TracePoint[];closed:boolean;travel:number;maxDistance:number;message:string};
export const emptyTrace=():TraceState=>({points:[],closed:false,travel:0,maxDistance:0,message:''});
const distance=(a:TracePoint,b:TracePoint,size:TraceSize)=>Math.hypot((a.x-b.x)*size.width,(a.y-b.y)*size.height);
const snapRadius=(size:TraceSize)=>Math.max(3,Math.min(10,Math.min(size.width,size.height)*.018));
function valid(p:TracePoint,size:TraceSize){return Number.isFinite(p.x)&&Number.isFinite(p.y)&&size.width>0&&size.height>0&&p.x>0&&p.x<1&&p.y>0&&p.y<1;}
function segmentDistance(p:TracePoint,a:TracePoint,b:TracePoint,size:TraceSize){
 const dx=(b.x-a.x)*size.width,dy=(b.y-a.y)*size.height,px=(p.x-a.x)*size.width,py=(p.y-a.y)*size.height;
 const t=Math.max(0,Math.min(1,(px*dx+py*dy)/Math.max(1e-12,dx*dx+dy*dy)));
 return Math.hypot(px-t*dx,py-t*dy);
}
export function beginTrace(state:TraceState,p:TracePoint,size:TraceSize):{state:TraceState;accepted:boolean}{
 if(state.closed)return {state:{...state,message:'Outline closed. Clear to start again.'},accepted:false};
 if(!valid(p,size))return {state:{...state,message:'Start inside the photograph.'},accepted:false};
 if(!state.points.length)return {state:{...emptyTrace(),points:[p]},accepted:true};
 // A second stroke can only resume at the previous endpoint; never join a stray tap.
 if(distance(p,state.points[state.points.length-1],size)>snapRadius(size))return {state:{...state,message:'Continue from the yellow end marker, or clear and redraw.'},accepted:false};
 return {state:{...state,message:''},accepted:true};
}
export function advanceTrace(state:TraceState,p:TracePoint,size:TraceSize):TraceState{
 if(state.closed||!state.points.length||!valid(p,size))return state;
 const first=state.points[0],last=state.points[state.points.length-1],step=distance(last,p,size),maxDistance=Math.max(state.maxDistance,distance(first,p,size)),travel=state.travel+step,radius=snapRadius(size);
 // Stop recording at the first return to the origin after travelling around the rim.
 // A fast stroke can pass through the start neighbourhood between touch events.
 if(state.points.length>=4&&maxDistance>=Math.max(14,radius*3)&&travel>=maxDistance*2&&segmentDistance(first,last,p,size)<=radius){
  // If the last recorded vertex is already within the start neighbourhood,
  // remove only the terminal samples inside it (never earlier outline sections).
  const points=state.points.slice();while(points.length>3&&distance(first,points[points.length-1],size)<=radius)points.pop();
  return {...state,points,closed:true,travel,maxDistance,message:'Outline closed. Inspect the green line before confirming.'};
 }
 // Avoid both jitter and silently truncating an overlong trace.
 if(step<1.25)return state;
 if(state.points.length>=2000)return {...state,message:'Trace is too long. Clear and redraw, or use a shorter stroke.'};
 return {points:[...state.points,p],closed:false,travel,maxDistance,message:''};
}
export function finishTrace(state:TraceState):TraceState{
 if(state.closed||!state.points.length)return state;
 return {...state,message:'Continue from the yellow end marker until the line closes at the starting dot.'};
}
export function undoTrace(state:TraceState,size:TraceSize):TraceState{
 if(!state.points.length)return emptyTrace();
 const points=state.points.slice(0,Math.max(0,state.points.length-8));if(!points.length)return emptyTrace();
 let travel=0,maxDistance=0;
 for(let i=1;i<points.length;i++){travel+=distance(points[i-1],points[i],size);maxDistance=Math.max(maxDistance,distance(points[0],points[i],size));}
 return {points,travel,maxDistance,closed:false,message:'Continue from the yellow end marker.'};
}
// Native page coordinates hold the responder's original origin even if Android
// reports movement locations relative to a different underlying drawing child.
export function traceOrigin(pageX:number,pageY:number,locationX:number,locationY:number):TracePoint|null{
 return [pageX,pageY,locationX,locationY].every(Number.isFinite)?{x:pageX-locationX,y:pageY-locationY}:null;
}
export function traceCoordinate(pageX:number,pageY:number,locationX:number,locationY:number,origin:TracePoint|null,size:TraceSize):TracePoint{
 const x=origin&&Number.isFinite(pageX)?pageX-origin.x:locationX,y=origin&&Number.isFinite(pageY)?pageY-origin.y:locationY;
 return {x:x/size.width,y:y/size.height};
}
