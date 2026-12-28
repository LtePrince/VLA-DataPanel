"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { Search } from "lucide-react";
import { sources, resultOf } from "@/lib/samples/batches";
import { useBatches } from "@/lib/samples/storage";
import { DataPagination, useDataPages } from "./DataPagination";
import { QualityReport } from "./QualityReport";
import styles from "./BatchExplorer.module.css";

export function BatchExplorer() {
  const params = useSearchParams();
  const batches = useBatches();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("全部");
  const [pending, setPending] = useState(false);
  const visible = batches.filter(
    (item) =>
      (source === "全部" || item.source === source) &&
      [item.id, item.product].some((text) =>
        text.toLowerCase().includes(query.trim().toLowerCase()),
      ) &&
      (!pending || item.episodes.some((ep) => resultOf(ep) === "待判")),
  );
  const { listRef, pageRows, resetPage, pagination } = useDataPages(visible);

  const id = params.get("batch");
  if (id) {
    const batch = batches.find((item) => item.id === id);
    return batch ? (
      <QualityReport key={id} batch={batch} />
    ) : (
      <section className={`panel ${styles.toolbar}`}>
        当前浏览器中没有这批记录。<Link href="/data">返回批次列表</Link>
      </section>
    );
  }
  return (
    <section ref={listRef} className={`panel ${styles.library}`}>
      <div className={styles.toolbar}>
        <div className="segmented" role="group" aria-label="采集来源">
          {["全部", ...sources].map((item) => (
            <button
              key={item}
              aria-pressed={source === item}
              onClick={() => {
                setSource(item);
                resetPage();
              }}
            >
              {item}
            </button>
          ))}
        </div>
        <label className={styles.filter}>
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => {
              setPending(e.target.checked);
              resetPage();
            }}
          />
          只看待判
        </label>
        <label className={styles.search}>
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              resetPage();
            }}
            placeholder="搜索商品或批次编号"
            aria-label="搜索商品或批次编号"
          />
        </label>
      </div>
      <table aria-label="采集批次">
        <thead>
          <tr>
            <th>商品 / 批次编号</th>
            <th className={styles.source}>采集来源</th>
            <th>总数</th>
            <th>待判</th>
            <th className={styles.extra}>合格</th>
            <th className={styles.extra}>不合格</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {pageRows.map((item) => {
            const results = item.episodes.map(resultOf);
            return (
              <tr key={item.id}>
                <td>
                  <strong>{item.product}</strong>
                  <code>{item.id}</code>
                  <small className={styles.inlineSource}>{item.source}</small>
                </td>
                <td className={styles.source}>{item.source}</td>
                <td>{results.length}</td>
                {(["待判", "合格", "不合格"] as const).map((label) => {
                  const total = results.filter(
                    (value) => value === label,
                  ).length;
                  return (
                    <td
                      key={label}
                      className={label === "待判" ? undefined : styles.extra}
                      data-verdict={total ? label : undefined}
                    >
                      {total}
                    </td>
                  );
                })}
                <td>
                  <Link
                    href={`/data?batch=${encodeURIComponent(item.id)}`}
                    aria-label={`质检 ${item.product} ${item.id}`}
                  >
                    质检
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!visible.length && <p className={styles.empty}>没有符合条件的批次</p>}
      <DataPagination label="采集批次分页" {...pagination} />
      <footer>共 {visible.length} 批 · 记录保存在当前浏览器</footer>
    </section>
  );
}
