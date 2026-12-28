import { expect, test, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import { calibrationApi } from "../src/lib/api/routes";
import { type Calibration, isCalibration } from "../src/lib/gripperCalibration";

const job_id = "abae42f60aee4532ab65fb7067297893";
const current = {
  closed_count: 287,
  open_count: 1339,
  grip_count: 187,
  offset_raw: 0,
  open_mm: 178,
  target_open_mm: 110,
  target_open_count: 937,
};
const result = {
  closed_count: 1815,
  open_count: 2614,
  grip_count: 1715,
  offset_raw: 20,
  open_mm: 178,
  target_open_mm: 110,
  target_open_count: 2309,
};
const idle: Calibration = {
  state: "idle",
  job_id: null,
  servo_id: 1,
  current,
  result: null,
  blocked_reason: null,
  error: null,
};
const speedReady: Calibration = {
  ...idle,
  kind: "position",
  speed: 400,
  target_close_s: 1,
  speed_blocked_reason: null,
  speed_result: null,
};
const speedSaved: Calibration = {
  ...speedReady,
  job_id,
  kind: "speed",
  state: "saved",
  speed: 240,
  speed_result: {
    distance_mm: 110,
    elapsed_s: 0.6,
    measured_mm_s: 110 / 0.6,
    old_speed: 400,
    new_speed: 240,
    end_load: 203,
  },
};
let state: Calibration;
let fail: "missingReply" | "conflict" | "incomplete" | null;
const writes: unknown[] = [];
const mock = createServer(async (req, res) => {
  const send = (status: number, payload: unknown) =>
    res
      .writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify(payload));
  if (req.method === "GET" && req.url === calibrationApi) {
    send(200, fail === "incomplete" ? { state: "idle" } : state);
    return;
  }
  const parts = [];
  for await (const part of req) parts.push(part);
  writes.push([
    req.method,
    req.url,
    JSON.parse(Buffer.concat(parts).toString()),
  ]);
  if (fail === "conflict") {
    send(409, { detail: "夹爪配置已变更" });
    return;
  }
  const action = req.url?.split("/").pop();
  if (action === "start") state = { ...idle, job_id, state: "closing" };
  if (action === "speed")
    state = { ...speedReady, job_id, kind: "speed", state: "opening" };
  if (action === "save")
    state = { ...idle, job_id, state: "saved", current: result };
  if (action === "discard") state = idle;
  if (fail === "missingReply") {
    res.destroy();
    return;
  }
  send(action === "save" || action === "discard" ? 200 : 202, state);
});

test.use({ baseURL: "http://127.0.0.1:3219" });
test.beforeAll(async () => {
  await once(mock.listen(3220, "127.0.0.1"), "listening");
});
test.afterAll(async () => {
  mock.closeAllConnections();
  await new Promise<void>((resolve) => mock.close(() => resolve()));
});
test.beforeEach(() => {
  state = idle;
  writes.length = 0;
  fail = null;
});

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
function panel(page: Page) {
  return page.getByRole("region", { name: "左夹爪标定" });
}
async function start(page: Page) {
  await button(page, "开始自动标定").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("夹爪会实际运动");
  await expect(button(page, "确认标定")).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await button(page, "确认标定").click();
}

test("现场确认后先闭合再张开，刷新恢复预览，只有确认保存才更新配置", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(button(page, "现场模式")).toBeVisible();
  const card = panel(page);
  await expect(card).toContainText("舵机 ID 1");
  await expect(card).toContainText("机械量程 0–178 mm");
  const metrics = card.getByLabel("开合参数");
  await expect(metrics.locator("dt")).toHaveText(["张开目标"]);
  await expect(metrics.locator("dd")).toHaveText(["110 mm"]);
  await expect(button(page, "速度校正")).toBeDisabled();
  await button(page, "开始自动标定").click();
  await button(page, "取消").click();
  expect(writes).toEqual([]);
  await start(page);
  await expect(card).toContainText("正在寻找全闭点");
  await expect(button(page, "开始自动标定")).toHaveCount(0);
  state = { ...state, state: "opening" };
  await expect(card).toContainText("正在寻找全开点");
  state = { ...state, state: "ready", result };
  await expect(card).toContainText("待保存");
  await expect(button(page, "速度校正")).toHaveCount(0);
  await page.reload();
  await expect(card).toContainText("待保存");
  for (const [label, before, after] of [
    ["全闭位置", "287", "1815"],
    ["全开位置", "1339", "2614"],
    ["有效行程", "1052", "799"],
    ["张开目标", "937", "2309"],
    ["夹持目标", "187", "1715"],
    ["零点偏移", "0", "20"],
  ]) {
    await expect(
      card.getByRole("row", { name: new RegExp(label) }).getByRole("cell"),
    ).toHaveText([before, after]);
  }
  expect(writes).toEqual([
    ["POST", calibrationApi + "/start", { confirmed: true }],
  ]);
  await button(page, "保存标定结果").click();
  await expect(card).toContainText("已保存到 DataCenter");
  await page.reload();
  await expect(
    card.getByRole("row", { name: /夹持目标/ }).getByRole("cell"),
  ).toHaveText(["1715", "—"]);
  await expect(
    card.getByRole("row", { name: /张开目标/ }).getByRole("cell"),
  ).toHaveText(["2309", "—"]);
  expect(writes).toEqual([
    ["POST", calibrationApi + "/start", { confirmed: true }],
    ["POST", calibrationApi + "/save", { job_id }],
  ]);
});

test("旧标定接口未提供张开目标时保留原值，不推算目标", async ({ page }) => {
  state = {
    ...idle,
    current: {
      closed_count: 287,
      open_count: 1239,
      grip_count: 187,
      offset_raw: 0,
      open_mm: 179,
    },
  };
  await page.goto("/settings");
  const card = panel(page);
  await expect(card).toContainText("最大开度 179 mm");
  await expect(card).not.toContainText(/机械量程|110 mm/);
  await expect(
    card.getByRole("row", { name: /全开位置/ }).getByRole("cell"),
  ).toHaveText(["1239", "—"]);
  await expect(
    card.getByRole("row", { name: /张开目标/ }).getByRole("cell"),
  ).toHaveText(["—", "—"]);
  await expect(button(page, "开始自动标定")).toBeEnabled();
  expect(writes).toEqual([]);
});

test("窄屏放弃不改变原标定，保存冲突保留预览", async ({ page }) => {
  state = { ...idle, job_id, state: "ready", result };
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/settings");
  fail = "conflict";
  await button(page, "保存标定结果").click();
  await expect(panel(page)).toContainText("夹爪配置已变更");
  await expect(panel(page)).toContainText("1715");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  fail = null;
  await button(page, "放弃结果").click();
  await expect(panel(page)).toContainText("空闲");
  await expect(panel(page)).not.toContainText("1715");
  expect(writes).toEqual([
    ["POST", calibrationApi + "/save", { job_id }],
    ["POST", calibrationApi + "/discard", { job_id }],
  ]);
});

test("重开正在运行的任务，停止请求只发送一次，收到终态前不允许再次启动", async ({
  page,
}) => {
  state = { ...idle, job_id, state: "opening" };
  await page.goto("/settings");
  await button(page, "停止标定").click();
  await expect(button(page, "已请求停止")).toBeDisabled();
  await expect(panel(page)).toContainText("正在停止");
  state = { ...state, state: "cancelled" };
  await expect(panel(page)).toContainText("已停止");
  await expect(button(page, "开始自动标定")).toBeEnabled();
  expect(writes).toEqual([["POST", calibrationApi + "/cancel", { job_id }]]);
});

test("启动回执丢失后仅查询，故障原文可见且不能保存", async ({ page }) => {
  fail = "missingReply";
  await page.goto("/settings");
  await start(page);
  await expect(panel(page)).toContainText("操作结果未确认");
  await expect(panel(page)).toContainText("正在寻找全闭点");
  state = { ...state, state: "failed", error: "未确认夹爪失能" };
  await expect(panel(page)).toContainText("未确认夹爪失能");
  await expect(button(page, "保存标定结果")).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("演示、状态不完整或后端忙均禁止标定", async ({ page }) => {
  await page.goto("http://127.0.0.1:3210/settings");
  await expect(panel(page)).toContainText("无法操作左夹爪");
  await expect(button(page, "开始自动标定")).toBeDisabled();
  await expect(button(page, "速度校正")).toBeDisabled();
  fail = "incomplete";
  await page.goto("/settings");
  await expect(panel(page)).toContainText("标定状态不完整");
  await expect(button(page, "开始自动标定")).toBeDisabled();
  fail = null;
  state = { ...speedReady, blocked_reason: "请先停止影子模式" };
  await page.reload();
  await expect(panel(page)).toContainText("请先停止影子模式");
  await expect(button(page, "开始自动标定")).toBeDisabled();
  await expect(button(page, "速度校正")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("速度校正只提交一次，对比实测和目标闭合耗时并展示新旧设定", async ({
  page,
}) => {
  state = speedReady;
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/settings");
  const card = panel(page);
  const metrics = card.getByLabel("开合参数");
  await expect(metrics.locator("dt")).toHaveText([
    "张开目标",
    "开合速度设定",
    "目标闭合耗时",
  ]);
  await expect(metrics.locator("dd")).toHaveText(["110 mm", "400", "1 s"]);
  await button(page, "速度校正").click();
  const dialog = page.getByRole("dialog", { name: "左夹爪 · 速度校正" });
  await expect(dialog).toContainText(/张开至 110 mm.*闭合计时.*20%.*失能/);
  await expect(dialog).toContainText(
    /目标闭合耗时为 1 s.*实测耗时与目标耗时之比.*自动保存.*加速度不变/,
  );
  await expect(dialog).toContainText("夹爪空载");
  await expect(button(page, "确认校正")).toBeDisabled();
  await button(page, "取消").click();
  expect(writes).toEqual([]);
  await button(page, "速度校正").click();
  await dialog.getByRole("checkbox").check();
  await button(page, "确认校正").click();
  await expect(card).toContainText("正在张开至测速起点");
  await expect(button(page, "开始自动标定")).toHaveCount(0);
  state = { ...state, state: "closing" };
  await expect(card).toContainText("正在闭合计时");
  state = speedSaved;
  await expect(card).toContainText("速度设定已保存");
  await expect(button(page, "保存标定结果")).toHaveCount(0);
  await page.reload();
  await expect(metrics.locator("dd")).toHaveText(["110 mm", "240", "1 s"]);
  await expect(card).toContainText("本次未复测新设定");
  const report = card.getByLabel("速度校正结果");
  await expect(report.locator("dt")).toHaveText([
    "闭合行程",
    "实测闭合耗时",
    "目标闭合耗时",
    "实测平均速度",
    "结束负载",
    "开合速度设定",
  ]);
  await expect(report.locator("dd")).toHaveText([
    "110.0 mm",
    "0.600 s",
    "1.000 s",
    "183.3 mm/s",
    "20.3%",
    "400 → 240",
  ]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  expect(writes).toEqual([
    ["POST", calibrationApi + "/speed", { confirmed: true }],
  ]);
});

test("仅有旧目标速度时保留位置标定和历史实测值，不允许按耗时校正", async ({
  page,
}) => {
  const legacyGoal = { target_close_s: undefined, target_speed_mm_s: 200 };
  state = { ...speedReady, ...legacyGoal };
  await page.goto("/settings");
  const card = panel(page);
  await expect(card).toContainText("不支持按闭合耗时校正");
  await expect(button(page, "速度校正")).toBeDisabled();
  await expect(button(page, "开始自动标定")).toBeEnabled();
  await expect(card).not.toContainText(/目标闭合耗时|200 mm\/s/);
  state = { ...speedSaved, ...legacyGoal };
  await page.reload();
  const readings = card.getByLabel("速度校正结果").locator("dd");
  await expect(readings.nth(1)).toHaveText("0.600 s");
  await expect(readings.nth(2)).toHaveText("—");
  await expect(button(page, "速度校正")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("测速单独受限时允许位置标定，位置预览期间不能测速", async ({ page }) => {
  state = { ...speedReady, speed_blocked_reason: "请先完成位置标定" };
  await page.goto("/settings");
  await expect(panel(page)).toContainText("请先完成位置标定");
  await expect(button(page, "速度校正")).toBeDisabled();
  await expect(button(page, "开始自动标定")).toBeEnabled();
  state = { ...speedReady, job_id, state: "ready", result };
  await page.reload();
  await expect(button(page, "保存标定结果")).toBeEnabled();
  await expect(button(page, "速度校正")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("重开正在测速的页面可停止校正，等待终态期间不重复发送", async ({
  page,
}) => {
  state = { ...speedReady, job_id, kind: "speed", state: "closing" };
  await page.goto("/settings");
  await button(page, "停止校正").click();
  await expect(button(page, "已请求停止")).toBeDisabled();
  await expect(button(page, "速度校正")).toHaveCount(0);
  state = { ...state, state: "cancelled" };
  await expect(panel(page)).toContainText("速度校正已停止");
  await expect(button(page, "速度校正")).toBeEnabled();
  expect(writes).toEqual([["POST", calibrationApi + "/cancel", { job_id }]]);
});

test("测速回执丢失后只读状态，保留失败原因", async ({ page }) => {
  state = speedReady;
  fail = "missingReply";
  await page.goto("/settings");
  await button(page, "速度校正").click();
  await page.getByRole("dialog").getByRole("checkbox").check();
  await button(page, "确认校正").click();
  await expect(panel(page)).toContainText("操作结果未确认");
  await expect(panel(page)).toContainText("正在张开至测速起点");
  state = { ...state, state: "failed", error: "闭合计时超时" };
  await expect(panel(page)).toContainText("速度校正失败");
  await expect(panel(page)).toContainText("闭合计时超时");
  await expect(panel(page)).not.toContainText("已自动保存");
  expect(writes).toEqual([
    ["POST", calibrationApi + "/speed", { confirmed: true }],
  ]);
});

test("速度结果与任务阶段一致，旧版位置标定状态仍有效", () => {
  for (const s of [idle, speedReady, speedSaved])
    expect(isCalibration(s)).toBe(true);
  for (const s of [
    { ...idle, kind: "speed" },
    { ...speedReady, kind: "unknown" },
    { ...speedReady, target_close_s: "1" },
    { ...speedReady, target_close_s: 0 },
    { ...speedReady, target_close_s: -1 },
    { ...speedReady, kind: "speed", state: "ready", job_id, result },
    { ...speedSaved, speed_result: null },
    { ...speedSaved, kind: "position" },
    { ...speedSaved, state: "closing" },
    {
      ...speedSaved,
      speed_result: { ...speedSaved.speed_result, elapsed_s: null },
    },
  ])
    expect(isCalibration(s)).toBe(false);
});

test("代理只接收同源指定动作，不代传修改标定参数的请求", async ({
  request,
  baseURL,
}) => {
  const startUrl = calibrationApi + "/start";
  const data = { confirmed: true };
  const headers = { Origin: baseURL! };
  expect((await request.get(calibrationApi + "?x=1")).status()).toBe(400);
  expect(
    (
      await request.post(startUrl, {
        headers: { Origin: "https://other.example" },
        data,
      })
    ).status(),
  ).toBe(403);
  for (const [action, payload] of [
    ["start", { confirmed: 1 }],
    ["start", { confirmed: false }],
    ["start", { confirmed: true, port: "/dev/tty0" }],
    ["start?x=1", data],
    ["speed", { confirmed: false }],
    ["speed", { job_id }],
    ["speed", { confirmed: true, speed: 999 }],
    ["speed", { confirmed: true, target_close_s: 1 }],
    ["speed?x=1", data],
    ["write", { job_id }],
    ["save", { job_id, closed_count: 1 }],
    ["discard", { job_id: "wrong" }],
    ["cancel", {}],
  ] as const) {
    expect(
      (
        await request.post(calibrationApi + "/" + action, {
          headers,
          data: payload,
        })
      ).status(),
    ).toBe(400);
  }
  expect(writes).toEqual([]);
  const response = await request.post(startUrl, { headers, data });
  expect(response.status()).toBe(202);
  expect(response.headers()["cache-control"]).toBe("no-store");
});
