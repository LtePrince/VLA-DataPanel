import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3210";
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  use: {
    baseURL,
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3210",
    url: baseURL,
    reuseExistingServer: false,
    env: {
      COLLECTOR_BACKEND_URL: "http://127.0.0.1:3211",
      MANAGER_BACKEND_URL: "http://127.0.0.1:3212",
    },
  },
});
