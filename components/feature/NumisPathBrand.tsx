import { memo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
export const NumisPathBrand = memo(function NumisPathBrand({compact = false}: {compact?: boolean}) {
  return <View style={[s.hero, compact && s.compact]} accessibilityLabel="NumisPath. Identify, record, sell. Powered by SWISH AI.">
    <Image source={require('@/assets/images/brands/numispath.png')} style={s.mark} contentFit="contain" accessible={false}/>
    <View style={s.copy}><Text style={s.name} adjustsFontSizeToFit numberOfLines={1}>NumisPath</Text>
      <Text style={s.tag}>IDENTIFY : RECORD : SELL</Text>
      <Text style={s.sub}>Your collection. Beautifully organised.</Text>
      <Text style={s.powered}>POWERED BY SWISH AI</Text>
    </View>
  </View>;
});
const s=StyleSheet.create({
  hero:{backgroundColor:'#091425',borderColor:'#35455B',borderWidth:1,borderRadius:20,padding:16,flexDirection:'row',alignItems:'center',gap:10,minHeight:136},
  compact:{minHeight:112,padding:10},
  mark:{width:84,height:84,borderRadius:18},
  copy:{flex:1,minWidth:0,gap:5},
  name:{fontSize:29,fontWeight:'800',color:'#E5BD68',letterSpacing:0.5},
  tag:{fontSize:11,fontWeight:'700',color:'#E5BD68',letterSpacing:0.5},
  sub:{fontSize:12,color:'#DCE4EF',lineHeight:17},
  powered:{fontSize:9,fontWeight:'600',color:'#A7B6C9',letterSpacing:0.7},
});
