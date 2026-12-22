import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import { armApi, type ArmSide } from "../src/lib/api/routes";

test.use({ baseURL: "http://127.0.0.1:3213" });

const requests: string[] = [];
let mode: "normal" | "offline" | "partial" | "mismatch" = "normal";
const mock = createServer((req, res) => {
  requests.push(`${req.method} ${req.url}`);
  const side: ArmSide = req.url === armApi.joints("left") ? "left" : "right";
  const left = side === "left";
  res.setHeader("Content-Type", "application/json");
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
  await expect(table.getByRole("row")).toHaveCount(8);
  await expect(table.getByRole("row").nth(1).getByRole("cell")).toHaveText([
    "90.00",
    "45.00",
    "0.12",
    "开",
  ]);
  await expect(main).toContainText("PID 11032");
  await expect(main).toContainText("MOVE_J");
  await expect.poll(() => requests.length).toBeGreaterThan(1);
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
  await expect(table.getByRole("row").nth(1).getByRole("cell")).toHaveText([
    "-90.00",
    "—",
    "—",
    "—",
  ]);
  await expect(main.locator('dt:has-text("控制锁") + dd')).toHaveText("—");
  await expect(pose).toContainText("—");
  await expect(pose).not.toContainText(/467\.377|0\.000/);
  await expect(main).toContainText("MOVE_MIT");
  await page.getByRole("link", { name: "设置" }).click();
  await expect(page.getByRole("button", { name: "演示模式" })).toBeVisible();
  await page.getByRole("button", { name: "弧度 (rad)" }).click();
  await page.getByRole("button", { name: "米 (m)", exact: true }).click();
  await page.getByRole("link", { name: "机械臂状态" }).click();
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
  await expect(table).toBeVisible();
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
