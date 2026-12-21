export interface HooverRaster { width:number; height:number; data:Uint8ClampedArray }
export interface HooverPoint { x:number; y:number }
export interface HooverOptions { saturation:number; brightness:number; brush:number; rimCleanup?:boolean; experimentalAttachment?:boolean; mode?:'contour'|'protected'|'hsv' }
export const DEFAULT_HOOVER_OPTIONS:HooverOptions={saturation:38,brightness:45,brush:8,mode:'protected',rimCleanup:true};
export const PIXEL_HOOVER_VERSION='pixel-hoover-quad-1.8.0';
export interface HooverRegion { left:number; top:number; right:number; bottom:number }
export type HooverPhotoEdge='left'|'right'|'top'|'bottom';
export interface HooverDetection {
 polygon:HooverPoint[]; fullPolygon:HooverPoint[]; bounds:HooverRegion; crop:HooverRegion;
 centroid:HooverPoint; originalCentroid:HooverPoint; trimTop:number; trimBottom:number;
 backgroundLab:{l:number;a:number;b:number}; threshold:number; separation:number;
 bridgeRadius?:number; bridgedAnalysisPixels?:number; bridgedAreaFraction?:number;
 darkRimSupport?:number; darkRimRemovedArea?:number;
 paperRimSupport?:number; paperRimRemovedArea?:number;
 shadowRimSupport?:number; shadowRimRemovedArea?:number;
 textureRimSupport?:number; textureRimRemovedArea?:number;
 smoothedFringePixels?:number; shavedHaloPixels?:number; guardedRimPixels?:number; restoredRimPixels?:number;
 edgeSupportedAnalysisPixels?:number; shadowSuppressedAnalysisPixels?:number;
 analysisWidth:number; analysisHeight:number; detectionMs:number; backgroundRemoved:number; warnings:string[]; edgeContacts?:HooverPhotoEdge[];
}
export interface HooverRobot extends HooverRegion { id:number; x:number; y:number; vx:number; vy:number; radius:number; consumed:number; mode:'bounce'|'directed'|'idle'; steps:number; redeployments:number; memoryCells:number; boundaryBounces?:number; dividerBounces?:number }
export type HooverStatus='cleaning'|'complete'|'no-background'|'no-foreground';
export interface HooverStats { status:HooverStatus; width:number; height:number; eligible:number; consumed:number; remaining:number; protectedInterior:number; retainedOpaque:number; radius:number; processingMs:number; activeMs:number; robots:HooverRobot[]; detection?:HooverDetection }
export interface HooverSnapshot { stats:HooverStats; preview:HooverRaster; dust?:Uint8Array }
export interface HooverSource { name:string; raster:HooverRaster; url:string }
export interface HooverArtifact { id:'transparent'|'centred'|'white'; label:string; width:number; height:number; blob:Blob; url:string }
export interface HooverResult { stats:HooverStats; artifacts:HooverArtifact[]; encodingMs:number }
export type HooverCommand={kind:'start';image:HooverRaster;options:HooverOptions;speed:number;animated:boolean}|{kind:'pause'}|{kind:'resume'}|{kind:'pace';speed:number;animated:boolean};
export type HooverMessage={kind:'progress';snapshot:HooverSnapshot}|{kind:'paused';stats:HooverStats}|{kind:'done';stats:HooverStats;mask:Uint8Array}|{kind:'error';message:string};

