import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.argonite14.sona',
  appName: 'Sona',
  webDir: 'dist',
  android: {
    backgroundColor: '#0f1117',
  },
  ios: {
    backgroundColor: '#0f1117',
    contentInset: 'never',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
