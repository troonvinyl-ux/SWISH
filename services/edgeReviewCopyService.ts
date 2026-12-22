// Only create a bounded derivative; the original is never overwritten.
import * as ImageManipulator from 'expo-image-manipulator';
export async function prepareEdgeReviewCopy(uri:string):Promise<string>{
 if(!uri?.startsWith('https://'))throw new Error('Refresh the archived photograph before retrying review.');
 const maxEdge=1440;
 let result=await ImageManipulator.manipulateAsync(uri,[{resize:{width:maxEdge}}],{format:ImageManipulator.SaveFormat.JPEG,compress:.88,base64:true});
 if(Math.max(result.width,result.height)>maxEdge){
  const ratio=maxEdge/Math.max(result.width,result.height);
  result=await ImageManipulator.manipulateAsync(result.uri,[{resize:{width:Math.max(1,Math.floor(result.width*ratio)),height:Math.max(1,Math.floor(result.height*ratio))}}],{format:ImageManipulator.SaveFormat.JPEG,compress:.88,base64:true});
 }
 if(!result.base64||result.width*result.height>maxEdge*maxEdge||result.base64.length>3_000_000)throw new Error('A safe review copy could not be prepared. Original retained.');
 return 'data:image/jpeg;base64,'+result.base64;
}
