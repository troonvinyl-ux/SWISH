import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import { Colors, Spacing, Radius } from '@/constants/theme';
import { collectionCoins, coinTitle, coinReference, coinLocation, coinLabelHtml, supplyPlan, MAX_LABEL_BATCH, findCoinByLabel } from '@/services/coinCollectionTools';
import type { CollectionCoin } from '@/services/coinCollectionTools';
import { coinSupplySearchUrl } from '@/services/coinSupplies';
import type { HolderWindow } from '@/services/coinSupplies';
import { SharedBarcodeScanner } from './SharedBarcodeScanner';

export function NumisPathCollectionTools({ items, onOpenItem }: { items: readonly CollectionCoin[]; onOpenItem: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [unassigned, setUnassigned] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [printing, setPrinting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const printLock = useRef(false);
  const coins = useMemo(() => collectionCoins(items), [items]);
  const visible = useMemo(() => coins.filter(coin =>
    (!unassigned || !coinLocation(coin)) &&
    (coinTitle(coin) + ' ' + coinReference(coin) + ' ' + coinLocation(coin)).toLowerCase().includes(search.trim().toLowerCase())
  ), [coins, search, unassigned]);
  const chosen = useMemo(() => coins.filter(coin => selected.has(coin.id)), [coins, selected]);
  const plan = useMemo(() => supplyPlan(chosen), [chosen]);
  const missing = coins.filter(coin => !coinLocation(coin)).length;
  const close = () => { setOpen(false); setSelected(new Set()); setSearch(''); setUnassigned(false); };
  function toggle(id: string) {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_LABEL_BATCH) next.add(id);
      return next;
    });
  }
  async function print(withQr = true) {
    if (printLock.current || !chosen.length || Platform.OS === 'web') return;
    printLock.current = true; setPrinting(true);
    try {
      const matrices = withQr ? (await import('@/services/coinLabelQr')).buildCoinLabelMatrices(chosen) : undefined;
      if (!mounted.current) return;
      await Print.printAsync({ html: coinLabelHtml(chosen, matrices), width: 595, height: 842 });
    } catch {
      if (mounted.current) Alert.alert('Print not completed', 'Check printer availability, or try plain labels. Your collection is unchanged.');
    } finally { printLock.current = false; if (mounted.current) setPrinting(false); }
  }
  async function browse(size: HolderWindow) {
    try { await Linking.openURL(coinSupplySearchUrl('flips', size)); }
    catch { Alert.alert('Unable to open retailer', 'Check your connection and try again.'); }
  }
  function acceptLabel(value: string) {
    if (!mounted.current) return;
    setScanning(false);
    const coin = findCoinByLabel(coins, value);
    if (!coin) { Alert.alert('Label not found', 'This is not a NumisPath label for an available coin in your current collection. Refresh inventory or check the printed reference.'); return; }
    close(); onOpenItem(coin.id);
  }
  return <>
    <View style={styles.entryRow}><Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={[styles.entry, styles.flex]}>
      <MaterialIcons name="folder-open" size={23} color={Colors.primary}/>
      <View style={styles.flex}><Text style={styles.title}>Organise &amp; print labels</Text><Text style={styles.detail}>{coins.length} coin records · {missing} without storage location</Text></View>
      <MaterialIcons name="chevron-right" size={22} color={Colors.primary}/>
    </Pressable><Pressable accessibilityRole="button" accessibilityLabel="Scan a NumisPath QR label" onPress={() => setScanning(true)} style={styles.scanButton}><MaterialIcons name="qr-code-scanner" size={25} color={Colors.primary}/><Text style={styles.link}>Scan label</Text></Pressable></View>
    {scanning ? <SharedBarcodeScanner title="Scan NumisPath label" onValue={acceptLabel} onClose={() => setScanning(false)}/> : null}
    <Modal visible={open && !scanning} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}><View style={styles.flex}><Text style={styles.title}>NumisPath · My collection</Text><Text style={styles.detail}>Find, organise and label your existing coins.</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Close collection tools" onPress={close} style={styles.button}><MaterialIcons name="close" size={24} color={Colors.textPrimary}/></Pressable></View>
        <TextInput accessibilityLabel="Find by coin, reference or storage location" placeholder="Search coin, folder, pocket or box" placeholderTextColor={Colors.textTertiary} value={search} onChangeText={setSearch} style={styles.input}/>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityState={{selected: unassigned}} onPress={() => setUnassigned(value => !value)} style={styles.button}><Text style={styles.link}>{unassigned ? 'Show all locations' : 'Unassigned only'}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => setSelected(new Set(visible.slice(0, MAX_LABEL_BATCH).map(coin => coin.id)))} style={styles.button}><Text style={styles.link}>Select {Math.min(visible.length, MAX_LABEL_BATCH)} shown</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => setSelected(new Set())} style={styles.button}><Text style={styles.link}>Clear</Text></Pressable>
        </View>
        <Text style={styles.detail}>{chosen.length} selected · maximum {MAX_LABEL_BATCH} per print batch. Sold and non-coin records excluded.</Text>
        <FlatList style={styles.flex} data={visible} keyExtractor={coin => coin.id} keyboardShouldPersistTaps="handled" ListEmptyComponent={<Text style={styles.detail}>No matching coin records.</Text>} renderItem={({item}) => {
          const checked = selected.has(item.id);
          return <View style={styles.row}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{checked, disabled: !checked && selected.size >= MAX_LABEL_BATCH}} accessibilityLabel={'Select ' + coinTitle(item)} disabled={!checked && selected.size >= MAX_LABEL_BATCH} onPress={() => toggle(item.id)} style={styles.button}><MaterialIcons name={checked ? 'check-box' : 'check-box-outline-blank'} size={24} color={Colors.primary}/></Pressable>
            <View style={styles.flex}><Text style={styles.title} numberOfLines={2}>{coinTitle(item)}</Text><Text style={styles.detail}>{coinReference(item)}</Text><Text style={styles.detail}>{coinLocation(item) || 'Location not assigned'}</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel={'Edit storage for ' + coinTitle(item)} onPress={() => { close(); onOpenItem(item.id); }} style={styles.button}><Text style={styles.link}>Open</Text></Pressable>
          </View>;
        }}/>
        <View style={styles.footer}>
          {chosen.length > 0 ? <View style={styles.plan}>
            <Text style={styles.title}>Supplies for selected records</Text>
            <Text style={styles.detail}>{plan.labels} labels · one per record. Holder suggestions use recorded diameter plus 2 mm clearance; verify actual size, thickness and materials.</Text>
            <View style={styles.actions}>{plan.holders.map(holder => <Pressable key={holder.size} accessibilityRole="link" accessibilityLabel={'Browse ' + holder.size + ' mm holders on Amazon UK'} onPress={() => { void browse(holder.size); }} style={styles.button}><Text style={styles.link}>{holder.count} × {holder.size} mm ↗</Text></Pressable>)}</View>
            {plan.manual ? <Text style={styles.detail}>{plan.manual} records need manual holder sizing (missing/large diameter or multiple coins).</Text> : null}
          </View> : null}
          <Text style={styles.detail}>A4 cut-out labels, nominal 50 × 50 mm. Print at actual size and test on plain paper. QR codes contain only the coin record ID. No prices or private notes.</Text>
          <Pressable accessibilityRole="button" disabled={!chosen.length || printing || Platform.OS === 'web'} onPress={() => { void print(); }} style={[styles.print, (!chosen.length || printing || Platform.OS === 'web') && {opacity: 0.5}]}><Text style={styles.printText}>{Platform.OS === 'web' ? 'Label printing available in mobile app' : printing ? 'Opening print dialog…' : 'Print ' + chosen.length + ' QR labels'}</Text></Pressable>
          {Platform.OS !== 'web' ? <Pressable accessibilityRole="button" disabled={!chosen.length || printing} onPress={() => { void print(false); }} style={styles.button}><Text style={styles.link}>Print plain labels instead</Text></Pressable> : null}
        </View>
      </SafeAreaView>
    </Modal>
  </>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background, padding: Spacing.base, gap: 8 },
  flex: { flex: 1 },
  entryRow: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: Colors.surface },
  scanButton: { minWidth: 84, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 6, borderLeftWidth: 1, borderColor: Colors.surfaceBorder },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Spacing.base, paddingVertical: 10, backgroundColor: Colors.surface, borderBottomWidth: 1, borderColor: Colors.surfaceBorder },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: Colors.textPrimary, fontWeight: '700', fontSize: 15 },
  detail: { color: Colors.textSecondary, fontSize: 12, lineHeight: 17 },
  link: { color: Colors.primary, fontSize: 13, fontWeight: '600' },
  button: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  input: { minHeight: 44, borderWidth: 1, borderColor: Colors.surfaceBorder, borderRadius: Radius.md, color: Colors.textPrimary, paddingHorizontal: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, borderBottomWidth: 1, borderColor: Colors.surfaceBorder, paddingVertical: 8 },
  footer: { gap: 8, borderTopWidth: 1, borderColor: Colors.surfaceBorder, paddingTop: 8 },
  plan: { gap: 4 },
  print: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, backgroundColor: Colors.primary },
  printText: { color: Colors.textInverse, fontWeight: '700' },
});
