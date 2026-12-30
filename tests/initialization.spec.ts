import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import { collectorApi, managerApi } from "../src/lib/api/routes";

const calls: string[] = [];
function mockService(service: string) {
  return createServer((request, response) => {
    calls.push(`${service} ${request.method} ${request.url}`);
    const url = new URL(request.url!, "http://localhost");
    const id = url.searchParams.get("id");
    if (id === "redirect") {
      response.writeHead(302, { Location: "/elsewhere" }).end();
      return;
    }
    response.writeHead(id === "missing" ? 404 : 200, {
      "Content-Type": "application/json",
      "Set-Cookie": "upstream=private",
    });
    response.end(
      JSON.stringify({
        service,
        id,
        credentials: Boolean(
          request.headers.cookie || request.headers.authorization,
        ),
      }),
    );
  });
}
const collector = mockService("collector");
const manager = mockService("manager");

test.beforeAll(async () => {
  await once(collector.listen(3211, "127.0.0.1"), "listening");
  await once(manager.listen(3212, "127.0.0.1"), "listening");
});
test.beforeEach(() => {
  calls.length = 0;
});
test.afterAll(() => {
  collector.close();
  manager.close();
});

const views = [
  ["机械臂状态", "/"],
  ["数据采集", "/collection"],
  ["标定采集", "/calibration"],
  ["数据管理", "/data"],
  ["模型版本管理", "/models"],
  ["模型推理", "/inference"],
  ["程序日志", "/logs"],
  ["设置", "/settings"],
] as const;

for (const width of [1280, 375]) {
  test(`八个业务页均可从导航访问，演示不请求设备，宽度 ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 });
    const apiRequests: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/"))
        apiRequests.push(r.url());
    });
    await page.goto("/");
    for (const [name, path] of views) {
      const nav = page.getByRole("navigation", { name: "主导航" });
      await expect(nav.getByRole("link")).toHaveText(
        views.map(([title]) => title),
      );
      const link = nav.getByRole("link", { name });
      await link.click();
      await expect(page).toHaveURL(path);
      await expect(
        page.getByRole("heading", { level: 1, name, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "演示模式" }),
      ).toBeVisible();
      await expect(link).toHaveAttribute("aria-current", "page");
      expect((await nav.boundingBox())!.y).toBeLessThan(
        (await page.getByRole("heading", { level: 1 }).boundingBox())!.y,
      );
      expect(
        await link.locator("span").evaluate((el) => el.getClientRects().length),
      ).toBe(1);
      const scene = page.getByRole("region", { name: "机械臂三维视图" });
      if (path === "/") {
        // 浏览器不支持 WebGL 时容器显示提示，仍可查看设备读数。
        await expect(scene).toBeVisible();
      } else {
        await expect(scene).toHaveCount(0);
        await expect(page.locator("main img, main canvas")).toHaveCount(0);
        if (path === "/logs")
          await expect(page.getByRole("main")).toContainText("未配置");
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    expect(apiRequests).toEqual([]);
    expect(calls).toEqual([]);
  });
}

test.describe("已配置采集和管理服务", () => {
  test.use({ baseURL: "http://127.0.0.1:3221" });

  test("采集和管理查询互相隔离，保留录像编号和错误状态", async ({
    request,
    baseURL,
  }) => {
    const state = await request.get(collectorApi.state, {
      headers: { Origin: baseURL!, Cookie: "a=b", Authorization: "test" },
    });
    expect(state.status()).toBe(200);
    expect(await state.json()).toMatchObject({
      service: "collector",
      credentials: false,
    });
    expect(state.headers()["set-cookie"]).toBeUndefined();
    expect(state.headers()["cache-control"]).toContain("no-store");
    expect((await request.get(managerApi.overview)).status()).toBe(200);
    const id = "一批 & 02+";
    const rec = await request.get(managerApi.recording(id));
    expect(await rec.json()).toMatchObject({ service: "manager", id });
    expect((await request.get(managerApi.recording("missing"))).status()).toBe(
      404,
    );
    expect(calls).toEqual([
      "collector GET /api/collection/state",
      "manager GET /api/overview",
      `manager GET /api/rec?${new URLSearchParams({ id })}`,
      "manager GET /api/rec?id=missing",
    ]);
  });

  test("拒绝意外参数、跨源访问和控制指令", async ({ request }) => {
    for (const path of [
      collectorApi.state + "?seen=1",
      managerApi.overview + "?url=http://example.org",
      managerApi.recording(""),
      managerApi.recording("../file"),
      managerApi.recording("a") + "&id=b",
    ]) {
      expect((await request.get(path)).status()).toBe(400);
    }
    expect(
      (
        await request.get(collectorApi.state, {
          headers: { Origin: "https://example.org" },
        })
      ).status(),
    ).toBe(403);
    expect((await request.head(collectorApi.state)).status()).toBe(405);
    expect((await request.post(collectorApi.state)).status()).toBe(405);
    expect((await request.post("/api/v1/collector/cmd")).status()).toBe(404);
    expect(calls).toEqual([]);
  });

  test("不跟随上游重定向", async ({ request }) => {
    expect((await request.get(managerApi.recording("redirect"))).status()).toBe(
      502,
    );
    expect(calls).toEqual(["manager GET /api/rec?id=redirect"]);
  });
});
