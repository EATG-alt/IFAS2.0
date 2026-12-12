import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "org.ifas.field",
  appName: "IFAS",
  webDir: "dist",
  android: {
    // The QNX field API currently uses HTTP on an isolated rover network.
    allowMixedContent: true
  }
};

export default config;
