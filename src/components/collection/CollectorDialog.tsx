import { useEffect, useRef, useState, type ReactNode } from "react";
import { RotateCcw, X } from "lucide-react";
import type { CollectorState } from "@/lib/collector";
import {
  type Angles,
  type HomeSnapshot,
  getHome,
  limits,
} from "./useCollector";
import styles from "./Collector.module.css";

export function Modal({
  title,
  children,
  onClose,
  wide = false,
  locked = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  locked?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={styles.dialog}
      data-wide={wide}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) onClose();
      }}
    >
      <header className={styles.line}>
        <h2>{title}</h2>
        <button
          type="button"
          className={styles.close}
          disabled={locked}
          aria-label="关闭"
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

const prompts = {
  shadow_on: [
    "开始影子模式",
    "确认开启",
    "请确认夹爪空载、两臂周围无人且能立即急停。双臂保持静止，等影子模式指示灯变绿后再移动右主臂。离开页面后影子模式仍会运行。",
  ],
  shadow_off: [
    "停止影子模式",
    "确认停止",
    "请先停止移动，确认机械臂和夹爪可安全解除跟随。",
  ],
  stop: [
    "停止采集",
    "确认停止",
    "结束当前会话并保存已采样的数据。影子模式将保持开启。",
  ],
  return_home: [
    "回 HOME",
    "确认回 HOME",
    "请先放下物体，清空双臂回程路径。系统不会自动避障，请确保可立即急停。接近目标时跳过途经点。",
  ],
} as const;
export type DialogKind = keyof typeof prompts | "edit";

function motionNotice(kind: DialogKind, shadow?: CollectorState["shadow"]) {
  const managed = shadow?.gripper_managed;
  const spring = shadow?.gripper_spring ? "右爪会主动回弹。" : "";
  if (kind === "return_home") {
    const release = "左爪会先卸力，双臂再按原路径回 HOME。";
    if (managed && shadow.gripper_open_on_start) {
      const opening = "双臂到位后，左爪原位使能并低速张开至设定的指尖间距";
      return shadow.state === "on"
        ? "请松开右爪，留出左爪张开空间。暂停跟随后，" +
            release +
            opening +
            "，左右夹爪对位后恢复跟随。" +
            spring
        : "请留出左爪张开空间。" + release + opening + "，随后卸力。";
    }
    if (shadow?.state !== "on")
      return managed ? release : "双臂将按原路径回 HOME。";
    if (!managed && shadow.gripper_mode !== "follow")
      return "回位时暂停跟随，核验通过后自动恢复。";
    if (!managed)
      return "回位时双臂和夹爪暂停跟随，核验通过后自动恢复。" + spring;
    return (
      "请松开右爪。暂停跟随后，" +
      release +
      "到位后重新使能并恢复跟随。" +
      spring
    );
  }
  if (shadow?.gripper_mode !== "follow") return;
  if (kind === "shadow_on" && shadow.gripper_open_on_start)
    return (
      "请留出左爪张开空间。左爪将原位使能并低速张开至设定的指尖间距。请松开右爪，左右夹爪对位后才开始跟随。" +
      spring
    );
  if (kind === "shadow_on")
    return (managed ? "左爪将使能并跟随右爪。" : "左爪将跟随右爪。") + spring;
  if (kind === "shadow_off")
    return (
      (managed
        ? "请先放下物体并松开右爪，左爪将停止跟随并卸力。"
        : "请先放下物体，左爪将停止跟随。") +
      (spring ? "右爪可能保持回弹力。" : "")
    );
}

export function CollectorDialog({
  kind,
  homeMargin,
  shadow,
  local,
  reason,
  onClose,
  onConfirm,
  onSave,
}: {
  kind: DialogKind;
  homeMargin: boolean;
  shadow?: CollectorState["shadow"];
  local?: HomeSnapshot;
  reason: string | null;
  onClose: () => void;
  onConfirm: (revision?: string) => void;
  onSave: (angles: Angles, source: HomeSnapshot) => Promise<void>;
}) {
  const [home, setHome] = useState(local);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const requiresHome = kind === "edit" || kind === "return_home";
  useEffect(() => {
    if (!requiresHome || local) return;
    const controller = new AbortController();
    getHome(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setHome(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [requiresHome, local]);

  const title = kind === "edit" ? "设置 HOME 点" : prompts[kind][0];
  const notice = !local && !reason && motionNotice(kind, shadow);
  return (
    <Modal title={title} onClose={onClose} locked={saving}>
      {kind === "edit" ? (
        <p>双臂共用一组角度，保存设置不会移动机械臂。</p>
      ) : (
        <p>{local ? "演示操作，仅更新当前页面。" : prompts[kind][2]}</p>
      )}
      {notice && <p className={styles.warning}>{notice}</p>}
      {homeMargin && !reason && (
        <p className={styles.warning}>
          当前关节已进入 2° 工作余量，将按原路径回 HOME。
        </p>
      )}
      {requiresHome && !home && !error && <p role="status">读取 HOME 设置…</p>}
      {kind === "return_home" && home && (
        <div className={styles.target}>
          <strong>{home.current.label}</strong>
          <span>途经点 · {home.current.via_deg.join("°  ")}°</span>
          <span>HOME · {home.current.home_deg.join("°  ")}°</span>
        </div>
      )}
      {(error || reason) && (
        <p role="alert" className={styles.warning}>
          {error || (kind === "edit" ? `当前只读，${reason}。` : reason)}
        </p>
      )}
      {kind === "edit" && home ? (
        <HomeForm
          data={home}
          onClose={onClose}
          blocked={!!reason}
          saving={saving}
          onSave={async (angles) => {
            setSaving(true);
            setError("");
            try {
              await onSave(angles, home);
              onClose();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        />
      ) : (
        <footer className={styles.footer}>
          <button type="button" onClick={onClose}>
            取消
          </button>
          {kind !== "edit" && (
            <button
              type="button"
              className={styles.primary}
              disabled={!!reason || (requiresHome && !home)}
              onClick={() => onConfirm(home?.revision)}
            >
              {prompts[kind][1]}
            </button>
          )}
        </footer>
      )}
    </Modal>
  );
}

function HomeForm({
  data,
  blocked: readOnly,
  saving,
  onSave,
  onClose,
}: {
  data: HomeSnapshot;
  blocked: boolean;
  saving: boolean;
  onSave: (angles: Angles) => void;
  onClose: () => void;
}) {
  const [point, setPoint] = useState(data.current);
  const [confirmed, setConfirmed] = useState(false);
  const baseline =
    data.versions.find((v) => v.name === "camdown_20261202") ??
    data.versions[0];
  const [reset, setReset] = useState(0);
  const blocked = readOnly || saving;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (blocked || !confirmed) return;
        const fields = new FormData(event.currentTarget);
        onSave({
          home_deg: fields.getAll("home_deg").map(Number),
          via_deg: fields.getAll("via_deg").map(Number),
        });
      }}
      onChange={(event) => {
        if (
          event.target instanceof HTMLInputElement &&
          event.target.type !== "checkbox"
        )
          setConfirmed(false);
      }}
    >
      <div className={styles.line}>
        <span>{point.label}</span>
        <button
          type="button"
          className={styles.restore}
          disabled={blocked}
          onClick={() => {
            setPoint(baseline);
            setConfirmed(false);
            setReset((n) => n + 1);
          }}
        >
          <RotateCcw size={14} />
          恢复默认
        </button>
      </div>
      <fieldset key={reset} className={styles.joints} disabled={blocked}>
        <span>关节</span>
        <span>HOME (°)</span>
        <span>途经点 (°)</span>
        {limits.map(([min, max], i) => (
          <div key={i}>
            <span>J{i + 1}</span>
            {(["home_deg", "via_deg"] as const).map((field) => (
              <input
                key={field}
                required
                name={field}
                aria-label={`J${i + 1} ${field === "home_deg" ? "HOME " : "途经点"}角度`}
                type="number"
                step="0.01"
                min={min}
                max={max}
                defaultValue={point[field][i]}
              />
            ))}
          </div>
        ))}
      </fieldset>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={blocked}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        已核对 HOME 和途经点的全部关节角度
      </label>
      <footer className={styles.footer}>
        <button type="button" disabled={saving} onClick={onClose}>
          取消
        </button>
        <button
          className={styles.primary}
          type="submit"
          disabled={blocked || !confirmed}
        >
          {saving ? "保存中…" : "保存设置"}
        </button>
      </footer>
    </form>
  );
}
