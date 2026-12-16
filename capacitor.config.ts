import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.dginsurance.advisor',
  appName: 'DG Insurance Advisor',
  webDir: 'dist',
  server: {
    url: 'https://dginsurance.vercel.app',
    cleartext: true,
  },
};

export default config;