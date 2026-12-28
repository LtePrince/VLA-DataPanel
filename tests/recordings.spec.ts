import { expect, test, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import { recordingApi } from "../src/lib/api/routes";
import type { RecordingInfo } from "../src/lib/recordings";

const origin = "http://127.0.0.1:3219";
const endpoint = "/api/recordings";
const first = "20261226T100000Z-123456789a";
const second = "20261227T100000Z-0000000002";
const active = "20261228T100000Z-0000000003";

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
const operations: unknown[] = [];
let fail: "list" | "download" | "delete" | null;
const mock = createServer(async (req, res) => {
  const reply = (code: number, value: unknown) =>
    res
      .writeHead(code, { "Content-Type": "application/json" })
      .end(JSON.stringify(value));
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
  const parts = [];
  for await (const part of req) parts.push(part);
  const body = parts.length
    ? JSON.parse(Buffer.concat(parts).toString())
    : null;
  operations.push([req.method, req.url, body]);
  const ids: string[] = body?.session_ids ?? [req.url?.split("/")[3]];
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
