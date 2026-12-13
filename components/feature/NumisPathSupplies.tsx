import React, { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { COIN_SUPPLIES, HOLDER_WINDOW_OPTIONS, coinSupplySearchUrl } from '@/services/coinSupplies';
import type { CoinSupplyId, HolderWindow } from '@/services/coinSupplies';

const gold = '#E5BD68';
const cream = '#F7F1E4';
const muted = '#B8C5D4';
const border = '#35455B';

/** A lightweight native catalogue, not an embedded retailer or shopping cart. */
export function NumisPathSupplies() {
  const [expanded, setExpanded] = useState(false);
  const [windowMm, setWindowMm] = useState<HolderWindow | undefined>();

  async function browse(id: CoinSupplyId) {
    try {
      await Linking.openURL(coinSupplySearchUrl(id, windowMm));
    } catch {
      Alert.alert('Unable to open retailer', 'Please check your connection or try again.');
    }
  }

  return (
    <View style={styles.panel}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="NumisPath Supplies"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)}
        style={styles.header}
      >
        <MaterialIcons name="inventory-2" size={24} color={gold} />
        <View style={styles.copy}>
          <Text style={styles.title}>NumisPath Supplies</Text>
          <Text style={styles.detail}>Everything you need to organise and protect your collection.</Text>
        </View>
        <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={24} color={gold} />
      </Pressable>
      {expanded ? (
        <View style={styles.body}>
          <Text style={styles.detail}>Browse collector essentials. These are independent search links, not a NumisPath shop or supplier endorsement. Check materials, dimensions and compatibility before buying.</Text>
          {COIN_SUPPLIES.map(item => (
            <View key={item.id} style={styles.item}>
              <Text style={styles.itemTitle}>{item.title}</Text>
              <Text style={styles.detail}>{item.guidance}</Text>
              {item.id === 'flips' ? (
                <View style={styles.windowPicker}>
                  <Text style={styles.detail}>Optional: filter by holder window size (not outer holder size).</Text>
                  <View style={styles.chips}>
                    {HOLDER_WINDOW_OPTIONS.map(size => (
                      <Pressable
                        key={size}
                        accessibilityRole="button"
                        accessibilityLabel={size + ' millimetre holder window'}
                        accessibilityState={{ selected: windowMm === size }}
                        onPress={() => setWindowMm(current => current === size ? undefined : size)}
                        style={[styles.chip, windowMm === size && styles.selectedChip]}
                      >
                        <Text style={styles.chipText}>{size} mm</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={styles.detail}>Measure the coin first. Allow clearance and check the seller's sizing chart.</Text>
                </View>
              ) : null}
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={'Browse ' + item.title + ' on Amazon UK, opens externally'}
                onPress={() => { void browse(item.id); }}
                style={styles.link}
              >
                <Text style={styles.linkText}>Browse on Amazon UK</Text>
                <MaterialIcons name="open-in-new" size={16} color={gold} />
              </Pressable>
            </View>
          ))}
          <Text style={styles.detail}>No prices or stock are shown here. Purchases, payment, delivery and returns are handled by the retailer or seller. No affiliate commission is currently earned.</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: '#0C1926', borderColor: border, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12, minHeight: 64 },
  copy: { flex: 1, gap: 4 },
  title: { color: gold, fontSize: 17, fontWeight: '700' },
  detail: { color: muted, fontSize: 13, lineHeight: 19 },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  item: { borderTopWidth: 1, borderColor: border, paddingTop: 12, gap: 6 },
  itemTitle: { color: cream, fontSize: 15, fontWeight: '700' },
  windowPicker: { gap: 6, paddingVertical: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderColor: border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, minHeight: 44, justifyContent: 'center' },
  selectedChip: { borderColor: gold, backgroundColor: '#302A1B' },
  chipText: { color: cream, fontSize: 13 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  linkText: { color: gold, fontWeight: '600', fontSize: 14 },
});
