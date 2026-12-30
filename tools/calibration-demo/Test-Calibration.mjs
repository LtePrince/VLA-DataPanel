// 只连接本机演示入口。生成一条主动停止和一条完整的演示记录。
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import path from "node:path";
const base = "http://127.0.0.1:3100";
const out = path.resolve(
  import.meta.dirname,
  "../../../../outputs/calibration-local",
);
async function state() {
  const r = await fetch(base + "/api/calibration/state", { redirect: "error" });
  const data = await r.json();
  assert.equal(data.demo, true, "Only run against the loopback demo");
  return data;
}
async function check() {
  const initial = await state();
  assert.ok(
    !initial.active &&
      !initial.checks.reason &&
      initial.checks.revision === "demo-camdown",
  );
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
  });
  const errors = [];
  const p = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  p.on("pageerror", (err) => errors.push(err.message));
  p.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url() + " " + r.status());
  });
  p.setDefaultTimeout(6000);
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const nav = (name) =>
    p.getByRole("navigation").getByRole("link", { name, exact: true });
  const capture = async (name) => {
    await p.evaluate(
      async () =>
        await Promise.all(Array.from(document.images, (img) => img.decode())),
    );
    await p.screenshot({ path: path.join(out, name + ".png"), fullPage: true });
  };
  const start = async () => {
    await btn("开始标定").click();
    await expect(p.getByText("本地演示 · 不控制真实设备")).toBeVisible();
    await btn("确认开始").click();
    await expect(btn("停止标定")).toBeVisible();
  };
  try {
    await p.goto(base + "/calibration");
    await expect(btn("左臂回 HOME")).toBeDisabled();
    await expect(p.locator("output")).toContainText("3.0 s");
    await capture("ready");
    await btn("关闭预览").click();
    await expect(btn("开始标定")).toBeDisabled();
    await btn("开启预览").click();
    await btn("开始标定").click();
    await btn("取消").click();
    assert.equal((await state()).active, false);
    await start();
    await expect(
      p.getByText("样例 · P1", { exact: true }).first(),
    ).toBeVisible();
    await capture("running");
    await expect(p.getByText("1 / 6 组", { exact: true })).toBeVisible({
      timeout: 7000,
    });
    await nav("数据采集").click();
    await expect(btn("回 HOME")).toBeDisabled();
    await expect(btn("停止标定")).toBeVisible();
    await capture("collection-locked");
    await p.reload();
    await expect(btn("停止标定")).toBeVisible();
    await nav("模型推理").click();
    await btn("停止标定").click();
    await expect(btn("停止标定")).toHaveCount(0);
    let s = await state();
    assert.equal(s.job.status, "stopped");
    assert.equal(s.job.grip, "closed");
    assert.ok(s.job.points.length >= 1 && s.job.points.length < 6);
    console.log("stop", s.job.id, s.job.points.length);
    await nav("标定采集").click();
    await expect(btn("开始标定")).toBeDisabled();
    await expect(btn("左臂回 HOME")).toBeEnabled();
    await capture("stopped");
    await btn("左臂回 HOME").click();
    await btn("确认归位").click();
    await expect(btn("开始标定")).toBeEnabled({ timeout: 8000 });
    s = await state();
    assert.equal(s.job.kind, "home");
    assert.equal(s.job.grip, "unchanged");
    assert.equal(s.job.status, "completed");
    assert.equal(s.checks.at_home, true);
    console.log("manual home", s.job.id);
    for (let i = 0; i < 4; i++) await btn("减少停留时间").click();
    await expect(p.locator("output")).toContainText("1.0 s");
    await expect(btn("减少停留时间")).toBeDisabled();
    await start();
    await p.reload();
    await expect(btn("停止标定")).toBeVisible();
    await btn("历史记录").click();
    await expect(btn("停止标定")).toBeVisible();
    await btn("自动标定").click();
    await expect(btn("查看本轮")).toBeVisible({ timeout: 30000 });
    s = await state();
    assert.equal(s.job.status, "completed");
    assert.equal(s.job.grip, "open");
    assert.equal(s.job.dwell, 1);
    assert.deepEqual(
      s.job.points.map((t) => t.pose),
      ["P1", "P3", "P2", "P4", "P5", "P6"],
    );
    assert.ok(
      s.job.points.every(
        (p) => p.stable_s >= 1 && p.error_deg <= 1 && p.span_deg <= 0.05,
      ),
    );
    await capture("finished");
    console.log("complete", s.job.id);
    await btn("查看本轮").click();
    await btn("P5").click();
    await capture("review");
    await btn("对比参考图与七轴角度").click();
    await expect(p.getByText("J7", { exact: true })).toBeVisible();
    await capture("compare");
    await p.keyboard.press("Escape");
    const arrival = p.waitForEvent("download");
    await p.getByRole("link", { name: "下载本轮 ZIP" }).click();
    const zip = await arrival;
    assert.equal(zip.suggestedFilename(), s.job.id + ".zip");
    await zip.saveAs(path.join(out, "checked.zip"));
    await btn("返回列表").click();
    await expect(p.getByText(s.job.id, { exact: false }).first()).toBeVisible();
    await capture("history");
    await p.getByLabel("任务状态").selectOption("stopped");
    await expect(p.locator("tbody tr")).not.toHaveCount(0);
    await expect(p.locator("tbody")).not.toContainText(s.job.id);
    await p.getByLabel("任务状态").selectOption("completed");
    await p.getByLabel("记录日期").selectOption(s.job.started.slice(0, 10));
    await p.getByLabel("搜索记录编号").fill(s.job.id);
    await expect(p.locator("tbody tr")).toHaveCount(1);
    await p.setViewportSize({ width: 375, height: 820 });
    await capture("history-mobile");
    await p.getByRole("button", { name: /详情/ }).click();
    await capture("review-mobile");
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      375,
    );
    await btn("自动标定").click();
    await capture("ready-mobile");
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      375,
    );
    assert.deepEqual(errors, []);
    console.log(
      "OK: preview, stop, reload, navigation, home, six captures, filters, review, mobile and ZIP",
    );
  } catch (e) {
    await p.screenshot({
      path: path.join(out, "test-error.png"),
      fullPage: true,
    });
    throw e;
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
