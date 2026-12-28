import { expect, test } from "@playwright/test";

test("区分演示状态、协作锁与控制模式", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "演示模式" }).click();
  await expect(page.getByText(/当前使用本地样例/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "进入数据采集" })).toHaveCount(0);
  await expect(page.getByText("CAN_CTRL")).toBeVisible();
  await page.getByRole("button", { name: "控制锁说明" }).click();
  await expect(page.getByText(/避免同时发送指令/)).toBeVisible();
  await page.keyboard.press("Escape");
});

for (const width of [1280, 375]) {
  test(`切换左右臂时状态与已展开的关节详情同步，宽度 ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 });
    const requests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (
        path.startsWith("/api/") ||
        path === "/earth.webp" ||
        path === "/arm.webp"
      )
        requests.push(path);
    });
    await page.goto("/");
    const left = page.getByRole("button", {
      name: "左臂（从臂）",
      exact: true,
    });
    const right = page.getByRole("button", {
      name: "右臂（主臂）",
      exact: true,
    });
    const main = page.getByRole("main");
    await expect(left).toHaveAttribute("aria-pressed", "true");
    await expect(right).toHaveAttribute("aria-pressed", "false");
    await expect(main).toContainText("NERO-01");
    await expect(main).toContainText("MOVE_MIT");
    await expect(main).toContainText(/42\.6\s*mm/);
    await expect(main).not.toContainText(/NERO-02|MOVE_J|can_nero_right/);
    const scene = page.getByRole("region", { name: "机械臂三维视图" });
    const pose = page.getByRole("region", { name: "位置姿态" });
    for (const name of ["位置姿态", "关节角度", "运动状态"]) {
      await expect(
        main.getByRole("heading", { name, level: 2, exact: true }),
      ).toBeVisible();
    }
    await expect(scene).toBeVisible();
    await expect(pose).toContainText("326.8");
    const view = (await scene.boundingBox())!;
    const card = (await pose.boundingBox())!;
    if (width === 1280) {
      expect(view.x + view.width).toBeLessThanOrEqual(card.x);
    } else {
      expect(view.y + view.height).toBeLessThanOrEqual(card.y);
    }
    await expect(
      main.getByText("J1", { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
    const leftTable = page.getByRole("table", { name: "左臂关节反馈" });
    await expect(leftTable).toBeHidden();
    await page.getByText("关节与电机详情").click();
    await expect(leftTable.getByRole("row")).toHaveCount(11);
    await expect(leftTable).not.toContainText(
      /驱动温度|电机温度|总线电流|电机电流|过流|碰撞保护|堵转保护/,
    );
    await expect(
      leftTable.getByRole("row", { name: /总线电压/ }).getByRole("cell"),
    ).toHaveText(["23.9", "23.8", "23.8", "23.7", "23.6", "23.8", "23.6"]);
    await expect(main).toContainText("can_nero_left");
    await expect(main).toContainText("VLA-DataCenter NERO");
    await expect(main).toContainText("8421");
    await right.click();
    await expect(right).toHaveAttribute("aria-pressed", "true");
    await expect(left).toHaveAttribute("aria-pressed", "false");
    await expect(main).toContainText("NERO-02");
    await expect(main).toContainText("can_nero_right");
    await expect(pose).toContainText("380.6");
    await expect(pose).not.toContainText("326.8");
    await expect(main).toContainText("空闲");
    await expect(main).toContainText("MOVE_J");
    await expect(main).toContainText(/28\.5\s*mm/);
    await expect(main).not.toContainText(
      /NERO-01|MOVE_MIT|can_nero_left|8421|42\.6\s*mm/,
    );
    await expect(
      page.getByRole("table", { name: "右臂关节反馈" }),
    ).toContainText("-45.61");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await left.click();
    await expect(leftTable).toContainText("32.46");
    const motors = page.getByRole("tab", { name: "电机状态" });
    await page.getByRole("tab", { name: "机械臂状态" }).press("ArrowRight");
    await expect(motors).toHaveAttribute("aria-selected", "true");
    await expect(leftTable).toBeHidden();
    const limits = page.getByRole("table", { name: "关节限制" });
    await expect(
      limits.getByRole("row", { name: /最大角度/ }).getByRole("cell"),
    ).toHaveText(["155.0", "100.0", "158.0", "123.0", "158.0", "55.0", "90.0"]);
    await expect(
      limits.getByRole("row", { name: /碰撞等级/ }).getByRole("cell"),
    ).toHaveText(Array(7).fill("1"));
    await expect(main.getByRole("heading", { name: "末端参数" })).toBeVisible();
    await expect(main.getByRole("button", { name: "刷新" })).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await motors.press("ArrowLeft");
    await expect(leftTable).toBeVisible();
    await expect(page).toHaveURL("/");
    expect(requests).toEqual([]);
  });
}

test("从模拟采集保存到逐条质检，丢弃锁定、改判与恢复均保留", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "数据采集", exact: true })
    .click();
  await page.getByText("模拟批次与质检", { exact: true }).click();
  await page.getByRole("button", { name: "手持 UMI" }).click();
  await expect(
    page.getByRole("button", { name: "开始模拟采集" }),
  ).toBeDisabled();
  await page.getByRole("textbox", { name: "商品名称" }).fill("红茶礼盒");
  await page.getByRole("button", { name: "开始模拟采集" }).click();
  await page.getByRole("button", { name: "记录一条" }).click();
  await page.reload();
  await expect(page.getByText("记录 1 条")).toBeVisible();
  await page.getByRole("button", { name: "记录一条" }).click();
  await page.getByRole("button", { name: "丢弃上一条" }).click();
  await expect(page.getByRole("button", { name: "丢弃上一条" })).toBeDisabled();
  await page.getByRole("button", { name: "停止并保存" }).click();
  await page.getByRole("link", { name: "进入质检" }).click();
  await expect(page).toHaveURL(/\/data\?batch=X3_\d+/);
  const table = page.getByRole("table", { name: "红茶礼盒逐条质检结果" });
  await expect(table).toContainText("现场丢弃");
  await expect(
    table.getByRole("row", { name: /现场丢弃/ }).getByRole("button"),
  ).toHaveCount(0);
  await table.getByRole("button", { name: "合格", exact: true }).click();
  await page.reload();
  await expect(page.getByText(/0 条待判/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "导出记录" }).click();
  expect((await download).suggestedFilename()).toMatch(/^X3_\d+\.json$/);
  await table.getByRole("button", { name: "恢复原判" }).click();
  await expect(page.getByText(/1 条待判/)).toBeVisible();
  await page.getByRole("link", { name: "批次列表" }).click();
  await page.getByRole("searchbox").fill("红茶");
  await expect(page.getByRole("link", { name: /质检 红茶/ })).toBeVisible();
});

test("键盘选商品后收起菜单，刷新可继续使用或清除选择", async ({ page }) => {
  await page.goto("/collection");
  const picker = page.getByRole("button", { name: "选择商品" });
  await picker.click();
  const search = page.getByLabel("搜索商品名称或编号");
  await search.press("ArrowDown");
  await search.press("Enter");
  await expect(picker).toContainText("牛肉粥");
  await expect(picker).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(picker).toContainText("牛肉粥");
  await picker.click();
  await expect(page.getByRole("option").first()).toContainText("牛肉粥");
  await page.getByRole("button", { name: "清除选择" }).click();
  await expect(picker).toContainText("可选");
});

test("移动端筛选待判批次、空列表和条目", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/data");
  await page.getByRole("button", { name: "手持 UMI" }).click();
  await expect(page.getByRole("link", { name: /质检/ })).toHaveCount(2);
  await page.getByRole("checkbox", { name: "只看待判" }).check();
  await expect(page.getByRole("link", { name: /质检/ })).toHaveCount(1);
  await page.getByRole("searchbox").fill("不存在");
  await expect(page.getByText("没有符合条件的批次")).toBeVisible();
  await page.getByRole("searchbox").clear();
  await page.getByRole("link", { name: /质检 罐装咖啡/ }).click();
  await page.getByRole("checkbox", { name: "只看待判" }).check();
  await expect(page.getByText("未识别到货框")).toBeVisible();
  await page.getByRole("button", { name: "不合格", exact: true }).click();
  await expect(page.getByText("本批次已全部判定")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("版本页选择的模型传给推理样例，支持切换动作与模型", async ({ page }) => {
  await page.goto("/models");
  await page.getByRole("button", { name: "ACT", exact: true }).click();
  await expect(page.getByRole("button", { name: /ACT-Pick/ })).toHaveCount(2);
  await page.getByRole("button", { name: /ACT-Pick v2.0/ }).click();
  await page.getByRole("link", { name: "查看推理样例" }).click();
  await expect(page).toHaveURL("/inference?model=act-2.0");
  const version = page.getByRole("combobox", { name: "模型版本" });
  await expect(version).toHaveValue("act-2.0");
  await page.getByRole("button", { name: "松开" }).click();
  await expect(page.getByText("153", { exact: true })).toBeVisible();
  await version.selectOption("vla-1.4");
  await expect(page.getByText("124", { exact: true })).toBeVisible();
  await expect(page).toHaveURL("/inference?model=vla-1.4");
});

test("显示设置保留到刷新后并能恢复默认值", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("group", { name: "星空背景" })).toBeVisible();
  for (const name of ["弧度 (rad)", "米 (m)", "UTC", "隐藏"]) {
    await page.getByRole("button", { name, exact: true }).click();
  }
  await page.reload();
  await expect(page.getByRole("button", { name: "隐藏" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("link", { name: "机械臂状态" }).click();
  await expect(page.locator("time")).toContainText("UTC");
  await page.getByText("关节与电机详情").click();
  await expect(page.getByRole("table")).toContainText("0.567");
  await expect(page.getByRole("region", { name: "位置姿态" })).toContainText(
    "0.3268",
  );
  await page.getByRole("link", { name: "设置" }).click();
  await page.getByRole("button", { name: "恢复默认设置" }).click();
  await page.getByRole("link", { name: "机械臂状态" }).click();
  await expect(page.getByRole("main")).toContainText(/42\.6\s*mm/);
  await expect(page.locator("time")).not.toContainText("UTC");
});

test("演示模式初始化机械臂仅本地确认，不请求设备", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") requests.push(request.url());
  });
  await page.goto("/collection");
  await page.getByRole("button", { name: "初始化机械臂" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("演示操作");
  for (const checkbox of await dialog.getByRole("checkbox").all())
    await checkbox.check();
  await dialog.getByRole("button", { name: "确认初始化" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "已模拟初始化，未发送硬件指令",
  );
  expect(requests).toEqual([]);
});
