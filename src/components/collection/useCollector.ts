import { useContext, useEffect, useRef, useState } from "react";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import { usePairFeedback } from "@/components/arm/usePairFeedback";
import { useCalibrationJob } from "@/components/calibration/Provider";
import {
  controlBlock,
  startupBlock,
  startupModeIssue,
} from "@/components/arm/control";
import { armApi, collectorApi, type ArmSide } from "@/lib/api/routes";
import type { Product } from "@/lib/products";
import type { Mode, ModeRequest } from "@/lib/armMode";
import {
  validInitializeReply,
  type InitializeRequest,
} from "@/lib/armInitialization";
import { samples, sampleReadings } from "@/components/arm/samples";
import {
  blockedReason,
  readCollectorState,
  needsConfirmation,
  type CollectorAction,
  type CollectorState,
} from "@/lib/collector";

export type Angles = { home_deg: number[]; via_deg: number[] };
type HomePoint = Angles & { name: string; label: string };
export type HomeSnapshot = {
  current: HomePoint;
  versions: HomePoint[];
  revision: string;
};

export const limits = [
  [-153, 153],
  [-98, 98],
  [-156, 156],
  [-56, 121],
  [-156, 156],
  [-40, 48],
  [-88, 88],
];

const sampleHome: HomePoint = {
  name: "camdown_20261202",
  label: "相机朝下 HOME",
  home_deg: [-90, -63.85, 0, 110.23, 0, 0, 8.62],
  via_deg: [-90, -72.08, 0, 109.45, 0, 0, 17.64],
};

const free = { held: false, pid: null, owned: false };
const demo: CollectorState = {
  session: null,
  sdk_auto_motion_mode: false,
  state: "idle",
  text: "空闲",
  ep: 0,
  ep_saved: 0,
  ep_time: null,
  error: null,
  shadow: { state: "off", busy: false, msg: "" },
  control: { left: free, right: free },
  preview: {
    enabled: true,
    user_on: true,
    wrist: true,
    gemini: true,
    error: null,
  },
};

function simulate(
  state: CollectorState,
  action: CollectorAction,
  product?: Product,
): CollectorState {
  if (action === "preview_on" || action === "preview_off") {
    const on = action === "preview_on";
    return {
      ...state,
      preview: { ...state.preview, user_on: on, wrist: on, gemini: on },
    };
  }
  if (action === "shadow_on" || action === "shadow_off") {
    const on = action === "shadow_on";
    return {
      ...state,
      shadow: { ...state.shadow, state: on ? "on" : "off" },
      control: on
        ? {
            left: { held: true, owned: true, pid: 112 },
            right: { held: true, owned: true, pid: 123 },
          }
        : demo.control,
    };
  }
  if (action === "start")
    return {
      ...state,
      state: "recording",
      session: "demo",
      product: product ?? null,
      text: "模拟采集中",
      ep: 0,
      ep_time: 0,
    };
  if (action === "stop")
    return {
      ...state,
      state: "idle",
      session: null,
      product: null,
      text: "采集结束",
      ep_saved: state.ep,
    };
  return { ...state, text: "已模拟回 HOME" };
}

function validPoint(point: HomePoint) {
  return (
    typeof point?.name === "string" &&
    typeof point.label === "string" &&
    [point.home_deg, point.via_deg].every(
      (group) =>
        Array.isArray(group) &&
        group.length === 7 &&
        group.every(
          (v, i) =>
            Number.isFinite(v) && v >= limits[i][0] && v <= limits[i][1],
        ),
    )
  );
}

async function json(url: string, signal: AbortSignal, data?: object) {
  let response, body;
  try {
    response = await fetch(url, {
      signal,
      cache: "no-store",
      ...(data && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    });
    body = await response.json();
  } catch {
    throw new Error(
      data ? "未收到操作结果，请核对现场状态" : "数据中心连接中断",
    );
  }
  if (!response.ok) {
    const message = body?.detail ?? body?.error;
    throw new Error(
      typeof message === "string" ? message : "请求失败，请核对现场状态",
    );
  }
  return body;
}

function checkHome(data: HomeSnapshot) {
  if (
    typeof data?.revision !== "string" ||
    !data.revision ||
    !validPoint(data.current) ||
    !Array.isArray(data.versions) ||
    !data.versions.length ||
    !data.versions.every(validPoint)
  )
    throw new Error("HOME 设置无效，请检查设备配置");
  return data;
}

export function getHome(signal: AbortSignal) {
  return json(
    collectorApi.home,
    AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  ).then(checkHome);
}

const initialMode: Mode = {
  control_mode: "CAN_CTRL",
  mode_feedback: "MOVE_MIT",
};

function demoReading(
  side: ArmSide,
  mode: Mode,
  lock: CollectorState["control"]["left"],
) {
  const sample = samples[side === "left" ? 0 : 1];
  return {
    side,
    feedback: {
      ...sampleReadings(sample),
      side,
      channel: sample.channel,
      timestamp: 0,
      joints: sampleReadings(samples[0]).joints,
      ...mode,
      lock_held: lock.held,
      lock_pid: lock.pid,
      arm_status: "NORMAL",
      teach_status: "DISABLED",
      mode_issue: null,
      startup_issue: startupModeIssue(side, mode),
    },
  };
}

export function useCollector() {
  const live = useContext(LiveArmContext);
  const { pair: measured, refresh } = usePairFeedback(live);
  const [modes, setModes] = useState({ left: initialMode, right: initialMode });
  const calibration = useCalibrationJob();
  const [source, setState] = useState<CollectorState | undefined>(
    live ? undefined : demo,
  );
  const state =
    calibration && source
      ? {
          ...source,
          text: "左臂标定任务进行中",
          motion_task: calibration,
          control: live
            ? source.control
            : {
                ...source.control,
                left: { held: true, owned: true, pid: null },
              },
        }
      : source;
  const pair =
    live || !state
      ? measured
      : {
          left: demoReading("left", modes.left, state.control.left),
          right: demoReading("right", modes.right, state.control.right),
        };
  const [offline, setOffline] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [revision, reload] = useState(0);
  const actionId = useRef(0);
  const [localHome, setLocalHome] = useState<HomeSnapshot>({
    current: sampleHome,
    versions: [sampleHome],
    revision: "demo",
  });

  useEffect(() => {
    if (!live) return;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    async function poll(signal: AbortSignal) {
      try {
        const value = await json(
          collectorApi.state,
          AbortSignal.any([signal, AbortSignal.timeout(3000)]),
        );
        const next = readCollectorState(value);
        if (!next) throw new Error("采集状态不完整");
        if (signal.aborted || revision !== actionId.current) return;
        setState(next);
        setOffline("");
      } catch (error) {
        if (signal.aborted || revision !== actionId.current) return;
        setState(undefined);
        setOffline((error as Error).message);
      }
      setPending(false);
      timer = setTimeout(() => poll(signal), 500);
    }
    function stop() {
      controller?.abort();
      clearTimeout(timer);
    }
    function update() {
      stop();
      if (document.hidden) {
        setState(undefined);
      } else {
        controller = new AbortController();
        void poll(controller.signal);
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", update);
    };
  }, [live, revision]);

  const simulated = !live && !!state?.session;
  useEffect(() => {
    if (!simulated) return;
    const started = performance.now();
    const timer = setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      setState((value) =>
        value?.session
          ? { ...value, ep_time: elapsed, ep: Math.floor(elapsed * 30) }
          : value,
      );
    }, 500);
    return () => clearInterval(timer);
  }, [simulated]);

  function reasonFor(action: CollectorAction) {
    if (!state) return "等待数据中心连接";
    return blockedReason(state, action) ?? startupBlock(pair, state, action);
  }

  async function execute(
    action: CollectorAction,
    confirmed: boolean,
    options: {
      home?: { revision: string; resumeShadow: boolean };
      product?: Product;
    } = {},
  ) {
    const { home } = options;
    const product = action === "start" ? options.product : undefined;
    if (
      !state ||
      pending ||
      revision !== actionId.current ||
      reasonFor(action) ||
      (action === "return_home" &&
        (!home?.revision ||
          home.resumeShadow !== (state.shadow.state === "on"))) ||
      (needsConfirmation(state, action) && !confirmed)
    )
      return;
    setNotice("");
    if (!live) {
      setState((value) => value && simulate(value, action, product));
      return;
    }
    // 旧轮询不能解锁按钮。只收到 202 受理回执时，等待本次操作后的状态。
    const id = ++actionId.current;
    setPending(true);
    try {
      const response = await json(
        collectorApi.action(action),
        AbortSignal.timeout(65000),
        {
          session: state.session,
          confirmed,
          product,
          ...(action === "return_home" && {
            revision: home?.revision,
            ...(home?.resumeShadow && { resume_shadow: true }),
          }),
        },
      );
      const next = readCollectorState(response);
      if (next) {
        setState(next);
        setPending(false);
      }
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      reload(id);
    }
  }

  async function changeMode(side: ArmSide, input: ModeRequest) {
    const { control_mode, mode_feedback } = input;
    if (!live) {
      setModes((prev) => ({
        ...prev,
        [side]: { control_mode, mode_feedback },
      }));
      return;
    }
    try {
      const result = await json(
        armApi.mode(side),
        AbortSignal.timeout(6500),
        input,
      );
      if (
        result?.control_mode !== control_mode ||
        result?.mode_feedback !== mode_feedback
      )
        throw new Error("未收到匹配的反馈，请核对现场状态");
    } finally {
      refresh();
    }
  }

  async function initializeArm(side: ArmSide, input: InitializeRequest) {
    const blocked = controlBlock(state, side);
    if (blocked || pending || revision !== actionId.current)
      throw new Error(blocked || "操作处理中");
    if (!live) return;
    const id = ++actionId.current;
    setPending(true);
    try {
      const result = await json(
        armApi.initialize(side),
        AbortSignal.timeout(17000),
        input,
      );
      if (!validInitializeReply(result, side))
        throw new Error("初始化结果未确认，请核对实际状态");
    } finally {
      refresh();
      reload(id);
    }
  }

  async function saveHome(angles: Angles, source: HomeSnapshot) {
    if (!live) {
      const current = { ...angles, name: "manual", label: "自定义 HOME" };
      setLocalHome({ ...source, current });
      return;
    }
    checkHome(
      await json(collectorApi.home, AbortSignal.timeout(7000), {
        ...angles,
        revision: source.revision,
        confirmed: true,
      }),
    );
  }

  return {
    state,
    pair,
    changeMode,
    initializeArm,
    reasonFor,
    live,
    pending,
    offline,
    notice,
    execute,
    saveHome,
    localHome,
  };
}
