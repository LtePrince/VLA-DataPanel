import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

test("七轴转动顺序与参考姿态的法兰位置、方向一致", async () => {
  const { Euler, MathUtils, Vector3 } = await import("three");
  // 同一姿态下控制器界面显示的关节角和位姿，允许显示精度带来的舍入误差。
  const angles = [-90.335, -59.041, -2.818, 110.263, 0.547, -0.39, 9.29];
  const xyz = [-11.343, -55.112, 467.377];
  const rpy = [-87.015, -29.454, 87.392];
  const file = await readFile("public/nero.glb");
  const bytes = file.buffer.slice(
    file.byteOffset,
    file.byteOffset + file.length,
  );
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  for (const [i, angle] of angles.entries()) {
    scene.getObjectByName(`J${i + 1}`)!.rotation.z = MathUtils.degToRad(angle);
  }
  scene.updateMatrixWorld(true);
  const flange = scene.getObjectByName("J7")!.matrixWorld;
  const position = new Vector3()
    .setFromMatrixPosition(flange)
    .multiplyScalar(1000);
  const rotation = new Euler().setFromRotationMatrix(flange, "ZYX");
  for (const [i, axis] of (["x", "y", "z"] as const).entries()) {
    expect(Math.abs(position[axis] - xyz[i])).toBeLessThan(0.1);
    expect(Math.abs(MathUtils.radToDeg(rotation[axis]) - rpy[i])).toBeLessThan(
      0.02,
    );
  }
});

test("三维工具只改变视图，关节数据保持可见", async ({ page }) => {
  await page.goto("/");
  const scene = page.getByRole("region", { name: "机械臂三维视图" });
  if (
    await page.evaluate(
      () => !!document.createElement("canvas").getContext("webgl2"),
    )
  ) {
    for (const name of ["显示网格", "显示坐标轴"]) {
      const toggle = scene.getByRole("button", { name });
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
    }
    await scene.getByRole("button", { name: "重置视角" }).click();
  } else {
    await expect(scene).toContainText("三维视图不可用");
  }
  await expect(page.getByRole("region", { name: "关节角度" })).toContainText(
    "32.460",
  );
});

test("模型资源未加载时仍能切换和读取两侧状态", async ({ page }) => {
  await page.route("**/nero.glb", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText(/三维视图不可用/)).toBeVisible();
  await expect(page.getByText("can_nero_left")).toBeVisible();
  await page.getByRole("button", { name: "右臂（主臂）" }).click();
  await expect(page.getByText("can_nero_right")).toBeVisible();
  await expect(page.getByRole("region", { name: "关节角度" })).toContainText(
    "-45.610",
  );
});
