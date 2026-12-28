import { useId, useRef, useState, useSyncExternalStore } from "react";
import { Check, ChevronDown, LockKeyhole, Search, Tag } from "lucide-react";
import { products, type Product } from "@/lib/products";
import styles from "./ProductPicker.module.css";

const storageKey = "vla.collection.products.v1";
let selection: string | undefined;

function readSelection() {
  if (selection !== undefined) return selection;
  try {
    return sessionStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}

function subscribe(update: () => void) {
  window.addEventListener(storageKey, update);
  return () => window.removeEventListener(storageKey, update);
}

// 只在当前标签页记住选择，避免其他采集页面改变下一次提交的商品。
export function useProductSelection() {
  const saved = useSyncExternalStore(subscribe, readSelection, () => "");
  const ids = saved.split(",");
  const product = products.find((item) => item.id === ids[0]);
  const recent = ids.flatMap((id) => products.filter((item) => item.id === id));

  function select(next?: Product) {
    selection = next
      ? [next, ...recent.filter((item) => item !== next)]
          .slice(0, 2)
          .map((item) => item.id)
          .join(",")
      : "";
    try {
      sessionStorage.setItem(storageKey, selection);
    } catch {
      // 禁用浏览器存储时仍可在本页连续采集。
    }
    window.dispatchEvent(new Event(storageKey));
  }
  return { product, recent, select };
}

export function ProductPicker({
  product,
  recent,
  select,
  disabled,
  recording,
}: {
  product?: Product | null;
  recent: Product[];
  select: (product?: Product) => void;
  disabled: boolean;
  recording: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  if (disabled && open) setOpen(false);

  const term = query.trim().toLowerCase();
  const items = term
    ? products.filter(
        ({ name, id }) =>
          name.includes(term) || id.toLowerCase().includes(term),
      )
    : [...recent, ...products.filter((item) => !recent.includes(item))];

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function choose(next?: Product) {
    select(next);
    close();
  }

  return (
    <div
      className={styles.picker}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") close();
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-label="选择商品"
        aria-expanded={open}
        aria-describedby={listId + "-value"}
        className={styles.trigger}
        disabled={disabled}
        onClick={() => {
          setQuery("");
          setActive(0);
          setOpen(!open);
        }}
      >
        <Tag size={16} />
        商品
        <span id={listId + "-value"} data-empty={!product}>
          {product?.name ?? (recording ? "未打标签" : "选择商品（可选）")}
        </span>
        {recording ? <LockKeyhole size={15} /> : <ChevronDown size={16} />}
      </button>
      {open && (
        <div className={styles.menu}>
          <label className={styles.search}>
            <Search size={15} />
            <input
              autoFocus
              role="combobox"
              aria-label="搜索商品名称或编号"
              placeholder="搜索商品名称或编号"
              aria-controls={listId}
              aria-expanded="true"
              aria-activedescendant={items[active] && listId + active}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (!items.length || event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  choose(items[active]);
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  const index = (active + step + items.length) % items.length;
                  setActive(index);
                  document
                    .getElementById(listId + index)
                    ?.scrollIntoView({ block: "nearest" });
                }
              }}
            />
          </label>
          <div role="listbox" id={listId} aria-label="商品列表">
            {items.map((item, index) => (
              <button
                key={item.id}
                id={listId + index}
                role="option"
                aria-selected={item.id === product?.id}
                type="button"
                tabIndex={-1}
                data-active={active === index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(item)}
              >
                {item.name}
                {!term && recent.includes(item) && <small>最近</small>}
                <code>{item.id}</code>
                {item.id === product?.id && <Check size={16} />}
              </button>
            ))}
          </div>
          {!items.length && <p role="status">没有匹配的商品</p>}
          {product && (
            <button
              type="button"
              className={styles.clear}
              onClick={() => choose()}
            >
              清除选择
            </button>
          )}
        </div>
      )}
    </div>
  );
}
