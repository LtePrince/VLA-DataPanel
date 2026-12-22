import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import {
  blockedReason,
  isCollectorState,
  needsConfirmation,
  type CollectorState,
} from "../src/lib/collector";

const origin = "http://127.0.0.1:3219";
test.use({ baseURL: origin });
const prefix = "/api/v1/collector/actions/";
const headers = { Origin: origin };
const accepted = { session: null, confirmed: true };
const revision = "a".repeat(64);
const requests: { path: string; body: unknown }[] = [];
let mode: "ok" | "busy" | "invalid" | "redirect" | "mismatch" = "ok";

const mock = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  requests.push({
    path: `${req.method} ${req.url}`,
    body: JSON.parse(raw || "null"),
  });
  if (req.headers.cookie || req.headers.authorization) {
    res.writeHead(403).end();
    return;
  }
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Set-Cookie", "server=private");
  if (mode === "busy")
    res.writeHead(409).end(JSON.stringify({ detail: "控制锁已变化" }));
  else if (mode === "redirect")
    res.writeHead(307, { Location: "/other" }).end();
  else if (mode === "invalid") res.end("invalid");
  else if (mode === "mismatch")
    res.end(
      JSON.stringify({ control_mode: "CAN_CTRL", mode_feedback: "MOVE_MIT" }),
    );
  else if (req.url?.endsWith("/mode")) {
    const { control_mode, mode_feedback } = JSON.parse(raw);
    res.end(JSON.stringify({ control_mode, mode_feedback }));
  } else res.end(JSON.stringify({ msg: "已受理" }));
});

test.beforeAll(async () => {
  await once(mock.listen(3220, "127.0.0.1"), "listening");
});
test.beforeEach(() => {
  mode = "ok";
  requests.length = 0;
});
test.afterAll(async () => {
  mock.closeAllConnections();
  await new Promise<void>((resolve) => mock.close(() => resolve()));
});

test("采集操作只接受同源白名单动作和约定的 JSON 字段", async ({ request }) => {
  const path = prefix + "shadow_on";
  const post = (action: string, data: object = accepted) =>
    request.post(prefix + action, { headers, data });
  expect((await request.get(path)).status()).toBe(405);
  expect((await request.post(path, { data: accepted })).status()).toBe(403);
  for (const invalid of [
    { Origin: "https://example.org" },
    { ...headers, "Sec-Fetch-Site": "cross-site" },
  ]) {
    expect(
      (await request.post(path, { headers: invalid, data: accepted })).status(),
    ).toBe(403);
  }
  expect(
    (
      await request.post(path, { headers, data: JSON.stringify(accepted) })
    ).status(),
  ).toBe(415);
  expect(
    (
      await post("shadow_on", { ...accepted, session: "a".repeat(600) })
    ).status(),
  ).toBe(413);
  for (const action of ["move", "constructor", "start?url=elsewhere", "home"]) {
    expect((await post(action)).status()).toBe(400);
  }
  for (const malformed of [
    {},
    { ...accepted, cmd: "start" },
    { ...accepted, revision },
    { session: null, confirmed: 1 },
  ]) {
    expect((await post("shadow_on", malformed)).status()).toBe(400);
  }
  expect((await post("return_home")).status()).toBe(400);
  for (const action of ["shadow_on", "shadow_off", "return_home", "stop"]) {
    const data = {
      session: null,
      confirmed: false,
      ...(action === "return_home" ? { revision } : {}),
    };
    expect((await post(action, data)).status()).toBe(409);
  }
  expect(requests).toEqual([]);
});

test("仅确认过的影子回位可传 resume_shadow 真值，其他动作拒绝该字段", async ({
  request,
}) => {
  const post = (action: string, data: object) =>
    request.post(prefix + action, { headers, data });
  const data = { ...accepted, revision, resume_shadow: true };
  for (const wrong of [false, 1, "true", null]) {
    expect(
      (await post("return_home", { ...data, resume_shadow: wrong })).status(),
    ).toBe(400);
  }
  for (const action of [
    "shadow_on",
    "shadow_off",
    "stop",
    "start",
    "preview_on",
    "preview_off",
  ]) {
    expect(
      (await post(action, { ...accepted, resume_shadow: true })).status(),
    ).toBe(400);
  }
  expect((await post("return_home", { ...data, extra: 1 })).status()).toBe(400);
  expect(
    (await post("return_home", { ...data, confirmed: false })).status(),
  ).toBe(409);
  expect(requests).toEqual([]);
  expect((await post("return_home", data)).status()).toBe(200);
  expect(requests).toEqual([
    { path: "POST /api/collection/actions/return_home", body: data },
  ]);
});

test("七种操作各向 DataCenter 发一次同名请求，不传凭证或 Cookie", async ({
  request,
}) => {
  for (const action of [
    "shadow_on",
    "return_home",
    "start",
    "stop",
    "shadow_off",
    "preview_on",
    "preview_off",
  ]) {
    const data = {
      session: action === "stop" ? "session-42" : null,
      confirmed: ["shadow_on", "shadow_off", "return_home", "stop"].includes(
        action,
      ),
      ...(action === "return_home" ? { revision } : {}),
    };
    const res = await request.post(prefix + action, {
      headers: {
        ...headers,
        Cookie: "client=private",
        Authorization: "Bearer ignored",
      },
      data,
    });
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["set-cookie"]).toBeUndefined();
    expect(await res.json()).toEqual({ msg: "已受理" });
    expect(requests.shift()).toEqual({
      path: "POST /api/collection/actions/" + action,
      body: data,
    });
    expect(requests).toHaveLength(0);
  }
});

test("保留 DataCenter 业务失败，不跟随重定向、不重试", async ({ request }) => {
  const submit = () =>
    request.post(prefix + "shadow_on", { headers, data: accepted });
  mode = "busy";
  const busy = await submit();
  expect(busy.status()).toBe(409);
  expect(await busy.json()).toEqual({ error: "控制锁已变化" });
  mode = "redirect";
  expect((await submit()).status()).toBe(502);
  mode = "invalid";
  expect((await submit()).status()).toBe(502);
  expect(requests).toHaveLength(3);
});

const switchMode = {
  expected_control_mode: "CAN_CTRL",
  expected_mode_feedback: "MOVE_MIT",
  control_mode: "ETHERNET_CONTROL_MODE",
  mode_feedback: "MOVE_J",
  speed_percent: 45,
  confirmed: true,
};

test("控制面板转发仅接受两侧白名单、同源、人工确认的完整模式请求", async ({
  request,
}) => {
  const path = "/api/arms/right/mode";
  expect((await request.get(path)).status()).toBe(405);
  expect((await request.post(path, { data: switchMode })).status()).toBe(403);
  for (const invalid of [
    { Origin: "https://example.org" },
    { ...headers, "Sec-Fetch-Site": "cross-site" },
  ]) {
    expect(
      (
        await request.post(path, { headers: invalid, data: switchMode })
      ).status(),
    ).toBe(403);
  }
  for (const url of ["/api/arms/can0/mode", path + "?side=left"]) {
    expect(
      (await request.post(url, { headers, data: switchMode })).status(),
    ).toBe(400);
  }
  for (const malformed of [
    { confirmed: false },
    { confirmed: 1 },
    { extra: "unexpected" },
    { expected_control_mode: "WEB_MODE" },
    { expected_mode_feedback: "MOVE_P" },
    { control_mode: "CAN_CTRL", mode_feedback: "MOVE_MIT" },
    { control_mode: "WEB_MODE" },
    { mode_feedback: "MOVE_L" },
    { speed_percent: 0 },
    { speed_percent: 101 },
    { speed_percent: 1.5 },
  ]) {
    const res = await request.post(path, {
      headers,
      data: { ...switchMode, ...malformed },
    });
    expect(res.status()).toBe(400);
  }
  expect(requests).toEqual([]);
});

test("右臂切换仅转发一次，过滤凭证并拒绝重定向", async ({ request }) => {
  const path = "/api/arms/right/mode";
  const submit = () =>
    request.post(path, {
      headers: {
        ...headers,
        Cookie: "client=private",
        Authorization: "Bearer ignored",
      },
      data: switchMode,
    });
  const result = await submit();
  expect(result.status()).toBe(200);
  expect(result.headers()["cache-control"]).toContain("no-store");
  expect(result.headers()["set-cookie"]).toBeUndefined();
  expect(await result.json()).toMatchObject({
    control_mode: "ETHERNET_CONTROL_MODE",
    mode_feedback: "MOVE_J",
  });
  mode = "busy";
  expect((await submit()).status()).toBe(409);
  mode = "redirect";
  expect((await submit()).status()).toBe(502);
  mode = "mismatch";
  expect((await submit()).status()).toBe(502);
  expect(requests).toEqual(
    Array(4).fill({ path: "POST " + path, body: switchMode }),
  );
});

test("双臂空闲才能启动影子，双臂归属本服务且三路就绪才能采集，停止不受锁状态限制", () => {
  const free = { held: false, owned: false, pid: null };
  const own = { held: true, owned: true, pid: 28 };
  const state: CollectorState = {
    session: null,
    state: "idle",
    text: "空闲",
    ep: 0,
    ep_saved: 0,
    ep_time: null,
    error: null,
    shadow: { state: "off", msg: "", busy: false },
    preview: {
      enabled: true,
      user_on: true,
      wrist: true,
      gemini: true,
      error: null,
    },
    control: { left: free, right: free },
  };
  expect(isCollectorState(state)).toBe(true);
  expect(isCollectorState({ ...state, control: null })).toBe(false);
  expect(isCollectorState({ ...state, shadow: { busy: "false" } })).toBe(false);
  expect(needsConfirmation(state, "start")).toBe(false);
  expect(needsConfirmation(state, "stop")).toBe(true);
  expect(blockedReason(state, "start")).toBeTruthy();
  expect(blockedReason(state, "shadow_on")).toBeNull();
  expect(blockedReason(state, "return_home")).toBeNull();
  for (const held of [null, true]) {
    state.control.left = { ...free, held };
    expect(blockedReason(state, "shadow_on")).toBeTruthy();
    expect(blockedReason(state, "return_home")).toBeTruthy();
  }
  state.shadow.state = "on";
  state.control.right = own;
  expect(blockedReason(state, "start")).toBeTruthy();
  expect(blockedReason(state, "return_home")).toBeTruthy();
  state.control.left = own;
  expect(blockedReason(state, "return_home")).toBeNull();
  expect(
    blockedReason(
      { ...state, shadow: { ...state.shadow, busy: true } },
      "return_home",
    ),
  ).toBeTruthy();
  expect(
    blockedReason({ ...state, state: "homing" }, "return_home"),
  ).toBeTruthy();
  for (const phase of ["starting", "stopping", "error"] as const) {
    expect(
      blockedReason(
        { ...state, shadow: { ...state.shadow, state: phase } },
        "return_home",
      ),
    ).toContain("影子模式");
  }
  expect(blockedReason(state, "start")).toBeNull();
  state.preview.wrist = false;
  expect(blockedReason(state, "start")).toBeTruthy();
  state.session = "session-42";
  state.control.left = free;
  expect(blockedReason(state, "shadow_off")).toBeTruthy();
  expect(blockedReason(state, "return_home")).toBeTruthy();
  expect(blockedReason(state, "stop")).toBeNull();
});
