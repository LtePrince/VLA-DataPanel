import { expect, test, type Locator, type Page } from "@playwright/test";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import type { ArmSide } from "../src/lib/api/routes";
import {
  type CollectorState,
  isCollectorState,
  readCollectorState,
} from "../src/lib/collector";

test.use({ baseURL: "http://127.0.0.1:3217" });

const preset = {
  name: "camdown_20261202",
  label: "相机朝下",
  home_deg: [-90, -63.85, 0, 110.23, 0, 0, 8.62],
  via_deg: [-90, -72.08, 0, 109.45, 0, 0, 17.64],
};
const revision = "a".repeat(64);
const cameras = [
  "/api/collection/cameras/wrist",
  "/api/collection/cameras/gemini",
  "/api/collection/cameras/depth",
];
const fullWrist = "/api/collection/cameras/wrist-full";
const streams = new Map<ServerResponse, string>();
const activeStreams = () => [...streams.values()].sort();
const snapshots: string[] = [];
const archive = Buffer.from("PK\x03\x04joints.json");
let snapshotWait: Promise<void> | undefined;
let snapshotError = false;
const writes: { path: string; body: Record<string, unknown> }[] = [];
let frame: Buffer;
let current = preset;
let shadowState: CollectorState["shadow"]["state"] = "off";
let recording = false;
let recordingProduct: CollectorState["product"];
let homing = false;
let offline = false;
let occupied = false;
let ready = true;
let refuse = false;
const initializedArm = {
  initialized: true,
  control_mode: "CAN_CTRL",
  mode_feedback: "MOVE_MIT",
};
let initReply: Record<string, unknown> | undefined;
let polls = 0;
let autoMode: boolean | undefined;
let gripper: Pick<
  CollectorState["shadow"],
  | "gripper_mode"
  | "gripper_managed"
  | "gripper_spring"
  | "gripper_open_on_start"
  | "follower_grip"
> = {};

function readyArm() {
  return {
    control_mode: "CAN_CTRL",
    mode_feedback: "MOVE_MIT",
    motion_status: "REACH_TARGET_POS_SUCCESSFULLY",
    startup_issue: null as string | null,
    home_issue: undefined as string | null | undefined,
    j1: 0,
    age: 3,
    online: true,
  };
}
const arms = { left: readyArm(), right: readyArm() };

function feedback(side: ArmSide) {
  const arm = arms[side];
  const lock = snapshot().control[side];
  return {
    side,
    channel: "can_nero_" + side,
    timestamp: (Date.now() - arm.age) / 1000,
    age_ms: arm.age,
    control_mode: arm.control_mode,
    mode_feedback: arm.mode_feedback,
    arm_status: "NORMAL",
    motion_status: arm.motion_status,
    teach_status: "DISABLED",
    error_code: 0,
    lock_held: lock.held,
    lock_pid: lock.pid,
    startup_issue: arm.startup_issue,
    home_issue: arm.home_issue,
    mode_issue:
      arm.mode_feedback === "MOVE_J" &&
      arm.motion_status === "REACH_TARGET_POS_FAILED"
        ? "MOVE_J 未到位"
        : null,
    joints: Array.from({ length: 7 }, (_, i) => ({
      index: i + 1,
      position_rad: i === 0 ? (arm.j1 * Math.PI) / 180 : 0,
      velocity_rad_s: 0,
      torque_nm: 0,
      enabled: true,
      flags: {
        voltage_low: false,
        motor_overheat: false,
        overcurrent: false,
        driver_overheat: false,
        collision: false,
        driver_error: false,
        stall: false,
      },
    })),
  };
}

function snapshot(): CollectorState {
  const shadow = shadowState === "on";
  const ownsArms =
    shadow ||
    (shadowState === "starting" && gripper.follower_grip?.phase === "opening");
  return {
    session: recording ? "session-ui" : null,
    product: recording ? recordingProduct : null,
    sdk_auto_motion_mode: autoMode,
    state: recording ? "recording" : homing ? "homing" : "idle",
    text: recording ? "正在录制" : homing ? "正在回 HOME" : "空闲",
    ep: recording ? 1 : 0,
    ep_saved: 0,
    ep_time: recording ? 1.5 : null,
    error: null,
    shadow: {
      state: shadowState,
      busy:
        shadowState === "starting" ||
        shadowState === "stopping" ||
        (shadow && homing),
      gripper_configured:
        gripper.gripper_mode === "observe" || gripper.gripper_mode === "follow",
      ...gripper,
      msg: shadow && homing ? "正在回 HOME，暂停跟随" : "",
    },
    preview: {
      enabled: true,
      user_on: true,
      wrist: true,
      gemini: ready,
      error: null,
    },
    control: {
      left: {
        held: ownsArms || occupied,
        pid: occupied ? 316 : ownsArms ? 112 : null,
        owned: ownsArms && !occupied,
      },
      right: { held: ownsArms, pid: ownsArms ? 123 : null, owned: ownsArms },
    },
  };
}

// 本机模拟 DataCenter，跟踪放大和关闭时仍在发送画面的 MJPEG 端点。
const mock = createServer(async (req, res) => {
  const path = req.url ?? "";
  if (req.method === "GET" && (cameras.includes(path) || path === fullWrist)) {
    streams.set(res, path);
    res.writeHead(200, {
      "Content-Type": "multipart/x-mixed-replace; boundary=frame",
    });
    res.write(frame);
    const timer = setInterval(() => res.write(frame), 100);
    res.on("close", () => {
      clearInterval(timer);
      streams.delete(res);
    });
    return;
  }

  res.setHeader("Content-Type", "application/json");
  const snapshotCamera = cameras.find(
    (camera) => path === camera + "/snapshot",
  );
  if (req.method === "GET" && snapshotCamera) {
    snapshots.push(path);
    await snapshotWait;
    if (res.destroyed) return;
    if (snapshotError) {
      res.writeHead(503).end(JSON.stringify({ detail: "左臂关节反馈已过期" }));
      return;
    }
    const name = `vla-${snapshotCamera.split("/").at(-1)}-20261228-123456-123456.zip`;
    res
      .writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${name}"`,
      })
      .end(archive);
    return;
  }
  const armPath = /^\/api\/arms\/(left|right)\/(joints|mode|initialize)$/.exec(
    path,
  );
  const side = armPath?.[1] as ArmSide | undefined;
  if (req.method === "GET" && side && armPath?.[2] === "joints") {
    if (!arms[side].online)
      res.writeHead(503).end(JSON.stringify({ detail: "模拟关节反馈中断" }));
    else res.end(JSON.stringify(feedback(side)));
    return;
  }
  if (req.method === "POST") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}");
    writes.push({ path, body });
    if (side && armPath?.[2] === "initialize") {
      if (refuse) {
        res.writeHead(409).end(JSON.stringify({ detail: "模拟控制锁已占用" }));
        return;
      }
      if (!initReply) Object.assign(arms[side], readyArm());
      res.end(JSON.stringify({ side, ...initializedArm, ...initReply }));
      return;
    }
    if (side && armPath?.[2] === "mode") {
      const { control_mode, mode_feedback } = body;
      Object.assign(arms[side], { control_mode, mode_feedback });
      res.end(JSON.stringify({ control_mode, mode_feedback }));
      return;
    }
    if (path.startsWith("/api/collection/actions/")) {
      if (refuse) {
        res.writeHead(409).end(JSON.stringify({ detail: "模拟采集台繁忙" }));
        return;
      }
      const action = path.split("/").pop();
      if (action === "shadow_on") shadowState = "on";
      if (action === "shadow_off") shadowState = "off";
      if (action === "start") {
        recording = true;
        recordingProduct = body.product;
      }
      if (action === "stop") recording = false;
      res.writeHead(202).end(JSON.stringify({ accepted: true }));
      return;
    }
    if (path === "/api/collection/home") {
      current = {
        name: "manual",
        label: "自定义 HOME",
        home_deg: body.home_deg,
        via_deg: body.via_deg,
      };
    }
  }

  if (path === "/api/collection/home") {
    res.end(
      JSON.stringify({
        current,
        versions: [preset],
        revision: current === preset ? revision : "b".repeat(64),
      }),
    );
  } else if (path === "/api/collection/state") {
    polls++;
    if (offline)
      res.writeHead(503).end(JSON.stringify({ error: "采集服务断开" }));
    else res.end(JSON.stringify(snapshot()));
  } else {
    res.writeHead(404).end("{}");
  }
});

test.beforeAll(async () => {
  await once(mock.listen(3218, "127.0.0.1"), "listening");
});
test.beforeEach(async ({ page }) => {
  autoMode = false;
  initReply = undefined;
  gripper = {};
  arms.left = readyArm();
  arms.right = readyArm();
  current = preset;
  shadowState = "off";
  recordingProduct = undefined;
  recording = homing = offline = refuse = occupied = false;
  ready = true;
  polls = writes.length = 0;
  streams.clear();
  snapshots.length = 0;
  snapshotWait = undefined;
  snapshotError = false;
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 9;
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const image = Buffer.from(jpeg, "base64");
  frame = Buffer.concat([
    Buffer.from(
      `--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${image.length}\r\n\r\n`,
    ),
    image,
    Buffer.from("\r\n"),
  ]);
});
test.afterAll(async () => {
  mock.closeAllConnections();
  await new Promise<void>((resolve) => mock.close(() => resolve()));
});

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function modeButton(page: Page, side: ArmSide, name: string) {
  return page
    .getByRole("region", { name: "控制面板" })
    .getByRole("group", {
      name: side === "left" ? "左臂（从臂）" : "右臂（主臂）",
    })
    .getByRole("button", { name, exact: true });
}

function shadowLight(page: Page, label: string) {
  return page.getByRole("img", { name: `影子模式：${label}`, exact: true });
}

async function hoverTip(target: Locator, message: RegExp) {
  const page = target.page();
  const tip = page.getByRole("tooltip");
  await expect(target).toBeVisible();
  await expect(target).not.toHaveAttribute("title", /.+/);
  // 用实际坐标悬停，即使禁用按钮由外层接收鼠标事件也能覆盖。
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(tip).toBeVisible({ timeout: 450 });
  await expect(tip).toContainText(message);
  await expect(tip).toBeInViewport({ ratio: 1 });
}

async function openCollection(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 840 });
  await page.goto("/collection", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("现场模式", { exact: true })).toBeVisible();
  const images = page.locator("main img");
  await expect(images).toHaveCount(3);
  await expect
    .poll(() =>
      images.evaluateAll((items) =>
        items.map((img) => (img as HTMLImageElement).naturalWidth),
      ),
    )
    .toEqual([16, 16, 16]);
  expect(activeStreams()).toEqual([...cameras].sort());
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
  expect(writes).toEqual([]);
}

async function confirmAction(page: Page, action: string, confirm: string) {
  const dialog = page.getByRole("dialog");
  const before = writes.length;
  await button(page, action).click();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toHaveLength(before);
  await button(page, action).click();
  await dialog.getByRole("button", { name: confirm, exact: true }).click();
  await expect.poll(() => writes.length).toBe(before + 1);
  await expect(dialog).toBeHidden();
}

test("单独打开采集页时显示左臂回放任务，禁用冲突操作和预览切换", async ({
  page,
}) => {
  await page.route("**/api/v1/collector/state", (route) =>
    route.fulfill({
      json: {
        ...snapshot(),
        state: "replaying",
        text: "左臂回放中",
      },
    }),
  );
  await page.route("**/api/replay", (route) =>
    route.fulfill({
      json: {
        state: "running",
        session_id: "20261226T100000Z-123456789a",
        job_id: "b".repeat(32),
        sent: 14,
        total: 820,
        error: null,
      },
    }),
  );
  await openCollection(page);
  await expect(page.getByText("左臂回放中", { exact: true })).toBeVisible();
  await expect(button(page, "停止回放")).toBeEnabled();
  for (const name of ["回 HOME", "开始影子模式", "开始采集", "关闭预览"])
    await expect(button(page, name)).toBeDisabled();
  expect(writes).toEqual([]);
});

test("移动端放大腕部展示完整鱼眼，快照仅下载一次，关闭后恢复裁切流", async ({
  page,
}) => {
  await openCollection(page, 320);
  await button(page, "放大腕部相机").click();
  const dialog = page.getByRole("dialog", { name: "腕部相机" });
  const image = dialog.getByRole("img");
  await expect(image).toHaveAttribute(
    "src",
    "/api/v1/collector/cameras/wrist-full",
  );
  await expect(image).toHaveCSS("object-fit", "contain");
  await expect
    .poll(activeStreams)
    .toEqual([fullWrist, ...cameras.slice(1)].sort());
  await expect(page.locator("main img")).toHaveCount(3);
  const capture = button(page, "快照");
  await expect(capture).toBeInViewport({ ratio: 1 });
  const bounds = (await image.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(
    (await capture.boundingBox())!.y,
  );
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const gate = Promise.withResolvers<void>();
  snapshotWait = gate.promise;
  const downloading = page.waitForEvent("download");
  try {
    await capture.evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
    });
    await expect(capture).toBeDisabled();
    await expect.poll(() => snapshots).toEqual([cameras[0] + "/snapshot"]);
  } finally {
    gate.resolve();
  }
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(
    "vla-wrist-20261228-123456-123456.zip",
  );
  expect(await readFile(await download.path())).toEqual(archive);
  await expect(capture).toBeEnabled();
  await button(page, "关闭").click();
  await expect.poll(activeStreams).toEqual([...cameras].sort());
  expect(snapshots).toHaveLength(1);
  expect(writes).toEqual([]);
});

test("Gemini 彩色与深度快照使用对应镜头，错误可见且不自动重试", async ({
  page,
}) => {
  await openCollection(page);
  for (const [camera, name] of [
    ["gemini", "Gemini 彩色"],
    ["depth", "Gemini 深度"],
  ]) {
    await button(page, "放大" + name).click();
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog.getByRole("img")).toHaveAttribute(
      "src",
      "/api/v1/collector/cameras/" + camera,
    );
    await expect.poll(activeStreams).toEqual([...cameras].sort());
    const capture = button(page, "快照");
    if (camera === "gemini") {
      snapshotError = true;
      await capture.click();
      await expect(dialog.getByRole("alert")).toContainText(
        "左臂关节反馈已过期",
      );
      await expect(capture).toBeEnabled();
      snapshotError = false;
    }
    const downloading = page.waitForEvent("download");
    await capture.click();
    expect((await downloading).suggestedFilename()).toBe(
      `vla-${camera}-20261228-123456-123456.zip`,
    );
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  expect(snapshots).toEqual([1, 1, 2].map((i) => cameras[i] + "/snapshot"));
  expect(writes).toEqual([]);
});

test("关闭放大视图取消尚未返回的快照，重新打开不继承忙状态", async ({
  page,
}) => {
  await openCollection(page);
  await button(page, "放大腕部相机").click();
  const dialog = page.getByRole("dialog");
  const box = (await dialog.boundingBox())!;
  const image = (await dialog.getByRole("img").boundingBox())!;
  expect(Math.abs(image.width - image.height)).toBeLessThan(1);
  expect(
    Math.abs(image.x + image.width / 2 - box.x - box.width / 2),
  ).toBeLessThan(1);
  const gate = Promise.withResolvers<void>();
  snapshotWait = gate.promise;
  try {
    await button(page, "快照").click();
    await expect.poll(() => snapshots).toHaveLength(1);
    const cancelled = page.waitForEvent("requestfailed", (req) =>
      req.url().endsWith("/wrist/snapshot"),
    );
    await page.keyboard.press("Escape");
    await cancelled;
  } finally {
    gate.resolve();
  }
  await button(page, "放大Gemini 彩色").click();
  await expect(button(page, "快照")).toBeEnabled();
  expect(snapshots).toHaveLength(1);
});

test("演示画面放大时禁用快照且不发设备请求", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.startsWith("/api/"))
      requests.push(req.url());
  });
  await page.goto("http://127.0.0.1:3210/collection");
  await button(page, "放大腕部相机").click();
  await expect(button(page, "快照")).toBeDisabled();
  await expect(page.getByRole("dialog")).toContainText("演示画面不支持快照");
  expect(requests).toEqual([]);
});

test("移动端展示三路视频，保存人工 HOME 不触发运动", async ({ page }) => {
  await openCollection(page, 375);
  await button(page, "设置 HOME 点").click();
  const dialog = page.getByRole("dialog");
  const joint = dialog.getByLabel("J1 HOME 角度", { exact: true });
  await expect(joint).toHaveValue(/^-90(?:\.0+)?$/);
  await joint.fill("-89");
  expect(writes).toEqual([]);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "保存设置", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([
    {
      path: "/api/collection/home",
      body: {
        home_deg: [-89, ...preset.home_deg.slice(1)],
        via_deg: preset.via_deg,
        revision,
        confirmed: true,
      },
    },
  ]);
});

test("上游返回繁忙后只轮询状态，不重发采集命令", async ({ page }) => {
  shadowState = "on";
  refuse = true;
  await openCollection(page);
  await button(page, "开始采集").click();
  await expect(page.getByText(/模拟采集台繁忙/)).toBeVisible();
  const before = polls;
  await expect.poll(() => polls).toBeGreaterThan(before + 1);
  expect(writes).toEqual([
    {
      path: "/api/collection/actions/start",
      body: { session: null, confirmed: false },
    },
  ]);
});

test("采集按商品名称和编号搜索，只在开始时发送标签，停止后保留选择", async ({
  page,
}) => {
  shadowState = "on";
  await openCollection(page);
  const picker = button(page, "选择商品");
  await picker.click();
  for (const name of ["午餐肉", "牛肉粥", "汤米线", "面巾纸"]) {
    await expect(page.getByRole("option", { name })).toBeVisible();
  }
  const search = page.getByLabel("搜索商品名称或编号");
  await search.fill("面巾");
  await expect(page.getByRole("option", { name: "面巾纸" })).toBeVisible();
  await expect(page.getByRole("option", { name: "汤米线" })).toHaveCount(0);
  await search.fill("P003");
  await page.getByRole("option", { name: "汤米线" }).click();
  await expect(picker).toContainText("汤米线");
  expect(writes).toEqual([]);

  await button(page, "开始采集").click();
  await expect(button(page, "停止采集")).toBeEnabled();
  await expect(picker).toBeDisabled();
  await expect(picker).toContainText("汤米线");
  await button(page, "停止采集").click();
  await expect(picker).toBeEnabled();
  await expect(picker).toContainText("汤米线");
  expect(writes).toEqual([
    {
      path: "/api/collection/actions/start",
      body: {
        session: null,
        confirmed: false,
        product: { id: "P003", name: "汤米线" },
      },
    },
    {
      path: "/api/collection/actions/stop",
      body: { session: "session-ui", confirmed: true },
    },
  ]);
});

test("刷新后锁定现场正在录制的商品，覆盖本地预选项", async ({ page }) => {
  shadowState = "on";
  await openCollection(page, 375);
  const picker = button(page, "选择商品");
  await picker.click();
  await page.getByRole("option", { name: "午餐肉" }).click();
  await expect(picker).toContainText("午餐肉");
  recordingProduct = { id: "P002", name: "牛肉粥" };
  recording = true;
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(button(page, "停止采集")).toBeEnabled();
  await expect(picker).toBeDisabled();
  await expect(picker).toContainText("牛肉粥");
  expect(writes).toEqual([]);
});

test("采集代理拒绝格式错误的商品和停止时附加的标签", async ({
  request,
  baseURL,
}) => {
  const post = (action: string, product: unknown) =>
    request.post("/api/v1/collector/actions/" + action, {
      headers: { Origin: baseURL! },
      data: { session: null, confirmed: true, product },
    });
  const tag = { id: "P004", name: "面巾纸" };
  for (const product of ["面巾纸", { id: "P004" }, { ...tag, extra: 1 }]) {
    expect((await post("start", product)).status()).toBe(400);
  }
  expect((await post("stop", tag)).status()).toBe(400);
  expect(writes).toEqual([]);
});

test("左臂 CAN + MOVE_J 可直接回 HOME、跟随、录制及跟随中回 HOME", async ({
  page,
}) => {
  arms.left.mode_feedback = "MOVE_J";
  arms.left.motion_status = "REACH_TARGET_POS_FAILED";
  await openCollection(page);
  await expect(modeButton(page, "left", "MOVE_J")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(shadowLight(page, "未开启")).toBeVisible();
  await expect(page.getByText("未开启", { exact: true })).toHaveCount(0);
  const removed = /仅双臂跟随|请先开启影子模式/;
  await expect(page.getByText(removed)).toHaveCount(0);
  await expect(page.getByTitle(removed)).toHaveCount(0);
  await expect(button(page, "开始采集")).toBeDisabled();
  const returning = page.waitForRequest(
    (req) =>
      req.method() === "POST" &&
      req.url().endsWith("/api/v1/collector/actions/return_home"),
  );
  await confirmAction(page, "回 HOME", "确认回 HOME");
  expect((await returning).postDataJSON()).toMatchObject({
    revision,
    confirmed: true,
  });
  await confirmAction(page, "开始影子模式", "确认开启");
  await expect(shadowLight(page, "跟随中")).toBeVisible();
  await expect(page.getByText(removed)).toHaveCount(0);
  await expect(button(page, "开始采集")).toBeEnabled();
  await expect(button(page, "回 HOME")).toBeEnabled();
  await button(page, "开始采集").click();
  await expect(button(page, "停止采集")).toBeEnabled();
  await expect(button(page, "回 HOME")).toBeDisabled();
  await expect(button(page, "停止影子模式")).toBeDisabled();
  await button(page, "停止采集").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "开始采集")).toBeEnabled();
  expect(shadowState).toBe("on");
  await confirmAction(page, "回 HOME", "确认回 HOME");
  await confirmAction(page, "停止影子模式", "确认停止");
  await expect(button(page, "开始影子模式")).toBeEnabled();
  await expect(shadowLight(page, "未开启")).toBeVisible();
  await expect(button(page, "开始采集")).toBeDisabled();
  await expect(button(page, "回 HOME")).toBeEnabled();
  const confirmed = { session: null, confirmed: true };
  expect(writes).toEqual([
    {
      path: "/api/collection/actions/return_home",
      body: { ...confirmed, revision },
    },
    { path: "/api/collection/actions/shadow_on", body: confirmed },
    {
      path: "/api/collection/actions/start",
      body: { session: null, confirmed: false },
    },
    {
      path: "/api/collection/actions/stop",
      body: { session: "session-ui", confirmed: true },
    },
    {
      path: "/api/collection/actions/return_home",
      body: { ...confirmed, revision, resume_shadow: true },
    },
    { path: "/api/collection/actions/shadow_off", body: confirmed },
  ]);
});

test("信号灯悬停显示夹爪配置，旧接口保留原提示", async ({ page }) => {
  await openCollection(page, 375);
  const light = shadowLight(page, "未开启");
  const tip = page.getByRole("tooltip");
  await hoverTip(light, /^影子模式：未开启$/);
  for (const [mode, label] of [
    ["off", "夹爪配置 · 关闭"],
    ["observe", "夹爪配置 · 仅采样"],
    ["invalid", "夹爪配置无效"],
    ["follow", "夹爪配置 · 左爪跟随右爪"],
  ] as const) {
    gripper = { gripper_mode: mode };
    await expect(tip).toContainText(label);
    await expect(light).toHaveAccessibleName("影子模式：未开启");
    await expect(page.getByRole("main")).not.toContainText("夹爪配置");
  }
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  expect(writes).toEqual([]);
});

test("跟随配置仅在对应动作确认时提示使能、卸力和回弹", async ({ page }) => {
  gripper = {
    gripper_mode: "follow",
    gripper_managed: true,
    gripper_spring: true,
  };
  await openCollection(page, 375);
  const dialog = page.getByRole("dialog");
  await button(page, "回 HOME").click();
  await expect(dialog).toContainText("系统不会自动避障");
  await expect(dialog).toContainText(/左爪会先卸力.*双臂再按原路径回 HOME/);
  await expect(dialog).not.toContainText(/回弹|使能|抬升/);
  await page.keyboard.press("Escape");
  await button(page, "开始影子模式").click();
  await expect(dialog).toContainText("夹爪空载");
  await expect(dialog).toContainText("左爪将使能并跟随右爪");
  await expect(dialog).toContainText("右爪会主动回弹");
  await page.keyboard.press("Escape");
  shadowState = "on";
  await expect(shadowLight(page, "跟随中")).toBeVisible();
  await button(page, "回 HOME").click();
  await expect(dialog).toContainText(
    /放下物体.*松开右爪.*暂停跟随.*左爪会先卸力.*按原路径回 HOME.*到位后重新使能并恢复跟随/,
  );
  await expect(dialog).not.toContainText("设定的指尖间距");
  await expect(dialog).toContainText("右爪会主动回弹");
  await page.keyboard.press("Escape");
  await button(page, "停止影子模式").click();
  await expect(dialog).toContainText(/请先放下物体并松开右爪.*左爪.*卸力/);
  await expect(dialog).toContainText("右爪可能保持回弹力");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("main")).not.toContainText(
    /卸力|主动回弹|请先放下物体/,
  );
  expect(writes).toEqual([]);
});

test("自动张爪配置可省略，提供时仅接受布尔值", () => {
  const state = snapshot();
  expect(isCollectorState(state)).toBe(true);
  for (const value of [true, false, "false", 1, null]) {
    const shadow = { ...state.shadow, gripper_open_on_start: value };
    expect(isCollectorState({ ...state, shadow })).toBe(
      typeof value === "boolean",
    );
  }
});

test("托管自动张爪等双臂回 HOME 后再张开，独立回位卸力，影子对位后恢复", async ({
  page,
}) => {
  gripper = {
    gripper_mode: "follow",
    gripper_managed: true,
    gripper_spring: true,
    gripper_open_on_start: true,
  };
  await openCollection(page, 375);
  const dialog = page.getByRole("dialog");
  const opening = "请松开右爪，左右夹爪对位后才开始跟随";
  const release = "左爪会先卸力，双臂再按原路径回 HOME";
  const prepare = /放下物体.*清空双臂回程路径.*系统不会自动避障.*立即急停/;
  const afterHome =
    /留出左爪张开空间.*左爪会先卸力.*按原路径回 HOME.*双臂到位后.*左爪原位使能并低速张开至设定的指尖间距/;
  await button(page, "回 HOME").click();
  await expect(button(page, "确认回 HOME")).toBeEnabled();
  await expect(dialog).toContainText(prepare);
  await expect(dialog).toContainText(afterHome);
  await expect(dialog).toContainText("张开至设定的指尖间距，随后卸力");
  await expect(dialog).not.toContainText(/跟随|回弹|抬升|右爪|预检|已卸力/);
  await page.keyboard.press("Escape");
  await button(page, "开始影子模式").click();
  await expect(dialog).toContainText(opening);
  await expect(dialog).toContainText(
    /夹爪空载.*急停.*留出左爪张开空间.*原位使能并低速张开至设定的指尖间距.*左右夹爪对位后才开始跟随.*右爪会主动回弹/,
  );
  await expect(button(page, "确认开启")).toBeEnabled();
  gripper.gripper_open_on_start = false;
  await expect(dialog).toContainText("左爪将使能并跟随右爪");
  await expect(dialog).not.toContainText(opening);
  await page.keyboard.press("Escape");
  await button(page, "回 HOME").click();
  await expect(button(page, "确认回 HOME")).toBeEnabled();
  await expect(dialog).toContainText(release);
  await expect(dialog).not.toContainText(/跟随|张开|设定的指尖间距/);
  await page.keyboard.press("Escape");
  gripper.gripper_open_on_start = true;
  shadowState = "on";
  await expect(shadowLight(page, "跟随中")).toBeVisible();
  await button(page, "回 HOME").click();
  await expect(button(page, "确认回 HOME")).toBeEnabled();
  await expect(dialog).toContainText(prepare);
  await expect(dialog).toContainText(afterHome);
  await expect(dialog).not.toContainText(/抬升|预检|请确认左爪已卸力/);
  await expect(dialog).toContainText(
    /暂停跟随.*左爪会先卸力.*按原路径回 HOME.*双臂到位后.*设定的指尖间距.*左右夹爪对位后恢复跟随.*右爪会主动回弹/,
  );
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await button(page, "停止影子模式").click();
  await expect(dialog).not.toContainText(opening);
  await expect(dialog).not.toContainText("设定的指尖间距");
  await expect(dialog).toContainText("右爪可能保持回弹力");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("main")).not.toContainText(
    /设定的指尖间距|左爪会先卸力|清空双臂回程路径/,
  );
  expect(writes).toEqual([]);
});

test("进入工作余量时仅独立回 HOME 可用，旧接口仍按启动条件判断", async ({
  page,
}) => {
  arms.left.startup_issue = "J1 角度超出工作限位";
  await openCollection(page);
  const home = button(page, "回 HOME");
  await hoverTip(home, /J1 角度超出工作限位/);
  await expect(home).toBeDisabled();
  arms.left.home_issue = null;
  await expect(home).toBeEnabled();
  await expect(button(page, "开始影子模式")).toBeDisabled();
  await home.click();
  await expect(page.getByRole("dialog")).toContainText("2° 工作余量");
  await button(page, "确认回 HOME").click();
  await expect
    .poll(() => writes)
    .toEqual([
      {
        path: "/api/collection/actions/return_home",
        body: { session: null, confirmed: true, revision },
      },
    ]);
  shadowState = "on";
  await expect(button(page, "停止影子模式")).toBeEnabled();
  await expect(home).toBeDisabled();
  await expect(button(page, "开始采集")).toBeDisabled();
});

test("独立回位保留模式检查，确认期间出现故障仍使原确认失效", async ({
  page,
}) => {
  arms.right.home_issue = null;
  arms.right.mode_feedback = "MOVE_J";
  await openCollection(page);
  const home = button(page, "回 HOME");
  await hoverTip(home, /MOVE_MIT/);
  await expect(home).toBeDisabled();
  arms.right.mode_feedback = "MOVE_MIT";
  await home.click();
  const confirm = button(page, "确认回 HOME");
  await expect(confirm).toBeEnabled();
  const dialog = page.getByRole("dialog");
  await expect(dialog).not.toContainText("2° 工作余量");
  arms.right.home_issue = "J4 驱动器异常";
  await expect(dialog.getByRole("alert")).toContainText("现场状态已变化");
  await expect(confirm).toBeDisabled();
  expect(writes).toEqual([]);
});

test("独立回 HOME 只按托管标志提示卸力，仍只提交一次回位请求", async ({
  page,
}) => {
  gripper = { gripper_managed: true };
  await openCollection(page);
  await button(page, "回 HOME").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("左爪会先卸力");
  gripper = { gripper_mode: "follow", gripper_managed: false };
  await expect(dialog).toContainText("双臂将按原路径回 HOME");
  await expect(dialog).not.toContainText("卸力");
  await page.keyboard.press("Escape");
  await confirmAction(page, "回 HOME", "确认回 HOME");
  expect(writes).toEqual([
    {
      path: "/api/collection/actions/return_home",
      body: { session: null, confirmed: true, revision },
    },
  ]);
});

test("左爪读数缺失或异常时保留其他状态校验", () => {
  const state = snapshot();
  const grip = { width_mm: 68, load: 0, torque_limit: 200, phase: "following" };
  for (const field of [
    { width_mm: NaN },
    { load: "14" },
    { torque_limit: null },
    { phase: "unknown" },
  ]) {
    const shadow = { ...state.shadow, follower_grip: { ...grip, ...field } };
    expect(
      readCollectorState({ ...state, shadow })?.shadow.follower_grip,
    ).toBeNull();
    expect(
      readCollectorState({ ...state, shadow, control: null }),
    ).toBeUndefined();
  }
});

test("左爪开度、负载和限矩在窄屏单行显示，不弹出悬浮提示", async ({ page }) => {
  shadowState = "starting";
  gripper = {
    gripper_mode: "follow",
    gripper_open_on_start: true,
    follower_grip: {
      width_mm: 173.96,
      load: 0,
      torque_limit: 200,
      phase: "opening",
    },
  };
  await openCollection(page, 375);
  const row = page.getByRole("group", { name: /^左爪 · / });
  await expect(row).toHaveAccessibleName("左爪 · 张开中");
  await expect(row).toContainText("左爪 174.0 mm");
  await expect(row).toContainText("负载 0 / 200");
  await expect(page.getByText("夹爪对位中")).toBeVisible();
  await expect(button(page, "开始采集")).toBeDisabled();
  shadowState = "on";
  for (const [phase, name] of [
    ["following", "跟随中"],
    ["tightening", "加紧中"],
    ["holding", "维持目标"],
  ] as const) {
    gripper.follower_grip = {
      width_mm: 112.3,
      load: 181,
      torque_limit: 200,
      phase,
    };
    await expect(row).toHaveAccessibleName("左爪 · " + name);
  }
  await expect(row).toContainText("负载 181 / 200");
  await expect(page.getByText(/夹爪对位中|请松开右爪/)).toHaveCount(0);
  await expect(shadowLight(page, "跟随中")).toBeVisible();
  await expect(button(page, "开始采集")).toBeEnabled();
  expect(
    await row.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.clientHeight < 30,
    ),
  ).toBe(true);
  await row.hover();
  await expect(row).not.toHaveAttribute("data-tooltip");
  await expect(row.locator("svg")).toHaveCount(0);
  await expect(page.getByText("上次保存采样数")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("已夹紧");
  gripper.follower_grip = null;
  await expect(row).toBeHidden();
  await expect(page.getByRole("tooltip")).toBeHidden();
  await expect(button(page, "停止影子模式")).toBeEnabled();
  shadowState = "off";
  gripper.follower_grip = {
    width_mm: 173,
    load: 55,
    torque_limit: 200,
    phase: "following",
  };
  await expect(shadowLight(page, "未开启")).toBeVisible();
  await expect(row).toBeHidden();
  expect(writes).toEqual([]);
});

test("夹爪对位期间保持启动中，可停止且不能采集或回位", async ({ page }) => {
  shadowState = "starting";
  gripper = {
    gripper_mode: "follow",
    gripper_managed: true,
    gripper_spring: true,
    gripper_open_on_start: true,
    follower_grip: null,
  };
  await openCollection(page, 375);
  await expect(shadowLight(page, "启动中")).toBeVisible();
  await expect(page.getByText("夹爪对位中")).toHaveCount(0);
  await expect(button(page, "停止影子模式")).toBeEnabled();
  gripper.follower_grip = {
    phase: "opening",
    width_mm: 174,
    load: 0,
    torque_limit: 200,
  };
  await expect(page.getByText("夹爪对位中")).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "请松开右爪" }),
  ).toBeVisible();
  await expect(shadowLight(page, "启动中")).toHaveAttribute(
    "data-state",
    "starting",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await expect(button(page, "停止影子模式")).toBeEnabled();
  await expect(button(page, "回 HOME")).toBeDisabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  await confirmAction(page, "停止影子模式", "确认停止");
  await expect(shadowLight(page, "未开启")).toBeVisible();
  await expect(page.getByText(/夹爪对位中|请松开右爪/)).toHaveCount(0);
  expect(writes).toEqual([
    {
      path: "/api/collection/actions/shadow_off",
      body: { session: null, confirmed: true },
    },
  ]);
});

test("仅采样或未托管的夹爪不提示自动使能和卸力", async ({ page }) => {
  gripper = { gripper_mode: "observe" };
  await openCollection(page);
  const dialog = page.getByRole("dialog");
  await button(page, "开始影子模式").click();
  await expect(dialog).toContainText("夹爪空载");
  await expect(dialog).not.toContainText(/左爪|主动回弹/);
  gripper = {
    gripper_mode: "follow",
    gripper_managed: false,
    gripper_spring: false,
  };
  await expect(dialog).toContainText("左爪将跟随右爪");
  await expect(dialog).not.toContainText(/使能|主动回弹/);
  await page.keyboard.press("Escape");
  shadowState = "on";
  await expect(shadowLight(page, "跟随中")).toBeVisible();
  await button(page, "回 HOME").click();
  await expect(dialog).toContainText("双臂和夹爪暂停跟随");
  await expect(dialog).not.toContainText(/卸力|使能|回弹/);
  await page.keyboard.press("Escape");
  await button(page, "停止影子模式").click();
  await expect(dialog).toContainText("请先放下物体");
  await expect(dialog).not.toContainText("卸力");
  await page.keyboard.press("Escape");
  expect(writes).toEqual([]);
});

test("操作受理后保持按钮禁用，直到读到新状态", async ({ page }) => {
  shadowState = "on";
  await openCollection(page);
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/v1/collector/state", async (route) => {
    if (recording) await gate.promise;
    await route.continue();
  });
  const accepted = page.waitForResponse(
    (res) => res.url().endsWith("/actions/start") && res.status() === 202,
  );
  await button(page, "开始采集").click();
  await accepted;
  try {
    await expect(button(page, "开始采集")).toBeDisabled();
    await expect(button(page, "停止影子模式")).toBeDisabled();
    await expect(button(page, "回 HOME")).toBeDisabled();
  } finally {
    gate.resolve();
  }
  await expect(button(page, "停止采集")).toBeEnabled();
  expect(writes).toHaveLength(1);
});

test("影子启停期间禁用回 HOME，跟随中双锁齐全可回位", async ({ page }) => {
  shadowState = "starting";
  await openCollection(page, 375);
  const home = button(page, "回 HOME");
  const tip = page.getByRole("tooltip");
  await expect(home).toBeDisabled();
  await hoverTip(home, /请等待影子模式启动完成后再回 HOME/);
  shadowState = "on";
  await expect(shadowLight(page, "跟随中")).toBeVisible();
  await expect(home).toBeEnabled();
  await expect(tip).toBeHidden();
  await page.mouse.move(1, 1);
  occupied = true;
  await expect(home).toBeDisabled();
  await hoverTip(home, /尚未取得双臂控制权/);
  occupied = false;
  await expect(home).toBeEnabled();
  await page.mouse.move(1, 1);
  homing = true;
  await expect(shadowLight(page, "回位中")).toHaveAttribute(
    "data-state",
    "homing",
  );
  await expect(home).toBeDisabled();
  await expect(button(page, "停止影子模式")).toBeDisabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  await hoverTip(home, /正在回 HOME/);
  homing = false;
  shadowState = "starting";
  await expect(tip).toContainText("请等待影子模式启动完成后再回 HOME");
  shadowState = "stopping";
  await expect(tip).toContainText("请等待影子模式停止后再回 HOME");
  await expect(home).toBeDisabled();
  shadowState = "off";
  await expect(home).toBeEnabled();
  await expect(tip).toBeHidden();
  expect(writes).toEqual([]);
});

test("影子回位确认期间控制锁变化后不能复用旧确认", async ({ page }) => {
  shadowState = "on";
  gripper = { gripper_mode: "observe" };
  await openCollection(page);
  await button(page, "回 HOME").click();
  const dialog = page.getByRole("dialog");
  const confirm = button(page, "确认回 HOME");
  await expect(confirm).toBeEnabled();
  await expect(dialog).toContainText("回位时暂停跟随");
  await expect(dialog).not.toContainText(/卸力|重新使能/);
  occupied = true;
  await expect(dialog.getByRole("alert")).toContainText("现场状态已变化");
  await expect(confirm).toBeDisabled();
  occupied = false;
  await expect(
    page.locator("button").filter({ hasText: /^回 HOME$/ }),
  ).toBeEnabled();
  await expect(confirm).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(writes).toEqual([]);
});

test("回 HOME 确认期间影子启动，停止后旧确认仍失效", async ({ page }) => {
  gripper = { gripper_mode: "follow", gripper_managed: true };
  await openCollection(page);
  const confirm = button(page, "确认回 HOME");
  await button(page, "回 HOME").click();
  await expect(confirm).toBeEnabled();
  shadowState = "on";
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("现场状态已变化");
  await expect(confirm).toBeDisabled();
  await expect(dialog).not.toContainText(/卸力|重新使能|暂停跟随/);
  shadowState = "off";
  await expect(page.locator('[data-state="off"][role="img"]')).toBeAttached();
  await expect(confirm).toBeDisabled();
  await page.keyboard.press("Escape");
  await button(page, "回 HOME").click();
  await expect(confirm).toBeEnabled();
  await page.keyboard.press("Escape");
  expect(writes).toEqual([]);
});

test("影子模式切换和异常时更新信号灯并禁止采集", async ({ page }) => {
  shadowState = "starting";
  await openCollection(page);
  const toggle = page.getByRole("button", { name: /影子模式/ });
  await expect(shadowLight(page, "启动中")).toBeVisible();
  await expect(toggle).toBeDisabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  shadowState = "stopping";
  await expect(shadowLight(page, "停止中")).toBeVisible();
  await expect(toggle).toBeDisabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  shadowState = "error";
  await expect(shadowLight(page, "异常")).toBeVisible();
  await expect(button(page, "开始采集")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("采集服务失联时禁用操作，不回退到模拟采集，恢复后只读重连", async ({
  page,
}) => {
  await openCollection(page);
  await expect(button(page, "开始影子模式")).toBeEnabled();
  offline = true;
  await expect(shadowLight(page, "状态未知")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "开始影子模式", disabled: false }),
  ).toHaveCount(0);
  await expect(button(page, "开始模拟采集")).toHaveCount(0);
  await expect(page.getByText("现场模式", { exact: true })).toBeVisible();
  offline = false;
  await expect(button(page, "开始影子模式")).toBeEnabled({ timeout: 10000 });
  expect(writes).toEqual([]);
});

test("外部占锁禁用影子与回 HOME，画面未就绪时不能采集", async ({ page }) => {
  occupied = true;
  await openCollection(page);
  await expect(button(page, "开始影子模式")).toBeDisabled();
  await expect(button(page, "回 HOME")).toBeDisabled();
  shadowState = "on";
  ready = occupied = false;
  await expect(button(page, "停止影子模式")).toBeEnabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  ready = true;
  await expect(button(page, "开始采集")).toBeEnabled();
  expect(writes).toEqual([]);
});

test("状态页显示 WEB_MODE，关节接口保留原始控制来源", async ({
  page,
  request,
}) => {
  arms.left.control_mode = "ETHERNET_CONTROL_MODE";
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const state = page.getByRole("region", { name: "运动状态" });
  await expect(state.locator('dt:has-text("控制模式") + dd')).toHaveText(
    "WEB_MODE",
  );
  await expect(state).not.toContainText("ETHERNET_CONTROL_MODE");
  const response = await request.get("/api/arms/left/joints");
  expect((await response.json()).control_mode).toBe("ETHERNET_CONTROL_MODE");
  await button(page, "右臂（主臂）").click();
  await expect(state.locator('dt:has-text("控制模式") + dd')).toHaveText(
    "CAN_CTRL",
  );
  expect(writes).toEqual([]);
});

test("双臂共用 SDK 自动切换配置，只读展示并区分未知状态", async ({ page }) => {
  await openCollection(page, 375);
  const panel = page.getByRole("region", { name: "控制面板" });
  const setting = panel.getByRole("img", { name: /SDK 自动切换运动模式/ });
  await expect(panel).not.toContainText(
    /自动切换|启动条件|模式就绪|False|True/,
  );
  await expect(setting).toHaveAccessibleName(/关闭 .*False/);
  await expect(panel.getByRole("switch")).toHaveCount(0);
  await hoverTip(setting, /关闭 .*False/);
  const tip = page.getByRole("tooltip");
  autoMode = true;
  await expect(setting).toHaveAccessibleName(/开启 .*True/);
  await expect(tip).toContainText(/开启 .*True/);
  autoMode = undefined;
  await expect(setting).toHaveAccessibleName(/未知/);
  await expect(tip).toContainText("未知");
  autoMode = false;
  await expect(setting).toHaveAccessibleName(/关闭 .*False/);
  await expect(tip).toContainText(/关闭 .*False/);
  expect(writes).toEqual([]);
});

test("窄屏悬停 SDK 与状态灯快速显示提示，移出或 Esc 后关闭", async ({
  page,
}) => {
  arms.left.control_mode = "ETHERNET_CONTROL_MODE";
  await openCollection(page, 320);
  const panel = page.getByRole("region", { name: "控制面板" });
  const tip = page.getByRole("tooltip");
  await expect(tip).toBeHidden();
  await hoverTip(
    panel.getByRole("img", { name: /SDK 自动切换运动模式/ }),
    /SDK 自动切换运动模式.*关闭.*False/s,
  );
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  for (const [target, message] of [
    [panel.getByRole("img", { name: /请切换至 CAN/ }), /请切换至 CAN/],
    [panel.getByRole("img", { name: /模式就绪/ }), /模式就绪/],
    [shadowLight(page, "未开启"), /未开启/],
    [button(page, "回 HOME"), /请切换至 CAN/],
    [button(page, "开始影子模式"), /请切换至 CAN/],
  ] as const) {
    await hoverTip(target, message);
    await page.mouse.move(1, 1);
    await expect(tip).toBeHidden();
  }
  await expect(button(page, "回 HOME")).toBeDisabled();
  await expect(button(page, "开始影子模式")).toBeDisabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("键盘焦点从状态灯移至初始化图标时更新提示，离开后关闭", async ({
  page,
}) => {
  arms.right.mode_feedback = "MOVE_J";
  await openCollection(page);
  const light = page.getByRole("img", { name: /请切换至 MOVE_MIT/ });
  const tip = page.getByRole("tooltip");
  await expect(light).toBeVisible();
  await light.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(light).toBeFocused();
  await expect(tip).toContainText("请切换至 MOVE_MIT");
  await page.keyboard.press("Tab");
  await expect(modeButton(page, "right", "初始化机械臂")).toBeFocused();
  await expect(tip).toContainText("初始化机械臂");
  await page.keyboard.press("Tab");
  await expect(tip).toBeHidden();
  expect(writes).toEqual([]);
});

test("切换弹窗的风险提示和勾选说明各占一行且未溢出", async ({ page }) => {
  await openCollection(page);
  await modeButton(page, "left", "MOVE_J").click();
  const dialog = page.getByRole("dialog");
  const warning = dialog.getByText(/机械臂可能下坠或移动/);
  const check = dialog
    .locator("label")
    .filter({ has: page.getByRole("checkbox") });
  for (const width of [1280, 484, 375, 360, 320]) {
    await page.setViewportSize({ width, height: 810 });
    for (const row of [warning, check]) {
      const fits = await row.evaluate(
        (node) =>
          node.scrollWidth <= node.clientWidth &&
          node.scrollHeight <=
            Math.ceil(parseFloat(getComputedStyle(node).lineHeight)),
      );
      expect(fits, `弹窗所在视口宽度 ${width}px`).toBe(true);
    }
  }
  await page.keyboard.press("Escape");
  expect(writes).toEqual([]);
});

test("控制面板只对选中臂提交一次已确认的组合切换，切换后不自动启动", async ({
  page,
}) => {
  arms.left.control_mode = "ETHERNET_CONTROL_MODE";
  arms.left.mode_feedback = "MOVE_J";
  await openCollection(page, 375);
  const panel = page.getByRole("region", { name: "控制面板" });
  const controls = page.getByRole("region", { name: "采集控制" });
  await expect(panel).toBeVisible();
  const bounds = await panel.boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(
    (await controls.boundingBox())!.y,
  );
  await expect(modeButton(page, "left", "WEB")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(modeButton(page, "left", "MOVE_J")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "回 HOME")).toBeDisabled();
  await expect(button(page, "开始影子模式")).toBeDisabled();
  await modeButton(page, "left", "CAN").click();
  const dialog = page.getByRole("dialog", { name: /左臂（从臂）/ });
  await dialog.getByRole("button", { name: "MOVE_MIT", exact: true }).click();
  await expect(button(page, "确认切换")).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  expect(writes).toEqual([]);
  const reply = page.waitForResponse(
    (res) =>
      res.request().method() === "POST" &&
      res.url().endsWith("/api/arms/left/mode"),
  );
  await button(page, "确认切换").click();
  expect((await reply).status()).toBe(200);
  await expect(dialog).toBeHidden();
  await expect(modeButton(page, "left", "CAN")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(modeButton(page, "left", "MOVE_MIT")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "开始影子模式")).toBeEnabled();
  await expect(button(page, "回 HOME")).toBeEnabled();
  expect(writes).toEqual([
    {
      path: "/api/arms/left/mode",
      body: {
        expected_control_mode: "ETHERNET_CONTROL_MODE",
        expected_mode_feedback: "MOVE_J",
        control_mode: "CAN_CTRL",
        mode_feedback: "MOVE_MIT",
        speed_percent: 50,
        confirmed: true,
      },
    },
  ]);
});

test("右臂取消切换不发指令，人工确认期间控制来源变化后禁用提交", async ({
  page,
}) => {
  await openCollection(page);
  await modeButton(page, "right", "WEB").click();
  const dialog = page.getByRole("dialog", { name: /右臂（主臂）/ });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await modeButton(page, "right", "MOVE_J").click();
  await dialog.getByRole("checkbox").check();
  await expect(button(page, "确认切换")).toBeEnabled();
  arms.right.control_mode = "ETHERNET_CONTROL_MODE";
  await expect(button(page, "确认切换")).toBeDisabled();
  arms.right.control_mode = "CAN_CTRL";
  await page.waitForResponse(
    async (response) =>
      response.url().endsWith("/api/arms/right/joints") &&
      (await response.json()).control_mode === "CAN_CTRL",
  );
  await expect(button(page, "确认切换")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(modeButton(page, "right", "CAN")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(writes).toEqual([]);
});

test("演示模式左臂切到 CAN + MOVE_J 后可直接回 HOME 和跟随", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:3210/collection");
  await modeButton(page, "left", "MOVE_J").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox").check();
  await button(page, "确认切换").click();
  await expect(dialog).toBeHidden();
  await expect(modeButton(page, "left", "MOVE_J")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "回 HOME")).toBeEnabled();
  await expect(button(page, "开始影子模式")).toBeEnabled();
  expect(writes).toEqual([]);
});

test("双臂须为 CAN，右臂须为 MOVE_MIT，影子模式还需七轴差不超过 3°", async ({
  page,
}) => {
  arms.left.mode_feedback = "MOVE_J";
  arms.left.control_mode = "ETHERNET_CONTROL_MODE";
  await openCollection(page);
  const home = button(page, "回 HOME");
  const follow = button(page, "开始影子模式");
  await expect(modeButton(page, "left", "WEB")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(home).toBeDisabled();
  await expect(follow).toBeDisabled();
  await expect(button(page, "关闭预览")).toBeEnabled();
  await button(page, "设置 HOME 点").click();
  await expect(page.getByLabel("J1 HOME 角度", { exact: true })).toBeEditable();
  await page.keyboard.press("Escape");
  arms.left.control_mode = "CAN_CTRL";
  arms.right.mode_feedback = "MOVE_J";
  await expect(modeButton(page, "right", "MOVE_J")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(home).toBeDisabled();
  await expect(follow).toBeDisabled();
  await hoverTip(follow, /请切换至 MOVE_MIT/);
  await expect(page.getByRole("tooltip")).not.toContainText("回 HOME");
  arms.right.mode_feedback = "MOVE_MIT";
  arms.left.j1 = 3.01;
  await expect(home).toBeEnabled();
  await expect(follow).toBeDisabled();
  await expect(page.getByRole("main")).not.toContainText(
    /J1 相差|回 HOME 校正/,
  );
  const tip = page.getByRole("tooltip");
  await expect(tip.locator("strong")).toHaveText(
    "运动后跟随误差大于 3°，请回 HOME 校正",
  );
  await expect(tip).toContainText("J1 相差 3.01°");
  arms.left.j1 = 3;
  await expect(follow).toBeEnabled();
  await expect(page.getByRole("tooltip")).toBeHidden();
  arms.right.age = 151;
  await expect(follow).toBeDisabled();
  await expect(home).toBeDisabled();
  arms.right.age = 2;
  await expect(follow).toBeEnabled();
  arms.left.startup_issue = "J3 驱动器异常";
  await expect(home).toBeDisabled();
  await expect(follow).toBeDisabled();
  await expect(page.getByRole("img", { name: "J3 驱动器异常" })).toBeVisible();
  arms.left.startup_issue = null;
  arms.left.mode_feedback = "MOVE_P";
  await expect(
    page.getByRole("img", { name: "请切换至 MOVE_J 或 MOVE_MIT" }),
  ).toBeVisible();
  await expect(home).toBeDisabled();
  await expect(follow).toBeDisabled();
  expect(writes).toEqual([]);
});

test("确认开启影子过程中控制来源变化，确认按钮立即失效", async ({ page }) => {
  await openCollection(page);
  await button(page, "开始影子模式").click();
  const confirm = button(page, "确认开启");
  await expect(confirm).toBeEnabled();
  arms.right.control_mode = "ETHERNET_CONTROL_MODE";
  await expect(confirm).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(button(page, "回 HOME")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("丢失单臂反馈禁止启动录制和回位，保留停止录制与停止影子", async ({
  page,
}) => {
  shadowState = "on";
  recording = true;
  arms.left.online = false;
  await openCollection(page);
  await expect(
    page.getByRole("img", { name: "模拟关节反馈中断" }),
  ).toBeVisible();
  await button(page, "停止采集").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "停止影子模式")).toBeEnabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  await expect(button(page, "回 HOME")).toBeDisabled();
  arms.left.online = true;
  await expect(button(page, "开始采集")).toBeEnabled();
  arms.right.mode_feedback = "MOVE_J";
  await expect(button(page, "开始采集")).toBeDisabled();
  await confirmAction(page, "停止影子模式", "确认停止");
  expect(writes.map((w) => w.path)).toEqual([
    "/api/collection/actions/stop",
    "/api/collection/actions/shadow_off",
  ]);
});

const initializePath = "/api/arms/right/initialize";
const initializeConfirmation = { confirmed: true, enable_hold_confirmed: true };

test("双臂的圆形初始化图标在 WEB 左侧，悬停显示操作名称", async ({ page }) => {
  await openCollection(page, 1440);
  for (const side of ["left", "right"] as const) {
    const initialize = modeButton(page, side, "初始化机械臂");
    await expect(initialize).toBeEnabled();
    await expect(initialize).toHaveText("");
    await expect(initialize.locator("svg")).toBeVisible();
    await expect(initialize).toHaveCSS("border-radius", "50%");
    const icon = (await initialize.boundingBox())!;
    const web = (await modeButton(page, side, "WEB").boundingBox())!;
    expect(icon.width).toBe(icon.height);
    expect(icon.x + icon.width).toBeLessThanOrEqual(web.x);
    await hoverTip(initialize, /初始化机械臂/);
    await page.mouse.move(1, 1);
    await expect(page.getByRole("tooltip")).toBeHidden();
  }
  expect(writes).toEqual([]);
});

async function confirmInitialization(page: Page, side: ArmSide) {
  await modeButton(page, side, "初始化机械臂").click();
  const dialog = page.getByRole("dialog", { name: /初始化机械臂/ });
  const submit = button(page, "确认初始化");
  const checks = dialog.getByRole("checkbox");
  await expect(checks).toHaveCount(2);
  await expect(submit).toBeDisabled();
  await checks.first().check();
  await expect(submit).toBeDisabled();
  await checks.last().check();
  await expect(submit).toBeEnabled();
  return { dialog, submit };
}

test("左臂初始化保留双确认，接受持位结束仍反馈 CAN 和 MOVE_J", async ({
  page,
}) => {
  Object.assign(arms.left, {
    mode_feedback: "MOVE_J",
    motion_status: "REACH_TARGET_POS_FAILED",
  });
  initReply = { mode_feedback: "MOVE_J" };
  await openCollection(page, 375);
  const { dialog, submit } = await confirmInitialization(page, "left");
  await expect(dialog).toContainText("CAN / MOVE_J 或 MOVE_MIT");
  await expect(dialog).toContainText("左臂不自动判定关节静止");
  await expect(dialog).toContainText("按七轴实测姿态发送 MIT 指令持位约 1 秒");
  await expect(dialog).toContainText("机械臂静止且已撑稳");
  expect(writes).toEqual([]);
  await submit.click();
  await expect(dialog.getByRole("status")).toContainText("已完成初始化");
  await button(page, "完成").click();
  await expect(modeButton(page, "left", "MOVE_J")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(writes).toEqual([
    { path: "/api/arms/left/initialize", body: initializeConfirmation },
  ]);
});

test("MOVE_J 未到位仍可初始化右臂，双确认后只发送一次并核对模式", async ({
  page,
}) => {
  Object.assign(arms.right, {
    control_mode: "ETHERNET_CONTROL_MODE",
    mode_feedback: "MOVE_J",
    motion_status: "REACH_TARGET_POS_FAILED",
  });
  await openCollection(page, 375);
  await expect(modeButton(page, "right", "CAN")).toBeDisabled();
  await expect(modeButton(page, "right", "MOVE_MIT")).toBeDisabled();
  const { dialog, submit } = await confirmInitialization(page, "right");
  await expect(dialog).toHaveAccessibleName(/右臂（主臂）/);
  await expect(dialog).toContainText("目标模式 · CAN / MOVE_MIT");
  await expect(dialog).not.toContainText("不自动判定关节静止");
  await expect(dialog).toContainText(/急停/);
  await expect(dialog).toContainText(/下坠/);
  await expect(dialog).toContainText("使能七轴");
  await expect(dialog).toContainText("持位约 1 秒");
  await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
  expect(writes).toEqual([]);
  const gate = Promise.withResolvers<void>();
  await page.route("**" + initializePath, async (route) => {
    await gate.promise;
    await route.continue();
  });
  try {
    await submit.evaluate((node: HTMLButtonElement) => {
      node.click();
      node.click();
    });
    await expect(button(page, "初始化中…")).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
  } finally {
    gate.resolve();
  }
  await expect(dialog.getByRole("status")).toContainText("已完成初始化");
  await expect(dialog.getByRole("status")).toContainText("持位已结束");
  await button(page, "完成").click();
  for (const mode of ["CAN", "MOVE_MIT"]) {
    await expect(modeButton(page, "right", mode)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  expect(writes).toEqual([
    { path: initializePath, body: initializeConfirmation },
  ]);
});

test("关节反馈中断可申请初始化，取消确认不发送请求", async ({ page }) => {
  arms.left.online = false;
  await openCollection(page);
  await expect(modeButton(page, "left", "WEB")).toBeDisabled();
  await confirmInitialization(page, "left");
  await page.keyboard.press("Escape");
  expect(writes).toEqual([]);
  const { dialog, submit } = await confirmInitialization(page, "left");
  await expect(dialog).toContainText("暂无关节反馈");
  await submit.click();
  await expect(dialog.getByRole("status")).toContainText("已完成初始化");
  expect(writes).toEqual([
    { path: "/api/arms/left/initialize", body: initializeConfirmation },
  ]);
});

test("控制锁被占用、任务启动或采集状态离线后初始化确认失效", async ({
  page,
}) => {
  await openCollection(page);
  for (const change of [
    () => (occupied = true),
    () => (homing = true),
    () => (shadowState = "on"),
    () => (offline = true),
  ]) {
    const { submit } = await confirmInitialization(page, "left");
    change();
    await expect(submit).toBeDisabled();
    const entry = modeButton(page, "left", "初始化机械臂");
    await expect(entry).toBeDisabled();
    occupied = homing = offline = false;
    shadowState = "off";
    await expect(entry).toBeEnabled();
    await expect(submit).toBeDisabled();
    await page.keyboard.press("Escape");
  }
  expect(writes).toEqual([]);
});

test("初始化失败后不自动重试，同一弹窗不能再次提交", async ({ page }) => {
  refuse = true;
  await openCollection(page);
  const { dialog, submit } = await confirmInitialization(page, "right");
  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText("模拟控制锁已占用");
  await expect(submit).toBeDisabled();
  expect(writes.map((item) => item.path)).toEqual([initializePath]);
});

test("初始化代理只转发同源双确认请求，拒绝旧请求和不符的模式回读", async ({
  request,
  baseURL,
}) => {
  const headers = { Origin: baseURL! };
  const post = (patch = {}, path = initializePath) =>
    request.post(path, {
      headers,
      data: { ...initializeConfirmation, ...patch },
    });
  expect((await request.get(initializePath)).status()).toBe(405);
  expect(
    (
      await request.post(initializePath, {
        headers: { Origin: "https://example.org" },
        data: initializeConfirmation,
      })
    ).status(),
  ).toBe(403);
  expect((await post({}, "/api/arms/both/initialize")).status()).toBe(400);
  expect((await post({}, initializePath + "?confirm=1")).status()).toBe(400);
  for (const patch of [
    { confirmed: false },
    { confirmed: 1 },
    { enable_hold_confirmed: undefined },
    { enable_hold_confirmed: undefined, power_off_confirmed: true },
    { power_off_confirmed: true },
    { enable_hold_confirmed: false },
    { enable_hold_confirmed: "true" },
    { speed_percent: 50 },
    { control_mode: "CAN_CTRL" },
  ]) {
    expect((await post(patch)).status()).toBe(400);
  }
  expect(writes).toEqual([]);
  const invalidReplies = [
    { side: "left" },
    { initialized: false },
    { initialized: 1 },
    {
      initialized: undefined,
      control_mode: undefined,
      mode_feedback: undefined,
      reset_sent: true,
    },
    { control_mode: "ETHERNET_CONTROL_MODE" },
    { mode_feedback: "MOVE_J" },
    { mode_feedback: undefined },
  ];
  for (const invalid of invalidReplies) {
    initReply = invalid;
    expect((await post()).status()).toBe(502);
  }
  expect(writes).toHaveLength(invalidReplies.length);
  initReply = { ignored: "internal" };
  const accepted = await post();
  expect(accepted.status()).toBe(200);
  expect(accepted.headers()["cache-control"]).toContain("no-store");
  expect(await accepted.json()).toEqual({ side: "right", ...initializedArm });

  const leftPath = "/api/arms/left/initialize";
  for (const invalid of [
    { side: "right" },
    { initialized: false },
    { control_mode: "ETHERNET_CONTROL_MODE" },
    { mode_feedback: "MOVE_L" },
    { mode_feedback: undefined },
  ]) {
    initReply = { mode_feedback: "MOVE_J", ...invalid };
    expect((await post({}, leftPath)).status()).toBe(502);
  }
  initReply = { mode_feedback: "MOVE_J" };
  const left = await post({}, leftPath);
  expect(left.status()).toBe(200);
  expect(await left.json()).toEqual({
    side: "left",
    ...initializedArm,
    mode_feedback: "MOVE_J",
  });
});
