import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { SwishFlipBrand } from '@/components/ui/SwishFlipBrand';
import { getNicheHeaderArtwork } from '@/constants/nicheHeaderArtwork';
import { Colors, Radius, Shadow, Spacing, Typography } from '@/constants/theme';

/**
 * The isolated Coin APK deliberately has a product home instead of the generic
 * module dashboard. The actions only open existing shared routes: Quick List
 * retains the scanner/eBay flow, while Coin AI Studio retains the existing
 * obverse, reverse and collector-packet evidence flow.
 */
export function CoinFlipperHome() {
  const router = useRouter();
  const artwork = getNicheHeaderArtwork('coins');
  const openQuickList = () => router.push('/(tabs)/scan' as any);
  const openCoinStudio = () => router.push('/capture' as any);

  return (
    <SafeAreaView edges={['top']} style={styles.screen} testID="coin-flipper-home">
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.brandBar}>
          <SwishFlipBrand descriptor />
          <Text style={styles.workspace}>SPECIALIST WORKSPACE</Text>
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quick List: scan a coin"
            onPress={openQuickList}
            style={({ pressed }) => [styles.quickCard, pressed && styles.pressed]}
          >
            <View style={styles.quickIcon}><MaterialIcons name="photo-camera" size={28} color={Colors.background} /></View>
            <View style={styles.actionCopy}>
              <Text style={styles.quickTitle}>Quick List · Scan Coin</Text>
              <Text style={styles.quickDetail}>Obverse, reverse & note → private eBay draft</Text>
            </View>
            <MaterialIcons name="arrow-forward" size={28} color={Colors.background} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan a coin with its collector envelope"
            onPress={openCoinStudio}
            style={({ pressed }) => [styles.envelopeCard, pressed && styles.pressed]}
          >
            <View style={styles.envelopeIcon}><MaterialIcons name="layers" size={28} color={Colors.primary} /></View>
            <View style={styles.actionCopy}>
              <Text style={styles.envelopeTitle}>Scan Coin · Collector’s Envelope</Text>
              <Text style={styles.envelopeDetail}>Capture the holder with the same coin · save one item</Text>
            </View>
            <MaterialIcons name="arrow-forward" size={28} color={Colors.primary} />
          </Pressable>
        </View>

        <View style={styles.workspaceHeading}>
          <MaterialIcons name="toll" size={34} color={Colors.primary} />
          <View>
            <Text style={styles.eyebrow}>SWISH / SPECIALIST WORKSPACE</Text>
            <Text style={styles.title}>COIN FLIPPER</Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Coin AI Studio"
          onPress={openCoinStudio}
          style={({ pressed }) => [styles.hero, pressed && styles.pressed]}
        >
          {artwork ? <Image source={artwork} contentFit="cover" transition={200} style={StyleSheet.absoluteFill} /> : null}
          <LinearGradient colors={[Colors.overlay20, Colors.overlay20, Colors.background]} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
          <View style={styles.heroCopy}>
            <View style={styles.studioBadge}><MaterialIcons name="photo-camera" size={18} color={Colors.background} /><Text style={styles.studioText}>COIN AI STUDIO</Text></View>
            <Text style={styles.heroTitle}>Small details. Remarkable discoveries.</Text>
            <Text style={styles.heroDetail}>Coins · Banknotes · Silver · Numismatics</Text>
          </View>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  content: { paddingBottom: Spacing.xxl, gap: Spacing.base },
  brandBar: { minHeight: 78, paddingHorizontal: Spacing.base, paddingVertical: Spacing.sm, gap: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.surfaceBorder },
  workspace: { color: Colors.textTertiary, fontSize: Typography.size.xs, fontWeight: Typography.weight.bold, letterSpacing: 1.5 },
  actions: { gap: Spacing.sm, paddingHorizontal: Spacing.base, paddingTop: Spacing.base },
  quickCard: { minHeight: 126, flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.base, borderRadius: Radius.xl, backgroundColor: Colors.primary, ...Shadow.md },
  quickIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, backgroundColor: 'rgba(7,28,38,0.16)' },
  actionCopy: { flex: 1, gap: Spacing.xs },
  quickTitle: { color: Colors.background, fontSize: Typography.size.lg, fontWeight: Typography.weight.bold, includeFontPadding: false },
  quickDetail: { color: Colors.background, fontSize: Typography.size.base, lineHeight: Typography.size.base * Typography.lineHeight.relaxed, includeFontPadding: false },
  envelopeCard: { minHeight: 132, flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.base, borderRadius: Radius.xl, borderWidth: 1.5, borderColor: Colors.primary, backgroundColor: Colors.surface },
  envelopeIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, backgroundColor: Colors.primaryDim },
  envelopeTitle: { color: Colors.primary, fontSize: Typography.size.lg, fontWeight: Typography.weight.bold, includeFontPadding: false },
  envelopeDetail: { color: Colors.textSecondary, fontSize: Typography.size.base, lineHeight: Typography.size.base * Typography.lineHeight.relaxed, includeFontPadding: false },
  workspaceHeading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.base, paddingTop: Spacing.base },
  eyebrow: { color: Colors.primary, fontSize: Typography.size.sm, fontWeight: Typography.weight.bold, letterSpacing: 1.1, includeFontPadding: false },
  title: { color: Colors.textPrimary, fontSize: Typography.size.xxl, fontWeight: Typography.weight.bold, letterSpacing: 0.6, includeFontPadding: false },
  hero: { height: 310, marginHorizontal: Spacing.base, overflow: 'hidden', justifyContent: 'flex-end', borderWidth: 1, borderColor: Colors.primary, borderRadius: Radius.xl, backgroundColor: Colors.surface, ...Shadow.md },
  heroCopy: { gap: Spacing.sm, padding: Spacing.base },
  studioBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, borderRadius: Radius.pill, backgroundColor: Colors.primary },
  studioText: { color: Colors.background, fontSize: Typography.size.xs, fontWeight: Typography.weight.bold, letterSpacing: 1 },
  heroTitle: { color: Colors.textPrimary, fontSize: Typography.size.xxl, lineHeight: Typography.size.xxl * Typography.lineHeight.tight, fontWeight: Typography.weight.bold, maxWidth: 390, includeFontPadding: false },
  heroDetail: { color: Colors.primary, fontSize: Typography.size.base, fontWeight: Typography.weight.medium, includeFontPadding: false },
  pressed: { opacity: 0.78, transform: [{ scale: 0.992 }] },
});
