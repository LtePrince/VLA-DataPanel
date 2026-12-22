import { expect, test, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import { armApi, type ArmSide } from "../src/lib/api/routes";

test.use({ baseURL: "http://127.0.0.1:3213", timezoneId: "UTC" });

const requests: string[] = [];
let mode: "normal" | "offline" | "partial" | "mismatch" | "parametersOffline" =
  "normal";
const mock = createServer((req, res) => {
  requests.push(`${req.method} ${req.url}`);
  const side: ArmSide = req.url?.startsWith("/api/arms/left/")
    ? "left"
    : "right";
  const left = side === "left";
  res.setHeader("Content-Type", "application/json");
  if (req.url === armApi.parameters(side)) {
    if (mode === "parametersOffline") {
      res.writeHead(503).end(JSON.stringify({ detail: "电机参数无反馈" }));
      return;
    }
    res.end(
      JSON.stringify({
        side,
        channel: `can_nero_${side}`,
        timestamp: Date.UTC(2026, 0, 1, left ? 12 : 13, 34, 56) / 1000,
        joints: Array.from({ length: 7 }, (_, i) => ({
          index: i + 1,
          max_angle_deg: (left ? 82 : 72) + i,
          min_angle_deg: -78,
          max_velocity_rad_s: 2.34,
          max_acceleration_rad_s2: 3.45,
          collision_level: i === 6 ? null : 2,
        })),
        flange: {
          linear_velocity_m_s: 0.9,
          angular_velocity_rad_s: 0.7,
          linear_acceleration_m_s2: 1.3,
          angular_acceleration_rad_s2: 3.2,
        },
      }),
    );
    return;
  }
  if (mode === "offline") {
    res.writeHead(503).end(JSON.stringify({ detail: "CAN 无反馈" }));
    return;
  }
  res.end(
    JSON.stringify({
      side: mode === "mismatch" ? "right" : side,
      channel: `can_nero_${side}`,
      timestamp: Date.now() / 1000,
      age_ms: 2.1,
      arm_status: "NORMAL",
      control_mode: "CAN_CTRL",
      mode_feedback: left ? "MOVE_J" : "MOVE_MIT",
      motion_status: "REACH_TARGET_POS_SUCCESSFULLY",
      teach_status: "DISABLED",
      error_code: 0,
      lock_held: left ? true : null,
      lock_pid: left ? 11032 : null,
      position_m: left ? [-0.125, -0.055112, 0.467377] : null,
      orientation_rad: left ? [-Math.PI / 3, 0, Math.PI / 4] : null,
      joints: Array.from({ length: mode === "partial" ? 6 : 7 }, (_, i) => ({
        index: i + 1,
        position_rad: ((left ? 1 : -1) * Math.PI) / 2 + i / 100,
        velocity_rad_s: left ? Math.PI / 4 : null,
        torque_nm: left ? 0.12 : null,
        enabled: left ? i !== 3 : null,
        bus_voltage_v: left ? 24.2 : null,
        driver_temp_c: left ? 43 : null,
        motor_temp_c: left ? 35 : null,
        bus_current_ma: left ? 0 : null,
        motor_current_ma: left ? -501 : null,
        flags: left
          ? {
              voltage_low: false,
              motor_overheat: false,
              overcurrent: i === 1,
              driver_overheat: false,
              collision: i === 0,
              driver_error: i === 2,
              stall: i === 3,
            }
          : null,
      })),
    }),
  );
});

test.beforeAll(async () => {
  await once(mock.listen(3214, "127.0.0.1"), "listening");
});
test.beforeEach(() => {
  requests.length = 0;
  mode = "normal";
});
test.afterAll(() => {
  mock.close();
});

async function expandDetails(page: Page) {
  const summary = page.locator("summary").filter({ hasText: "关节与电机" });
  await expect(summary).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  await expect(page.getByRole("tab", { name: "电机状态" })).toBeHidden();
  await summary.click();
  await expect(page.getByRole("table")).toBeVisible();
  return summary;
}

test("关节查询仅允许左右臂同源 GET，禁止参数与缓存", async ({ request }) => {
  const path = armApi.joints("left");
  expect((await request.get("/api/arms/other/joints")).status()).toBe(400);
  expect((await request.get(path + "?cmd=hold")).status()).toBe(400);
  expect((await request.post(path)).status()).toBe(405);
  expect((await request.head(path)).status()).toBe(405);
  expect(
    (
      await request.get(path, { headers: { Origin: "https://example.org" } })
    ).status(),
  ).toBe(403);
  const response = await request.get(path);
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(requests).toEqual(["GET /api/arms/left/joints"]);
});

test("电机参数查询只转发指定机械臂的同源 POST", async ({
  request,
  baseURL,
}) => {
  const path = armApi.parameters("left");
  const headers = { Origin: baseURL! };
  expect((await request.get(path)).status()).toBe(405);
  expect((await request.post(path)).status()).toBe(403);
  expect(
    (
      await request.post(path, { headers, data: { channel: "can_nero_right" } })
    ).status(),
  ).toBe(400);
  expect(
    (await request.post("/api/arms/other/parameters", { headers })).status(),
  ).toBe(400);
  expect((await request.post(path + "?cmd=hold", { headers })).status()).toBe(
    400,
  );
  expect(
    (
      await request.post(path, { headers: { Origin: "https://example.org" } })
    ).status(),
  ).toBe(403);
  const response = await request.post(path, { headers });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(requests).toEqual(["POST /api/arms/left/parameters"]);
});

test("电机状态只手动读取，按臂保留最后成功时间和读数", async ({ page }) => {
  const calls = () => requests.filter((call) => call.endsWith("/parameters"));
  const main = page.getByRole("main");
  const motors = main.getByRole("tab", { name: "电机状态" });
  const limits = main.getByRole("table", { name: "关节限制" });
  const row = (name: RegExp) =>
    limits.getByRole("row", { name }).getByRole("cell");
  const maximums = row(/最大角度/);
  const refresh = main.getByRole("button", { name: "刷新", exact: true });
  await page.goto("/");
  await expandDetails(page);
  await motors.click();
  await expect(main).not.toContainText("参考值");
  await expect(main).toContainText(/最后更新\s*—/);
  await expect(maximums).toHaveText(Array(7).fill("—"));
  const count = requests.length;
  await expect.poll(() => requests.length).toBeGreaterThan(count + 1);
  await expect(limits).toBeVisible();
  expect(calls()).toEqual([]);

  await refresh.click();
  await expect(main).toContainText(/最后更新\s*12:34:56/);
  await expect(maximums).toHaveText([
    "82.0",
    "83.0",
    "84.0",
    "85.0",
    "86.0",
    "87.0",
    "88.0",
  ]);
  await expect(row(/最小角度/).first()).toHaveText("-78.0");
  await expect(row(/最大速度/).first()).toHaveText("2.34");
  await expect(row(/最大加速度/).first()).toHaveText("3.45");
  await expect(row(/碰撞等级/)).toHaveText(["2", "2", "2", "2", "2", "2", "—"]);
  await expect(main.getByRole("tabpanel")).toContainText(/0\.90*\s*m\/s/);
  expect(calls()).toEqual(["POST /api/arms/left/parameters"]);

  await main.getByRole("button", { name: "右臂（主臂）", exact: true }).click();
  await expect(main).toContainText("can_nero_right");
  await expect(limits).toBeVisible();
  await expect(main).toContainText(/最后更新\s*—/);
  await expect(maximums).toHaveText(Array(7).fill("—"));
  expect(calls()).toHaveLength(1);
  await refresh.click();
  await expect(main).toContainText(/最后更新\s*13:34:56/);
  await expect(maximums.first()).toHaveText("72.0");

  await main.getByRole("button", { name: "左臂（从臂）", exact: true }).click();
  await expect(main).toContainText("can_nero_left");
  await expect(limits).toBeVisible();
  await expect(main).toContainText(/最后更新\s*12:34:56/);
  await expect(maximums.first()).toHaveText("82.0");
  mode = "parametersOffline";
  await refresh.click();
  await expect(main).toContainText("电机参数无反馈");
  await expect(main).toContainText(/最后更新\s*12:34:56/);
  await expect(maximums.first()).toHaveText("82.0");
  await expect(refresh).toBeEnabled();
  expect(calls()).toEqual([
    "POST /api/arms/left/parameters",
    "POST /api/arms/right/parameters",
    "POST /api/arms/left/parameters",
  ]);
});

test("实测按当前侧轮询，切臂清空，断线重试，缺失字段不填零", async ({
  page,
}) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const table = page.getByRole("table");
  const pose = page.getByRole("region", { name: "位置姿态" });
  const scene = page.getByRole("region", { name: "机械臂三维视图" });
  await expect(page.getByRole("button", { name: "实时只读" })).toBeVisible();
  await expect(main).toContainText("NERO · 左臂（从臂）");
  await expect(main).not.toContainText(/NERO-01|固件|夹爪/);
  await expect(scene).toBeVisible();
  for (const value of [
    "-125.000",
    "-55.112",
    "467.377",
    "-60.000",
    "0.000",
    "45.000",
  ]) {
    await expect(pose).toContainText(value);
  }
  const summary = await expandDetails(page);
  await expect(table.getByRole("row")).toHaveCount(11);
  await expect(table).not.toContainText(
    /驱动温度|电机温度|总线电流|电机电流|过流|碰撞保护|堵转保护/,
  );
  await expect(
    table.getByRole("row", { name: /驱动过温|电机过温/ }),
  ).toHaveCount(2);
  const j1 = table.locator("td:first-of-type");
  await expect(j1).toHaveText([
    "90.00",
    "45.00",
    "0.12",
    "24.2",
    "开",
    "否",
    "否",
    "否",
    "否",
  ]);
  await expect(
    table.getByRole("row", { name: /驱动故障/ }).getByRole("cell"),
  ).toHaveText(["否", "否", "是", "否", "否", "否", "否"]);
  await expect(main).toContainText("PID 11032");
  await expect(main).toContainText("MOVE_J");
  await summary.click();
  const count = requests.length;
  await expect.poll(() => requests.length).toBeGreaterThan(count + 1);
  await expect(table).toBeHidden();
  await summary.click();
  await expect(table).toBeVisible();
  expect(new Set(requests)).toEqual(new Set(["GET /api/arms/left/joints"]));
  mode = "offline";
  await page.getByRole("button", { name: "右臂（主臂）", exact: true }).click();
  await expect(main).toContainText("NERO · 右臂（主臂）");
  await expect(main).toContainText("CAN 无反馈");
  await expect(main).not.toContainText(
    /MOVE_J|90\.00|NERO-02|can_nero_left|PID|467\.377/,
  );
  await expect(table).toHaveCount(0);
  mode = "normal";
  await expect(main).toContainText("can_nero_right");
  await expect(table).toBeVisible();
  await expect(j1).toHaveText(["-90.00", ...Array(8).fill("—")]);
  await expect(main.locator('dt:has-text("控制锁") + dd')).toHaveText("—");
  await expect(pose).toContainText("—");
  await expect(pose).not.toContainText(/467\.377|0\.000/);
  await expect(main).toContainText("MOVE_MIT");
  await page.getByRole("link", { name: "设置" }).click();
  await expect(page.getByRole("button", { name: "演示模式" })).toBeVisible();
  await page.getByRole("button", { name: "弧度 (rad)" }).click();
  await page.getByRole("button", { name: "米 (m)", exact: true }).click();
  await page.getByRole("link", { name: "机械臂状态" }).click();
  await expandDetails(page);
  await expect(table).toContainText("1.571");
  await expect(pose).toContainText("-0.125");
  await expect(pose).toContainText("-1.047");
  await expect(pose).toContainText("rad");
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(scene).toBeVisible();
    await expect(pose).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});

test("拒收不完整和错侧的反馈，标签页隐藏暂停，恢复再读", async ({ page }) => {
  await page.goto("/");
  const table = page.getByRole("table");
  await expandDetails(page);
  for (const value of ["partial", "mismatch"] as const) {
    mode = value;
    await expect(page.getByText(/反馈不完整/)).toBeVisible();
    await expect(table).toHaveCount(0);
    mode = "normal";
    await expect(table).toBeVisible();
  }
  const hidden = async (value: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { value, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, value);
  await hidden(true);
  await expect(table).toHaveCount(0);
  const count = requests.length;
  await page.waitForTimeout(550);
  expect(requests).toHaveLength(count);
  await hidden(false);
  await expect(table).toBeVisible();
});
