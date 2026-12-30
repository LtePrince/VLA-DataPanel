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
  webServer: [
    [3210, 0],
    [3213, 3214],
    [3216, 3215],
    [3217, 3218],
    [3219, 3220],
    [3221, 3211],
  ].map(([port, upstream]) => ({
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: {
      DATACENTER_BACKEND_URL: upstream ? `http://127.0.0.1:${upstream}` : "",
      MANAGER_BACKEND_URL: "http://127.0.0.1:3212",
      CALIBRATION_DEMO_URL: "",
    },
  })),
});
