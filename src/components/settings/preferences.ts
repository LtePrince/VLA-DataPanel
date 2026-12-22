"use client";

import { useSyncExternalStore } from "react";

export const choices = {
  angle: { deg: "度 (°)", rad: "弧度 (rad)" },
  length: { mm: "毫米 (mm)", m: "米 (m)" },
  time: { local: "本地时间", utc: "UTC" },
  sky: { show: "显示", hide: "隐藏" },
} as const;
export type Preference = keyof typeof choices;
const change = "vla-preferences";
const storageKey = (key: Preference) => `vla.display.${key}`;

// 订阅同页和其他标签页的变化，静态页面以每组的第一个选项渲染。
function subscribe(notify: () => void) {
  window.addEventListener(change, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(change, notify);
    window.removeEventListener("storage", notify);
  };
}

export function usePreference(key: Preference) {
  const defaultValue = Object.keys(choices[key])[0];
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        const value = localStorage.getItem(storageKey(key));
        return value && Object.hasOwn(choices[key], value)
          ? value
          : defaultValue;
      } catch {
        return defaultValue;
      }
    },
    () => defaultValue,
  );
}

export function savePreference(key: Preference, value?: string) {
  try {
    if (value === undefined) localStorage.removeItem(storageKey(key));
    else localStorage.setItem(storageKey(key), value);
    window.dispatchEvent(new Event(change));
    return true;
  } catch {
    return false;
  }
}
