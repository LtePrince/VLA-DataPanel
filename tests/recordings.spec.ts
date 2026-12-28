import { expect, test, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import { recordingApi, replayApi } from "../src/lib/api/routes";
import type { RecordingInfo } from "../src/lib/recordings";
import type { Replay } from "../src/lib/replay";

const origin = "http://127.0.0.1:3219";
const endpoint = "/api/recordings";
const first = "20261226T100000Z-123456789a";
const second = "20261227T100000Z-0000000002";
const active = "20261228T100000Z-0000000003";
const firstFrame = "1798279200000000007";
const lastFrame = "1798279224000000009";
const images = new Map<string, Buffer>();
const frameRequests = new Set<string>();

function detail(row: RecordingInfo) {
  if (
    row.session_id === replay.session_id &&
    ["starting", "running", "stopping"].includes(replay.state)
  )
    return { ...row, can_edit_product: false, can_delete: false };
  if (row.session_id !== second) return row;
  return {
    ...row,
    config: {
      target_hz: 50,
      units: { joints: "rad", depth: "mm" },
      home: {
        name: "camdown_20261202",
        label: "相机朝下 HOME",
        home_deg: [-90, -63.85, 0, 110.23, 0, 0, 8.62],
        via_deg: [-90, -72.08, 0, 109.45, 0, 0, 17.64],
      },
    },
  };
}

function record(id: string, day: number): RecordingInfo {
  const started_ns = Date.UTC(2026, 11, day, 10) * 1e6;
  return {
    session_id: id,
    started_ns,
    ended_ns: started_ns + 25e9,
    duration_s: 25,
    samples: 1234,
    size_bytes: 1048576,
    status: "complete",
    error: null,
    downloading: false,
    can_download: true,
    can_delete: true,
  };
}

let rows: RecordingInfo[];
const idle: Replay = {
  state: "idle",
  session_id: null,
  job_id: null,
  sent: 0,
  total: 0,
  error: null,
};
const job = "a".repeat(32);
let replay: Replay;
const operations: unknown[] = [];
let fail:
  | "list"
  | "download"
  | "delete"
  | "playback"
  | "conflict"
  | "receipt"
  | "offline"
  | null;
const mock = createServer(async (req, res) => {
  const reply = (code: number, value: unknown) =>
    res
      .writeHead(code, { "Content-Type": "application/json" })
      .end(JSON.stringify(value));
  if (req.url === replayApi && req.method === "GET")
    return fail === "offline" ? reply(503, {}) : reply(200, replay);
  if (req.url === endpoint && req.method === "GET") {
    if (fail === "list") return reply(503, { detail: "采集磁盘不可用" });
    return reply(200, {
      recordings: rows,
      disk: {
        total_bytes: 1e12,
        free_bytes: 4e11,
        used_bytes: 6e11,
      },
    });
  }
  const [, , , id, action, camera, stamp] = req.url?.split("/") ?? [];
  const row = rows.find((item) => item.session_id === id);
  if (req.method === "GET" && row) {
    if (!action) return reply(200, detail(row));
    if (action === "playback") {
      if (fail === "playback") return reply(409, { detail: "录像索引缺失" });
      if (id === second) {
        // 各路接收时间独立于采样时间，重复帧和空帧均不增加帧数。
        const a = firstFrame;
        const b = String(BigInt(a) + 33_333_333n);
        const c = String(BigInt(a) + 66_666_667n);
        const d = String(BigInt(a) + 100_000_000n);
        return reply(200, {
          session_id: id,
          duration_ms: 120,
          frames: [
            { at_ms: 0, wrist: a, gemini: a, depth: a },
            { at_ms: 40, wrist: b, gemini: a, depth: null },
            { at_ms: 80, wrist: c, gemini: c, depth: a },
            { at_ms: 100, wrist: d, gemini: c, depth: d },
          ],
        });
      }
      return reply(200, {
        session_id: id,
        duration_ms: 25000,
        frames: [
          {
            at_ms: 0,
            wrist: firstFrame,
            gemini: firstFrame,
            depth: firstFrame,
          },
          {
            at_ms: 24000,
            wrist: lastFrame,
            gemini: lastFrame,
            depth: lastFrame,
          },
        ],
      });
    }
    if (action === "frames") {
      frameRequests.add(`${camera}/${stamp}`);
      const frame = images.get(stamp);
      if (!frame) return reply(404, { detail: "画面不存在" });
      res.writeHead(200, { "Content-Type": "image/jpeg" }).end(frame);
      return;
    }
  }
  const parts = [];
  for await (const part of req) parts.push(part);
  const body = parts.length
    ? JSON.parse(Buffer.concat(parts).toString())
    : null;
  operations.push([req.method, req.url, body]);
  if (req.url === replayApi + "/start" && req.method === "POST") {
    if (fail === "conflict") return reply(409, { detail: "影子模式占用左臂" });
    replay = {
      ...idle,
      state: "starting",
      session_id: body.session_id,
      job_id: job,
    };
    return reply(
      202,
      fail === "receipt" ? { ...replay, session_id: second } : replay,
    );
  }
  if (req.url === replayApi + "/stop" && req.method === "POST") {
    if (body.job_id !== replay.job_id)
      return reply(409, { detail: "回放任务已变更" });
    replay = { ...replay, state: "stopping" };
    return reply(202, replay);
  }
  if (action === "product" && req.method === "PUT" && row) {
    if (!row.can_edit_product)
      return reply(409, { detail: "该记录暂不可编辑" });
    row.product = body.product;
    return reply(200, detail(row));
  }
  const ids: string[] = body?.session_ids ?? [id];
  if (req.url?.endsWith("/download")) {
    if (fail === "download") return reply(409, { detail: "记录正在保存" });
    const name = ids.length === 1 ? ids[0] : "recordings-" + ids.length;
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}.zip"`,
    });
    res.write("PK");
    res.end("fixture");
    return;
  }
  if (req.method !== "DELETE" && req.url !== endpoint + "/delete")
    return reply(404, { detail: "未知请求" });
  if (fail === "delete") return reply(409, { detail: "所选采集记录正在下载" });
  rows = rows.filter((row) => !ids.includes(row.session_id));
  reply(200, { deleted: ids });
});

test.use({ baseURL: origin, timezoneId: "UTC" });
test.beforeAll(async () => {
  await once(mock.listen(3220, "127.0.0.1"), "listening");
});
test.afterAll(async () => {
  mock.closeAllConnections();
  await new Promise<void>((resolve) => mock.close(() => resolve()));
});
test.beforeEach(() => {
  fail = null;
  replay = idle;
  frameRequests.clear();
  operations.length = 0;
  rows = [
    {
      ...record(active, 28),
      status: "saving",
      can_download: false,
      can_delete: false,
    },
    { ...record(second, 27), status: "incomplete", error: "相机画面已过期" },
    record(first, 26),
  ];
});

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test.describe("数据详情", () => {
  test.beforeEach(async ({ page }) => {
    rows[2].can_edit_product = true;
    // 两个尺寸不同的 JPEG 可验证跳转后实际解码的画面，时间戳必须精确到个位。
    const frames = await page.evaluate(() =>
      [16, 32].map((width) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = 9;
        return canvas.toDataURL("image/jpeg").split(",")[1];
      }),
    );
    images.set(firstFrame, Buffer.from(frames[0], "base64"));
    images.set(lastFrame, Buffer.from(frames[1], "base64"));
  });

  test("旧记录可从列表打开，保存和清除商品标签后刷新仍然生效", async ({
    page,
  }) => {
    await page.goto("/data");
    await expect(
      page.getByRole("columnheader", { name: "采样数" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "详情 " + first }).click();
    await expect(page).toHaveURL(origin + "/data/" + first);
    await expect(page.getByRole("heading", { name: "数据详情" })).toBeVisible();
    await expect(page.getByText(/HOME 备份/)).toHaveCount(0);
    const select = page.getByRole("combobox", { name: "商品标签" });
    await expect(select).toHaveValue("");
    const path = endpoint + "/" + first + "/product";
    const tag = { id: "P003", name: "汤米线" };
    for (const product of [tag, null]) {
      await select.selectOption(product?.id ?? "");
      const saved = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          response.url().endsWith("/product"),
      );
      await button(page, "保存标签").click();
      expect((await saved).status()).toBe(200);
      await page.reload();
      await expect(select).toHaveValue(product?.id ?? "");
    }
    expect(operations).toEqual([
      ["PUT", path, { product: tag }],
      ["PUT", path, { product: null }],
    ]);
    await page.getByRole("link", { name: "返回列表" }).click();
    await expect(page).toHaveURL(origin + "/data");
  });

  test("采集信息分栏展示相机归档帧率、双臂采样配置和商品标签", async ({
    page,
  }) => {
    rows[1].can_edit_product = true;
    await page.goto("/data/" + second);
    const info = page.getByRole("region", { name: "采集信息" });
    const arms = info.getByRole("region", { name: "双臂配置" });
    const editor = info.getByRole("region", { name: "商品标签设置" });
    const columns = arms.locator("dl");
    await expect(columns).toHaveCount(2);
    const sampling = columns.first();
    const replay = columns.last();
    const frequency = sampling
      .locator("div")
      .filter({ hasText: "关节采样频率" });
    await expect(frequency).toContainText("50 Hz");
    await expect(info.getByText("关节采样频率")).toHaveCount(1);
    await expect(
      sampling.locator("div").filter({ hasText: "关节采样单位" }),
    ).toContainText("rad");
    await expect(info.getByText("采样数", { exact: true })).toHaveCount(1);
    const samples = sampling.locator("div").filter({ hasText: "采样数" });
    await expect(samples).toContainText("1234");
    await expect(replay.locator("dt")).toHaveText("左臂关节回放");
    await expect(
      replay.getByRole("button", { name: "Replay", exact: true }),
    ).toBeDisabled();
    for (const [label, hz] of [
      ["腕部相机", "30 Hz"],
      ["Gemini 彩色", "15 Hz"],
      ["Gemini 深度", "10 Hz"],
    ]) {
      await expect(
        info.locator("dl > div").filter({ hasText: label }),
      ).toContainText(hz);
    }
    await expect(info).toContainText("mm");
    await expect(info.getByRole("table")).toHaveCount(0);
    await expect(info).not.toContainText(
      /主臂|从臂|HOME|manifest\.json|途经点|camdown_20261202|-63\.85|-72\.08/,
    );
    const select = editor.getByRole("combobox", { name: "商品标签" });
    const save = editor.getByRole("button", { name: "保存标签" });
    await select.selectOption("P003");
    await save.click();
    await expect(editor.getByText("商品标签已保存")).toBeVisible();
    await expect(frequency).toContainText("50 Hz");
    await expect(samples).toContainText("1234");
    await page.setViewportSize({ width: 375, height: 812 });
    await arms.scrollIntoViewIfNeeded();
    await expect(frequency).toBeInViewport();
    await editor.scrollIntoViewIfNeeded();
    await expect(select).toBeInViewport();
    await expect(save).toBeInViewport();
    expect(await info.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  });

  test("详情页下载当前记录的 ZIP，下载失败留在原页，保存中禁用下载", async ({
    page,
  }) => {
    const info = page.getByRole("region", { name: "采集信息" });
    const download = info.getByRole("button", { name: "下载", exact: true });
    await page.goto("/data/" + active);
    await expect(download).toBeDisabled();
    await page.goto("/data/" + first);
    const pending = page.waitForEvent("download");
    await download.click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(first + ".zip");
    expect(await file.failure()).toBeNull();
    expect(operations).toEqual([
      ["GET", `${endpoint}/${first}/download`, null],
    ]);
    fail = "download";
    await download.click();
    await expect(info.getByRole("alert")).toContainText("记录正在保存");
    await expect(page).toHaveURL(origin + "/data/" + first);
  });

  test("三路回放与采集预览同布局，放大后按 Esc 恢复", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/data/" + first);
    const wrist = button(page, "放大腕部相机");
    const color = button(page, "放大Gemini 彩色");
    const depth = button(page, "放大Gemini 深度");
    const bounds = () =>
      Promise.all(
        [wrist, color, depth].map(async (view) => (await view.boundingBox())!),
      );

    await depth.click();
    await expect(wrist).toBeHidden();
    await button(page, "恢复三路画面").press("Escape");
    await expect(wrist).toBeVisible();
    const [left, topRight, bottomRight] = await bounds();
    expect(left.x + left.width).toBeLessThan(topRight.x);
    expect(left.y).toBeCloseTo(topRight.y, 0);
    expect(topRight.x).toBeCloseTo(bottomRight.x, 0);
    expect(topRight.y + topRight.height).toBeLessThan(bottomRight.y);
    expect(left.y + left.height).toBeCloseTo(
      bottomRight.y + bottomRight.height,
      0,
    );

    await page.setViewportSize({ width: 640, height: 812 });
    const [top, lowerLeft, lowerRight] = await bounds();
    expect(top.y + top.height).toBeLessThan(lowerLeft.y);
    expect(lowerLeft.y).toBeCloseTo(lowerRight.y, 0);
    expect(lowerLeft.x + lowerLeft.width).toBeLessThan(lowerRight.x);
    expect(top.x + top.width).toBeCloseTo(lowerRight.x + lowerRight.width, 0);
  });

  test("窄屏可播放和暂停，拖到片尾三路画面同步更新，旧记录缺少关节配置不能实机回放", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/data/" + first);
    const replay = button(page, "Replay");
    const progress = page.getByRole("slider", { name: "回放进度" });
    const checkImages = async (width: number) => {
      for (const name of ["腕部相机", "Gemini 彩色", "Gemini 深度"]) {
        const image = page.getByAltText(name, { exact: true });
        await expect(image).toBeVisible();
        await expect(image).toHaveJSProperty("naturalWidth", width);
      }
    };
    await expect(replay).toBeDisabled();
    await checkImages(16);
    await button(page, "播放").click();
    await expect
      .poll(async () => Number(await progress.inputValue()))
      .toBeGreaterThan(0);
    await button(page, "暂停").click();
    await expect(button(page, "播放")).toBeEnabled();
    await progress.press("End");
    await checkImages(32);
    for (const camera of ["wrist", "gemini", "depth"]) {
      expect(frameRequests.has(`${camera}/${firstFrame}`)).toBe(true);
      expect(frameRequests.has(`${camera}/${lastFrame}`)).toBe(true);
    }
    await expect(replay).toBeDisabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    expect(operations).toEqual([]);
  });

  test("缺少录像时保留记录信息，显示上游原因", async ({ page }) => {
    fail = "playback";
    await page.goto("/data/" + first);
    await expect(page.getByText(/录像索引缺失/)).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "商品标签" }),
    ).toBeEnabled();
    await expect(button(page, "Replay")).toBeDisabled();
    expect(operations).toEqual([]);
  });
});

test.describe("左臂实机回放", () => {
  test.beforeEach(() => {
    rows[2].config = { target_hz: 50, units: { joints: "rad" } };
  });

  async function confirm(page: Page) {
    await page.goto("/data/" + first);
    await button(page, "Replay").click();
    const dialog = page.getByRole("dialog", { name: "左臂关节回放" });
    await expect(dialog).toContainText("50 Hz");
    await expect(dialog).toContainText("0 夹取、1 张开");
    await expect(dialog).toContainText("首帧");
    const start = button(page, "确认回放");
    await expect(start).toBeDisabled();
    await dialog.getByRole("checkbox").check();
    await start.click();
  }

  test("实机回放须重新确认，启动后跨页保留进度和停止入口", async ({ page }) => {
    rows[2].can_edit_product = true;
    await page.goto("/data/" + first);
    await button(page, "Replay").click();
    await page.getByRole("checkbox").check();
    await button(page, "取消").click();
    expect(operations).toEqual([]);
    await confirm(page);
    const stop = button(page, "停止回放");
    await expect(stop).toBeEnabled();
    await expect(button(page, "Replay")).toBeDisabled();
    await expect(
      page.getByRole("combobox", { name: "商品标签" }),
    ).toBeDisabled();
    await expect(button(page, "下载")).toBeEnabled();
    replay = { ...replay, state: "running", sent: 250, total: 1234 };
    await expect(
      page.getByRole("progressbar", { name: "左臂回放进度" }),
    ).toHaveAttribute("value", "250");
    await page.getByRole("link", { name: "模型版本管理" }).click();
    await expect(page).toHaveURL(origin + "/models");
    await expect(stop).toBeInViewport();
    await stop.click();
    await expect(button(page, "正在停止")).toBeDisabled();
    replay = { ...replay, state: "stopped" };
    await expect(page.getByText("左臂 · 回放已停止")).toBeVisible();
    await button(page, "关闭回放提示").click();
    await expect(stop).toHaveCount(0);
    expect(operations).toEqual([
      ["POST", replayApi + "/start", { session_id: first, confirmed: true }],
      ["POST", replayApi + "/stop", { job_id: job }],
    ]);
  });

  test("记录频率或单位不符时禁止启动，视频进度独立", async ({ page }) => {
    for (const [hz, unit] of [
      [30, "rad"],
      [50, "deg"],
    ] as const) {
      rows[2].config = { target_hz: hz, units: { joints: unit } };
      await page.goto("/data/" + first);
      await expect(button(page, "Replay")).toBeDisabled();
      await expect(button(page, "播放")).toBeEnabled();
    }
    expect(operations).toEqual([]);
  });

  test("状态未知时禁止启动，控制冲突原样提示且不重发", async ({ page }) => {
    fail = "offline";
    await page.goto("/data/" + first);
    await expect(button(page, "Replay")).toHaveAttribute(
      "data-tooltip",
      /正在重连/,
    );
    fail = "conflict";
    await confirm(page);
    await expect(
      page
        .getByRole("complementary", { name: "左臂回放控制" })
        .getByRole("alert"),
    ).toContainText("影子模式占用左臂");
    await expect(button(page, "Replay")).toBeEnabled();
    expect(operations).toHaveLength(1);
  });

  test("启动回执不匹配时仅复查，刷新后恢复停止入口，失联仍可按原任务停止", async ({
    page,
  }) => {
    rows[2].can_edit_product = true;
    fail = "receipt";
    await confirm(page);
    await expect(
      page
        .getByRole("complementary", { name: "左臂回放控制" })
        .getByRole("alert"),
    ).toContainText("回放指令结果未确认");
    const stop = button(page, "停止回放");
    await expect(stop).toBeEnabled();
    await page.reload();
    await expect(stop).toBeEnabled();
    fail = "offline";
    await expect(
      page
        .getByRole("complementary", { name: "左臂回放控制" })
        .getByRole("alert"),
    ).toContainText("正在重连");
    await stop.click();
    await expect(button(page, "正在停止")).toBeDisabled();
    const select = page.getByRole("combobox", { name: "商品标签" });
    await expect(select).toBeDisabled();
    fail = null;
    replay = { ...replay, state: "failed", error: "左臂反馈超时" };
    await expect(select).toBeEnabled();
    await expect(
      page
        .getByRole("complementary", { name: "左臂回放控制" })
        .getByRole("alert"),
    ).toContainText("左臂反馈超时");
    expect(operations).toEqual([
      ["POST", replayApi + "/start", { session_id: first, confirmed: true }],
      ["POST", replayApi + "/stop", { job_id: job }],
    ]);
  });

  test("其它记录正在回放时禁用 Replay，任务完成后恢复", async ({ page }) => {
    replay = {
      ...idle,
      session_id: second,
      job_id: job,
      state: "running",
      sent: 3,
      total: 5,
    };
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/data/" + first);
    await expect(button(page, "停止回放")).toBeInViewport();
    await expect(button(page, "Replay")).toBeDisabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    replay = { ...replay, state: "completed", sent: 5 };
    await expect(page.getByText("左臂 · 回放已完成")).toBeVisible();
    await expect(button(page, "Replay")).toBeEnabled();
    expect(operations).toEqual([]);
  });

  test("回放代理拒绝跨源、非法会话、缺少现场确认和自定义控制字段", async ({
    request,
  }) => {
    const start = { session_id: first, confirmed: true };
    const submit = (action: string, data: unknown, source = origin) =>
      request.post(replayApi + "/" + action, {
        data,
        headers: { Origin: source },
      });
    expect((await submit("start", start, "https://example.org")).status()).toBe(
      403,
    );
    for (const data of [
      { session_id: first },
      { ...start, confirmed: false },
      { ...start, session_id: "bad" },
      { ...start, hz: 30 },
      { ...start, side: "right" },
    ])
      expect((await submit("start", data)).status()).toBe(400);
    expect((await submit("stop", { job_id: "bad" })).status()).toBe(400);
    expect(
      (await submit("stop", { job_id: job, session_id: first })).status(),
    ).toBe(400);
    expect((await submit("resume", start)).status()).toBe(400);
    expect((await request.get(replayApi + "?side=right")).status()).toBe(400);
    expect(operations).toEqual([]);
  });
});

test("代理拦截跨源写入、未知商品和非法帧地址", async ({ request }) => {
  const base = recordingApi.list + "/" + first;
  const url = base + "/product";
  const product = { id: "P002", name: "牛肉粥" };
  expect(
    (
      await request.put(url, {
        headers: { Origin: "https://example.org" },
        data: { product },
      })
    ).status(),
  ).toBe(403);
  for (const data of [
    {},
    { product: { id: "P002", name: "午餐肉" } },
    { product: { id: "P005", name: "未知商品" } },
    { product: { ...product, extra: true } },
    { product, session_id: second },
  ]) {
    const result = await request.put(url, {
      headers: { Origin: origin },
      data,
    });
    expect(result.status()).toBeGreaterThanOrEqual(400);
    expect(result.status()).toBeLessThan(500);
  }
  for (const path of [
    recordingApi.list + "/bad-id/playback",
    base + "/frames/other/" + firstFrame,
    base + "/frames/wrist/" + firstFrame + "0",
    base + "/frames/wrist/manifest.json",
  ]) {
    const result = await request.get(path);
    expect(result.status()).toBeGreaterThanOrEqual(400);
    expect(result.status()).toBeLessThan(500);
  }
  expect(frameRequests.size).toBe(0);
  expect(operations).toEqual([]);
});

test("现场数据按日期与状态筛选，保存中的记录不可操作，读取失败不加载演示批次", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/data");
  await expect(button(page, "现场模式")).toBeVisible();
  await expect(page.getByText("相机画面已过期")).toBeVisible();
  await expect(page.getByLabel("选择 " + active)).toBeDisabled();
  await expect(button(page, "删除 " + active)).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "下载 " + active }),
  ).toBeDisabled();
  await expect(page.getByText("3 MiB")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.getByLabel("采集日期").fill("2026-12-26");
  await expect(page.getByText(first)).toBeVisible();
  await expect(page.getByText(second)).toHaveCount(0);
  await button(page, "清除筛选").click();
  await page.getByLabel("采集状态").selectOption("incomplete");
  await expect(page.getByText(second)).toBeVisible();
  await expect(page.getByText(first)).toHaveCount(0);
  fail = "list";
  await button(page, "刷新").click();
  await expect(
    page.getByRole("region", { name: "设备采集数据" }).getByRole("alert"),
  ).toContainText("采集磁盘不可用");
  await expect(button(page, "删除 " + second)).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole("region", { name: "设备采集数据" }).getByRole("alert"),
  ).toContainText("采集磁盘不可用");
  await expect(page.getByText("模拟批次")).toHaveCount(0);
  expect(operations).toEqual([]);
});

test("原生单条和多选下载保留 ZIP 文件名，下载错误在原页显示", async ({
  page,
}) => {
  await page.goto("/data");
  const link = page.getByRole("link", { name: "下载 " + first });
  const single = page.waitForEvent("download");
  await link.click();
  const file = await single;
  expect(file.suggestedFilename()).toBe(first + ".zip");
  expect(await file.failure()).toBeNull();
  await page.getByLabel("全选本页").check();
  const batch = page.waitForEvent("download");
  await button(page, "下载所选").click();
  expect((await batch).suggestedFilename()).toBe("recordings-2.zip");
  expect(operations).toEqual([
    ["GET", `${endpoint}/${first}/download`, null],
    ["POST", endpoint + "/download", { session_ids: [second, first] }],
  ]);
  fail = "download";
  await link.click();
  await expect(
    page.getByRole("region", { name: "设备采集数据" }).getByRole("alert"),
  ).toContainText("记录正在保存");
  await expect(page).toHaveURL(origin + "/data");
});

test("永久删除先核对记录，取消不提交，批量删除后刷新而且跳过保存中的记录", async ({
  page,
}) => {
  await page.goto("/data");
  await button(page, "删除 " + first).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("无法恢复");
  await expect(dialog).toContainText(first);
  await button(page, "取消").click();
  expect(operations).toEqual([]);
  await page.getByLabel("全选本页").check();
  await button(page, "删除所选").click();
  await expect(dialog).toContainText("2 MiB");
  await expect(dialog).toContainText(first);
  await expect(dialog).toContainText(second);
  await expect(dialog).not.toContainText(active);
  await button(page, "确认永久删除").click();
  await expect(page.getByText(first)).toHaveCount(0);
  await expect(page.getByText(second)).toHaveCount(0);
  await expect(page.getByText(active)).toBeVisible();
  expect(operations).toEqual([
    [
      "POST",
      endpoint + "/delete",
      { session_ids: [second, first], confirmed: true },
    ],
  ]);
});

test.describe("采集记录分页", () => {
  test.beforeEach(async () => {
    for (let day = 25; day >= 6; day--) {
      const date = String(day).padStart(2, "0");
      rows.push(record(`202612${date}T100000Z-0000000001`, day));
    }
  });

  test("每页最多十条，全选跳过保存中记录且跨页保留勾选", async ({ page }) => {
    await page.goto("/data");
    const entries = page.getByRole("checkbox", { name: /^选择 / });
    const selectPage = page.getByLabel("全选本页");
    await expect(entries).toHaveCount(10);
    await expect(button(page, "上一页")).toBeDisabled();
    await selectPage.check();
    await expect(page.getByText("已选 9 条")).toBeVisible();
    await expect(page.getByLabel("选择 " + active)).not.toBeChecked();
    await button(page, "下一页").click();
    await expect(entries).toHaveCount(10);
    await expect(selectPage).not.toBeChecked();
    const extra = page.getByLabel("选择 " + rows[10].session_id);
    await extra.check();
    await expect(page.getByText("已选 10 条")).toBeVisible();
    await button(page, "上一页").click();
    await expect(selectPage).toBeChecked();
    await selectPage.uncheck();
    await button(page, "下一页").click();
    await expect(extra).toBeChecked();
    await expect(page.getByText("已选 1 条")).toBeVisible();
    await page.getByLabel("采集状态").selectOption("complete");
    await expect(button(page, "第 1 页")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByText(first)).toBeVisible();
    await expect(button(page, "删除所选")).toBeDisabled();
  });

  test("窄屏可跳至末页，批量删空后回到上一页", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/data");
    await button(page, "第 3 页").click();
    const entries = page.getByRole("checkbox", { name: /^选择 / });
    await expect(entries).toHaveCount(3);
    await expect(button(page, "下一页")).toBeDisabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
    const ids = rows.slice(20).map((row) => row.session_id);
    await page.getByLabel("全选本页").check();
    await button(page, "删除所选").click();
    await button(page, "确认永久删除").click();
    await expect(button(page, "第 2 页")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(entries).toHaveCount(10);
    await expect(button(page, "下一页")).toBeDisabled();
    expect(operations).toEqual([
      ["POST", endpoint + "/delete", { session_ids: ids, confirmed: true }],
    ]);
  });
});

test("单条删除遇到并发占用后显示冲突并保留数据", async ({ page }) => {
  fail = "delete";
  await page.goto("/data");
  await button(page, "删除 " + first).click();
  await button(page, "确认永久删除").click();
  await expect(
    page.getByRole("region", { name: "设备采集数据" }).getByRole("alert"),
  ).toContainText("所选采集记录正在下载");
  await expect(page.getByText(first)).toBeVisible();
  expect(operations).toEqual([
    ["DELETE", endpoint + "/" + first, { confirmed: true }],
  ]);
});

test("越权路径、跨源、重复编号或未确认的请求不会转发", async ({ request }) => {
  const url = recordingApi.delete(first);
  const headers = { Origin: origin };
  expect(
    (
      await request.delete(url, {
        headers: { Origin: "https://example.org" },
        data: { confirmed: true },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.delete(url, { headers, data: { confirmed: false } })
    ).status(),
  ).toBe(400);
  expect((await request.get(recordingApi.list + "?dir=x")).status()).toBe(400);
  for (const session_ids of [[first, first], ["../dir"], []]) {
    expect(
      (
        await request.post(recordingApi.deleteMany, {
          headers,
          data: { session_ids, confirmed: true },
        })
      ).status(),
    ).toBe(400);
  }
  expect(operations).toEqual([]);
});
