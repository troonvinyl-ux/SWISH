// Phase 1 only: independent identity, no production backend or OTA configuration.
module.exports = function photographicProofConfig(config) {
  if (process.env.SWISH_COIN_POC !== '1') throw Error('Photographic proof requires explicit build flag');
  if (['SWISH_OTA_PUBLISH','SWISH_MASTER_ADMIN','SWISH_TEST_LAB'].some(key=>process.env[key]==='1') || process.env.SWISH_NICHE) throw Error('Photographic proof cannot be combined with production or other build flavours');
  const icon='./assets/brand/swishflip-app-icon-v1.png'; // authoritative existing GitHub asset
  return { name:'NumisPath Photo Proof',slug:'numispath-photo-proof',version:'0.1.0',orientation:'portrait',icon,scheme:'numispath-photo-proof',userInterfaceStyle:'dark',newArchEnabled:false,
    android:{package:'com.swish.inventory.photoproof',versionCode:1,adaptiveIcon:{foregroundImage:icon,backgroundColor:'#071C26'}},
    ios:{bundleIdentifier:'com.swish.inventory.photoproof',supportsTablet:true,buildNumber:'1'},
    plugins:[['expo-router',{root:'photographic-proof-app'}],['expo-splash-screen',{image:icon,imageWidth:160,resizeMode:'contain',backgroundColor:'#071C26'}],'./photographic-proof/withProofNative'],
    runtimeVersion:{policy:'fingerprint'},updates:{enabled:false,checkAutomatically:'NEVER',useEmbeddedUpdate:true},
    extra:{numisPhotographicProof:true,phase:1,commercialApproval:false,productionIntegration:false,sourceSha:process.env.GITHUB_SHA||'local-unverified'} };
};
