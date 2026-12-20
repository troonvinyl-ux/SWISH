// Private launcher presentation layer. Reuses SWISH's canonical providers and backend.
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { MaterialIcons } from '@expo/vector-icons';
import * as SplashScreen from 'expo-splash-screen';
import { AlertProvider, AuthProvider } from '@/template';
import { EbayAccountProvider } from '@/contexts/EbayAccountContext';
import { AppProvider } from '@/contexts/AppContext';
import { AppUpdatesProvider } from '@/contexts/AppUpdatesContext';
import { MembershipAdminProvider } from '@/contexts/MembershipAdminContext';
import { EdgeEvolutionProvider } from '@/contexts/EdgeEvolutionContext';

export default function MasterAdminRootLayout() {
  useFonts(MaterialIcons.font);
  useEffect(() => { void SplashScreen.hideAsync().catch(() => { /* Host may already have hidden the splash. */ }); }, []);
  return <AlertProvider><SafeAreaProvider><AuthProvider><AppProvider><EbayAccountProvider><MembershipAdminProvider><EdgeEvolutionProvider><AppUpdatesProvider>
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index"/>
      <Stack.Screen name="login"/>
      <Stack.Screen name="master-admin"/>
      <Stack.Screen name="production-control"/>
      <Stack.Screen name="master-diagnostics"/>
      <Stack.Screen name="privacy-policy"/>
    </Stack>
  </AppUpdatesProvider></EdgeEvolutionProvider></MembershipAdminProvider></EbayAccountProvider></AppProvider></AuthProvider></SafeAreaProvider></AlertProvider>;
}
