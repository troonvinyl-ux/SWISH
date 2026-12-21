export function severelyPinchedAlpha(data:Uint8ClampedArray,w:number,h:number):boolean{
 let l=w,r=-1,t=h,b=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4+3]>127){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
 if(r-l<8||b-t<8)return true;
 const check=(vertical:boolean)=>{const start=vertical?l:t,end=vertical?r:b,span=end-start+1,other=vertical?b-t+1:r-l+1;
  const counts:number[]=[];for(let u=start;u<=end;u++){let count=0;for(let v=vertical?t:l;v<=(vertical?b:r);v++){const x=vertical?u:v,y=vertical?v:u;if(data[(y*w+x)*4+3]>127)count++;}counts.push(count);}
  const left=Math.max(...counts.slice(Math.floor(span*.15),Math.ceil(span*.4))),right=Math.max(...counts.slice(Math.floor(span*.6),Math.ceil(span*.85)));
  const middle=counts.slice(Math.floor(span*.4),Math.ceil(span*.6)).sort((a,b)=>a-b),median=middle[Math.floor(middle.length/2)];
  return Math.min(left,right)>=other*.25&&median<Math.min(left,right)*.22;
 };
 return check(true)||check(false);
}
