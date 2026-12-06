import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cloud.squadhub.mobile',
  appName: 'SquadHub',
  webDir: 'dist',
  server: { androidScheme: 'https' },
};

export default config;
