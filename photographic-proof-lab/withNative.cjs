const {withGradleProperties, withPodfileProperties} = require('expo/config-plugins');
module.exports = config => {
  config = withGradleProperties(config, mod => {
    mod.modResults = mod.modResults.filter(p => !(p.type === 'property' && p.key === 'android.minSdkVersion'));
    mod.modResults.push({type:'property',key:'android.minSdkVersion',value:'24'});
    return mod;
  });
  return withPodfileProperties(config, mod => {
    mod.modResults['ios.deploymentTarget']='17.0'; return mod;
  });
};
