import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { order } from "../src/components/calibration/model";

const baseURL = "http://127.0.0.1:3221";
test.use({ baseURL });
const requests: Record<string, unknown>[] = [];
const home = [0, 0, 0, 0, 0, 0, 0];
const initial = {
  checks: {
    at_home: true,
    grip: true,
    home,
    via: home,
    revision: "test-home",
    preview: { user_on: true, wrist: true, gemini: true },
    reason: null,
    home_reason: "已在 HOME",
  },
  targets: Object.fromEntries(order.map((p) => [p, home])),
  demo: false,
  tolerance: 1,
  span: 0.05,
};
let active = false;
let conflict = false;
const job = {
  kind: "auto",
  demo: false,
  id: "CAL-20261230-123000-0123abcd",
  phase: "moving",
  pose: "P1",
  points: [],
  dwell: 3,
  grip: "closed",
  status: "running",
};
const service = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push(body);
    if (conflict) {
      res
        .writeHead(409)
        .end(JSON.stringify({ detail: "HOME 已更改，请重新确认" }));
      return;
    }
    active = body.action === "auto";
  } else if (
    req.url !== "/api/calibration/state" &&
    req.url !== "/api/calibration/active"
  ) {
    res.writeHead(404).end("{}");
    return;
  }
  res.end(JSON.stringify({ ...initial, active, job: active ? job : null }));
});
test.beforeAll(async () => {
  await once(service.listen(3211, "127.0.0.1"), "listening");
});
test.afterAll(() => {
  service.close();
});
test.beforeEach(() => {
  active = false;
  conflict = false;
  requests.length = 0;
});

test("标定代理拒绝跨源、演示来源错配及额外参数", async ({ request }) => {
  const route = "/api/calibration/actions";
  const data = {
    action: "auto",
    confirmed: true,
    demo: false,
    revision: "test-home",
  };
  for (const origin of ["http://other.invalid", ""]) {
    expect(
      (await request.post(route, { data, headers: { origin } })).status(),
    ).toBe(403);
  }
  expect(
    (
      await request.post(route, {
        data: { ...data, demo: true },
        headers: { origin: baseURL },
      })
    ).status(),
  ).toBe(409);
  expect((await request.get("/api/calibration/state?query=x")).status()).toBe(
    403,
  );
  expect((await request.get("/api/calibration/preview/unknown")).status()).toBe(
    404,
  );
  expect(requests).toEqual([]);
});

test("现场模式需确认，版本冲突允许重新核对，刷新后按原任务停止", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/calibration");
  await expect(button("左臂回 HOME")).toBeDisabled();
  await button("开始标定").click();
  await expect(button("确认开始")).toBeDisabled();
  await button("取消").click();
  expect(requests).toEqual([]);
  conflict = true;
  await button("开始标定").click();
  await page.getByRole("checkbox").check();
  await button("确认开始").click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "HOME 已更改，请重新确认",
  );
  await expect(button("开始标定")).toBeEnabled();
  expect(requests).toEqual([
    { action: "auto", confirmed: true, revision: "test-home", dwell: 3 },
  ]);
  conflict = false;
  await button("开始标定").click();
  await page.getByRole("checkbox").check();
  await button("确认开始").click();
  await expect(button("停止标定")).toBeVisible();
  await page.reload();
  await expect(button("停止标定")).toBeVisible();
  await page.getByRole("link", { name: "模型推理" }).click();
  await button("停止标定").click();
  await expect(button("停止标定")).not.toBeVisible();
  expect(requests).toHaveLength(3);
  expect(requests[2]).toMatchObject({ action: "stop", job_id: job.id });
});
