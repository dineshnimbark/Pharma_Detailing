import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.marvynmedia.nysuspharma',
  appName: 'Pharma Detailing',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#f7f9fb',
    webContentsDebuggingEnabled: false,
  },
};

export default config;
