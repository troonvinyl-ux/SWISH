// Prefer the archived bytes, not a platform-dependent JPEG re-encode.
// The existing decoder supports bounded 8-bit JPEG/PNG; oriented JPEGs require a normalized copy.
const limit=3_000_000;
function exifOrientation(bytes:Uint8Array,offset:number,end:number):boolean {
 if(end-offset<6||String.fromCharCode(...bytes.subarray(offset,offset+6))!=='Exif\0\0')return true;
 try{const start=offset+6,v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(end-start<8)return false;const tag=v.getUint16(start),little=tag===0x4949;if(!little&&tag!==0x4d4d)return false;
  if(v.getUint16(start+2,little)!==42)return false;
  const ifd=start+v.getUint32(start+4,little);if(ifd<start||ifd+2>end)return false;
  const count=v.getUint16(ifd,little);if(ifd+2+count*12>end)return false;
  for(let i=0;i<count;i++){const p=ifd+2+12*i;if(v.getUint16(p,little)===0x112)return v.getUint16(p+2,little)===3&&v.getUint32(p+4,little)===1&&v.getUint16(p+8,little)===1;}
  return true;
 }catch{return false;}
}
export function canUseArchivedOriginal(b:Uint8Array):boolean{
 if(b.length<24||b.length>20*1024*1024)return false;
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71){
  const w=v.getUint32(16),h=v.getUint32(20);return b.length>=33&&w>=64&&h>=64&&w*h<=limit&&b[24]===8&&[0,2,4,6].includes(b[25]);
 }
 if(b[0]!==255||b[1]!==216)return false;
 let width=0,height=0;
 for(let p=2;p+3<b.length;){if(b[p++]!==255)return false;while(p<b.length&&b[p]===255)p++;
  const marker=b[p++];if(marker===0xda||marker===0xd9)break;if(marker===1||marker>=0xd0&&marker<=0xd7)continue;
  if(p+2>b.length)return false;const len=v.getUint16(p),end=p+len;if(len<2||end>b.length)return false;
  if(marker===0xe1&&!exifOrientation(b,p+2,end))return false;
  if([0xc0,0xc1,0xc2].includes(marker)){if(len<8||b[p+2]!==8)return false;height=v.getUint16(p+3);width=v.getUint16(p+5);}
  p=end;
 }
 return width>=64&&height>=64&&width*height<=limit;
}
export function chooseProductionInput(original:Uint8Array,copy?:Uint8Array){if(canUseArchivedOriginal(original))return {bytes:original,mode:'archived-original' as const};if(!copy?.length)throw new Error('This original needs an orientation-normalized, bounded JPEG/PNG processing copy');return {bytes:copy,mode:'bounded-copy' as const};}
