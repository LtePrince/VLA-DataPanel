"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import styles from "./TooltipLayer.module.css";

const delay = 120;
const gap = 10;

function trigger(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-tooltip]")
    : null;
}

function snapshot(anchor: HTMLElement) {
  const { tooltip, tooltipLabel, tooltipTone } = anchor.dataset;
  return { anchor, text: tooltip, label: tooltipLabel, tone: tooltipTone };
}

type Tip = ReturnType<typeof snapshot>;

// 整个页面共用一个提示层。捕获指针事件，禁用的原生按钮也能说明原因。
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip>();
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    let timer: number | undefined;
    let active: HTMLElement | null = null;
    const updates = new MutationObserver(() => {
      if (active?.dataset.tooltip) setTip(snapshot(active));
      else hide();
    });

    function hide() {
      window.clearTimeout(timer);
      updates.disconnect();
      active = null;
      setTip(undefined);
    }
    function show(anchor: HTMLElement, immediate: boolean) {
      hide();
      active = anchor;
      function open() {
        if (!anchor.isConnected || !anchor.dataset.tooltip) return;
        setTip(snapshot(anchor));
        // 轮询会改变状态灯和按钮的说明，更新内容时不重新计时。
        updates.observe(anchor, {
          attributeFilter: [
            "data-tooltip",
            "data-tooltip-label",
            "data-tooltip-tone",
          ],
        });
      }
      if (immediate) open();
      else timer = window.setTimeout(open, delay);
    }
    function enter(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      const anchor = trigger(event.target);
      if (anchor && anchor !== active) show(anchor, false);
    }
    function leave(event: PointerEvent) {
      if (active && trigger(event.relatedTarget) !== active) hide();
    }
    function focus(event: FocusEvent) {
      const anchor = trigger(event.target);
      if (anchor && anchor.matches(":focus-visible")) show(anchor, true);
      else hide();
    }
    function key(event: KeyboardEvent) {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ")
        hide();
    }
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    document.addEventListener("pointerover", enter, options);
    document.addEventListener("pointerout", leave, options);
    document.addEventListener("pointerdown", hide, options);
    document.addEventListener("focusin", focus, options);
    document.addEventListener("focusout", hide, options);
    document.addEventListener("keydown", key, options);
    document.addEventListener("visibilitychange", hide, options);
    document.addEventListener("fullscreenchange", hide, options);
    window.addEventListener("scroll", hide, options);
    window.addEventListener("resize", hide, options);
    window.addEventListener("blur", hide, options);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      updates.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const { anchor } = tip;
    const box = ref.current;
    const target = anchor.getBoundingClientRect();
    const center = target.left + target.width / 2;
    const width = document.documentElement.clientWidth;
    const above = target.top >= box.offsetHeight + gap * 2;
    const left = Math.max(
      gap,
      Math.min(center - box.offsetWidth / 2, width - box.offsetWidth - gap),
    );
    const top = above
      ? target.top - box.offsetHeight - gap
      : target.bottom + gap;
    box.style.left = left + "px";
    box.style.top =
      Math.max(
        gap,
        Math.min(top, window.innerHeight - box.offsetHeight - gap),
      ) + "px";
    box.dataset.side = above ? "top" : "bottom";
    box.style.setProperty(
      "--arrow",
      Math.min(box.offsetWidth - 14, Math.max(14, center - left)) + "px",
    );
    anchor.setAttribute("aria-describedby", id);
    return () => anchor.removeAttribute("aria-describedby");
  }, [tip, id]);

  if (!tip) return null;
  const Icon =
    tip.tone === "warning"
      ? CircleAlert
      : tip.tone === "ready"
        ? CircleCheck
        : Info;
  const root = document.fullscreenElement;
  return createPortal(
    <div
      id={id}
      ref={ref}
      role="tooltip"
      className={styles.tip}
      data-tone={tip.tone}
    >
      <Icon size={15} aria-hidden="true" />
      <div>
        {tip.label && <strong>{tip.label}</strong>}
        {tip.text}
      </div>
    </div>,
    root && root !== document.documentElement ? root : document.body,
  );
}
