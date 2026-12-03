// Expo's Babel preset rewrites process.env references to this virtual ESM module.
// The dynamic config test needs the real Node environment, not Expo's runtime shim.
jest.mock('expo/virtual/env', () => ({ env: process.env }), { virtual: true });

const fs = require('node:fs');
const path = require('node:path');
// Tests the dynamic Expo configuration without requiring a native build.
const configureApp = require('../../app.config.js');

const BASE_CONFIG = {
  name: 'onspace-app',
  slug: 'onspace-app',
  scheme: 'onspaceapp',
  ios: { supportsTablet: true },
  android: { package: 'com.swish.inventory' },
  extra: { preserveMe: true },
};

const BUILDS = {
  coins: ['Coin Flipper', 'swish-coin-flipper', 'coinflipper', 'com.swish.coinflipper'],
  motocross: ['Flipper MX', 'swish-flipper-mx', 'flippermx', 'com.swish.flippermx'],
  bicycles: ['Bike Flipper', 'swish-bike-flipper', 'bikeflipper', 'com.swish.bikeflipper'],
  clothing: ['Threads Flip', 'swish-threads-flip', 'threadsflip', 'com.swish.threadsflip'],
  surplus_flip: ['Surplus Flip', 'swish-surplus-flip', 'surplusflip', 'com.swish.surplusflip'],
};

describe('Branded Expo build configuration', () => {
  const originalNiche = process.env.SWISH_NICHE;
  const originalMasterAdmin = process.env.SWISH_MASTER_ADMIN;
  const originalExpoProjectId = process.env.EXPO_PROJECT_ID;
  const originalEasProjectId = process.env.EAS_PROJECT_ID;
  const originalOtaPublish = process.env.SWISH_OTA_PUBLISH;
  const originalReleaseChannel = process.env.SWISH_RELEASE_CHANNEL;
  const originalPublicBackendUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const originalPublicBackendKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  afterEach(() => {
    if (originalMasterAdmin === undefined) delete process.env.SWISH_MASTER_ADMIN;
    else process.env.SWISH_MASTER_ADMIN = originalMasterAdmin;
    if (originalNiche === undefined) delete process.env.SWISH_NICHE;
    else process.env.SWISH_NICHE = originalNiche;

    if (originalExpoProjectId === undefined) delete process.env.EXPO_PROJECT_ID;
    else process.env.EXPO_PROJECT_ID = originalExpoProjectId;

    if (originalEasProjectId === undefined) delete process.env.EAS_PROJECT_ID;
    else process.env.EAS_PROJECT_ID = originalEasProjectId;

    if (originalOtaPublish === undefined) delete process.env.SWISH_OTA_PUBLISH;
    else process.env.SWISH_OTA_PUBLISH = originalOtaPublish;

    if (originalReleaseChannel === undefined) delete process.env.SWISH_RELEASE_CHANNEL;
    else process.env.SWISH_RELEASE_CHANNEL = originalReleaseChannel;

    if (originalPublicBackendUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_URL = originalPublicBackendUrl;
    if (originalPublicBackendKey === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = originalPublicBackendKey;
  });

  test('uses the unified SWISH identity when no branded profile is selected', () => {
    delete process.env.SWISH_NICHE;
    delete process.env.SWISH_MASTER_ADMIN;
    // This base-case assertion intentionally removes deployment configuration:
    // public backend settings are expected to be injected in actual release builds.
    delete process.env.EXPO_PROJECT_ID;
    delete process.env.EAS_PROJECT_ID;
    delete process.env.SWISH_OTA_PUBLISH;
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    expect(configureApp({ config: BASE_CONFIG })).toMatchObject({ name: 'SWISHFlip', slug: 'onspace-app', scheme: 'onspaceapp', android: { package: 'com.swish.inventory' }, extra: { preserveMe: true, swishUnifiedBuild: true } });
  });

  test.each(Object.entries(BUILDS))(
    '%s has its own name, slug, deep link, and package ID',
    (nicheId, expected) => {
      delete process.env.SWISH_MASTER_ADMIN;
      // This assertion covers native branded build identity. OTA publishing
      // deliberately reuses the shared EAS project slug and is tested separately.
      delete process.env.SWISH_OTA_PUBLISH;
      process.env.SWISH_NICHE = nicheId;
      const config = configureApp({ config: BASE_CONFIG });
      expect(config.name).toBe(expected[0]);
      expect(config.slug).toBe(expected[1]);
      expect(config.scheme).toBe(expected[2]);
      expect(config.android.package).toBe(expected[3]);
      expect(config.ios.bundleIdentifier).toBe(expected[3]);
      expect(config.extra.swishNicheId).toBe(nicheId);
      expect(config.extra.swishAppScheme).toBe(expected[2]);
      expect(config.extra.preserveMe).toBe(true);
    },
  );

  test('keeps testing niche APKs off production OTA channels and invalidates legacy cached updates', () => {
    process.env.SWISH_NICHE = 'coins';
    process.env.EXPO_PROJECT_ID = '00000000-0000-0000-0000-000000000000';
    process.env.SWISH_RELEASE_CHANNEL = 'preview-unified';
    const preview = configureApp({ config: BASE_CONFIG });
    expect(preview.updates.requestHeaders['expo-channel-name']).toBe('preview-coins');
    expect(preview.runtimeVersion).toMatch(/-coins-isolated-api36-v2$/);
    expect(preview.extra.swishReleaseChannel).toBe('preview-coins');

    process.env.SWISH_RELEASE_CHANNEL = 'production-unified';
    const production = configureApp({ config: BASE_CONFIG });
    expect(production.updates.requestHeaders['expo-channel-name']).toBe('production-coins');
    expect(production.runtimeVersion).toBe(preview.runtimeVersion);
  });

  test('keeps Master Admin on the unified native identity without a niche lock', () => {
    delete process.env.SWISH_NICHE;
    // This is a native identity test, not an OTA config test. OTA jobs set this
    // globally, so clear it to assert the installed app's branded slug.
    delete process.env.SWISH_OTA_PUBLISH;
    process.env.SWISH_MASTER_ADMIN = '1';
    const config = configureApp({ config: BASE_CONFIG });
    expect(config.name).toBe('SWISHFlip');
    expect(config.slug).toBe('onspace-app');
    expect(config.scheme).toBe('onspaceapp');
    expect(config.android.package).toBe('com.swish.inventory');
    // Unified builds retain the host app's existing iOS identity.  The test
    // fixture intentionally has no bundleIdentifier, so assert that its
    // non-identity iOS configuration survives rather than inventing one.
    expect(config.ios).toMatchObject({ supportsTablet: true });
    expect(config.extra.swishUnifiedBuild).toBe(true);
    expect(config.extra.swishReleaseChannel).toBe('preview-unified');
  });

  test('rejects combining Master Admin identity with a niche lock', () => {
    process.env.SWISH_NICHE = 'coins';
    process.env.SWISH_MASTER_ADMIN = '1';
    expect(() => configureApp({ config: BASE_CONFIG })).toThrow(/cannot be combined/);
  });

  test('rejects an unsupported branded build ID', () => {
    delete process.env.SWISH_MASTER_ADMIN;
    process.env.SWISH_NICHE = 'unregistered_product';
    expect(() => configureApp({ config: BASE_CONFIG })).toThrow(/Unsupported SWISH_NICHE/);
  });

  test('test-only changes do not trigger a branded APK build', () => {
    const workflow = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows/build-niche-apk.yml'), 'utf8');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toContain('  push:');
    expect(workflow).not.toContain('branches: [main]');
  });
});
