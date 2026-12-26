import { expect, test } from "@playwright/test";

const path = "/api/v1/logs";
const center = path + "?source=datacenter";
const live = "http://127.0.0.1:3213";

function entry(id: number, message: string, priority = 6) {
  return {
    cursor: "c" + id,
    timestamp: Date.UTC(2026, 11, 26, 12, 1, id),
    message,
    priority,
  };
}

test("演示环境禁用程序日志，日志接口拒绝跨源请求及额外参数", async ({
  request,
}) => {
  const demo = await request.get(center);
  expect(demo.status()).toBe(503);
  expect(demo.headers()["cache-control"]).toContain("no-store");

  for (const url of [
    path + "?source=other",
    center + "&source=datapanel",
    center + "&unit=other.service",
    center + "&before=c1&after=c2",
    center + "&before=c1&before=c2",
    center + "&after=--all%20--user",
  ]) {
    const response = await request.get(live + url);
    expect(response.status(), url).toBe(400);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
  const crossSite = await request.get(live + center, {
    headers: { Origin: "https://example.org" },
  });
  expect(crossSite.status()).toBe(403);
  expect((await request.post(live + center)).status()).toBe(405);
  expect((await request.head(live + center)).status()).toBe(405);
});

test("日志按游标补齐历史并增量刷新，暂停后可从原位置继续", async ({ page }) => {
  await page.clock.install();
  const polls: string[] = [];
  let resumed = false;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const before = params.get("before");
      const after = params.get("after");
      if (after) polls.push(after);
      const entries = [];
      if (!after && !before)
        entries.push(entry(2, "开始张开"), entry(3, "第一次回读"));
      if (before === "c2") entries.push(entry(1, "收到松开反馈"));
      if (after === "c3") entries.push(entry(4, "第二次回读"));
      if (after === "c4" && resumed) entries.push(entry(5, "第三次回读"));
      await route.fulfill({ json: { entries, hasMore: !after && !before } });
    },
  );
  await page.goto(live + "/logs");
  const main = page.getByRole("main");
  await expect(main).toContainText("第二次回读");
  expect(polls[0]).toBe("c3");
  await main.getByRole("button", { name: /更早/ }).click();
  await expect(main).toContainText(
    /收到松开反馈[\s\S]*开始张开[\s\S]*第一次回读[\s\S]*第二次回读/,
  );

  await main.getByRole("button", { name: /暂停/ }).click();
  const resume = main.getByRole("button", { name: /继续/ });
  await expect(resume).toBeVisible();
  const count = polls.length;
  await page.clock.fastForward(10_000);
  expect(polls).toHaveLength(count);
  resumed = true;
  await resume.click();
  await expect(main).toContainText("第三次回读");
  expect(polls[count]).toBe("c4");
  await expect(main.getByText("第二次回读")).toHaveCount(1);
});

test("窄屏展示完整多行原文，可搜索并切换程序日志来源", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 820 });
  const trace =
    'Traceback (most recent call last):\n  <img src="x">\nTimeoutError: ' +
    "X".repeat(300) +
    " 读取超时";
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const source = params.get("source");
      const entries = [];
      if (!params.has("after") && !params.has("before")) {
        if (source === "datacenter")
          entries.push(entry(1, "设备连接正常"), entry(2, trace, 3));
        if (source === "datapanel") entries.push(entry(3, "面板启动完成"));
      }
      await route.fulfill({ json: { entries, hasMore: false } });
    },
  );
  await page.goto(live + "/logs");
  const main = page.getByRole("main");
  await expect(main).toContainText("读取超时");
  expect(await main.textContent()).toContain(trace);
  await expect(main.locator("img")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  const search = main.getByLabel("搜索日志");
  await search.fill("读取超时");
  await expect(main).not.toContainText("设备连接正常");
  await expect(main).toContainText("Traceback");
  await search.clear();
  await expect(main).toContainText("设备连接正常");
  await main.getByRole("button", { name: /DataPanel/ }).click();
  await expect(main).toContainText("面板启动完成");
  await expect(main).not.toContainText("读取超时");
  await main.getByRole("button", { name: /DataCenter/ }).click();
  await expect(main).toContainText("读取超时");
  await expect(main).not.toContainText("面板启动完成");
});

test("默认选中全部日志等级，可独立筛选并保留分行的 Python 异常栈", async ({
  page,
}) => {
  const entries = [
    entry(1, "INFO: 正常运行"),
    entry(2, "WARNING: 负载偏高"),
    entry(3, "串口响应较慢", 4),
    entry(4, "ERROR: 左夹爪执行失败"),
    entry(5, "Traceback (most recent call last):"),
    entry(6, '  File "serial_link.py", line 149, in read_exactly'),
    entry(7, "    data = self.read(size)"),
    entry(8, "TimeoutError: 读取超时"),
    entry(9, "设备已断开", 3),
    entry(10, "通信恢复"),
  ];
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const incremental = new URL(route.request().url()).searchParams.has(
        "after",
      );
      await route.fulfill({
        json: { entries: incremental ? [] : entries, hasMore: false },
      });
    },
  );
  await page.goto(live + "/logs");
  const info = page.getByRole("checkbox", { name: "INFO", exact: true });
  const warning = page.getByRole("checkbox", { name: "WARNING", exact: true });
  const error = page.getByRole("checkbox", { name: "ERROR", exact: true });
  for (const filter of [info, warning, error])
    await expect(filter).toBeChecked();
  const logs = page.getByRole("region", { name: "日志记录" });
  await expect(logs.locator("time")).toHaveCount(entries.length);
  await info.uncheck();
  await expect(logs).not.toContainText(/正常运行|通信恢复/);
  await warning.uncheck();
  await expect(logs).not.toContainText(/负载偏高|串口响应较慢/);
  await expect(logs.locator("time")).toHaveCount(6);
  for (const { message } of entries.slice(3, 9))
    await expect(logs).toContainText(message);
  await error.uncheck();
  await expect(logs.locator("time")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "导出当前显示的日志" }),
  ).toBeDisabled();
  await warning.check();
  await expect(logs.locator("time")).toHaveCount(2);
  await expect(logs).toContainText("负载偏高");
  await expect(logs).toContainText("串口响应较慢");
});

test("日志被轮转清理后保留已有内容，重新定位后按等级和关键词组合导出", async ({
  page,
}) => {
  let initial = true;
  const access =
    'INFO: 127.0.0.1 - "GET /api/arms/left/joints HTTP/1.1" 200 OK';
  const failed =
    'ERROR: 127.0.0.1 - "GET /api/collection/state HTTP/1.1" 503 Service Unavailable';
  const other = "ERROR: 运动任务失败";
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get("after") === "c1") {
        await route.fulfill({
          status: 410,
          json: { error: "历史记录已过期，请重新加载最新日志" },
        });
        return;
      }
      const entries = params.has("after")
        ? []
        : initial
          ? [entry(1, "旧记录")]
          : [entry(2, access), entry(3, failed, 3), entry(4, other)];
      initial = false;
      await route.fulfill({ json: { entries, hasMore: false } });
    },
  );
  await page.goto(live + "/logs");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "历史记录已过期",
  );
  await expect(page.getByText("旧记录")).toBeVisible();
  await page.getByRole("button", { name: "重新加载最新日志" }).click();
  await expect(page.getByText("旧记录")).toHaveCount(0);
  await expect(page.getByText(access)).toBeVisible();
  await page.getByRole("checkbox", { name: "INFO", exact: true }).uncheck();
  await expect(page.getByText(access)).toHaveCount(0);
  await expect(page.getByText(other)).toBeVisible();
  await page.getByLabel("搜索日志").fill("GET");
  await expect(page.getByText(other)).toHaveCount(0);
  await expect(page.getByText(failed)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出当前显示的日志" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("vla-datacenter.log");
  const { readFile } = await import("node:fs/promises");
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain(failed);
  expect(text).not.toContain(access);
  expect(text).not.toContain(other);
});
