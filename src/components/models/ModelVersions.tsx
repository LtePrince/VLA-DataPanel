"use client";

import {
  ArrowUpRight,
  Box,
  ChevronRight,
  GitBranch,
  Layers,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { versions, type ModelVersion } from "@/lib/samples/versions";
import styles from "./ModelVersions.module.css";

export function ModelVersions() {
  const [family, setFamily] = useState("全部");
  const [selected, setSelected] = useState<ModelVersion>(versions[0]);
  const visible = versions.filter(
    (item) => family === "全部" || item.family === family,
  );
  const active = visible.includes(selected) ? selected : visible[0];

  return (
    <div className={styles.workspace}>
      <section className={`panel ${styles.list}`}>
        <div className={styles.header}>
          <h2 className="panel-heading">
            <Layers size={19} />
            版本列表
          </h2>
          <div className="segmented" role="group" aria-label="模型系列">
            {["全部", "VLA", "ACT"].map((name) => (
              <button
                key={name}
                aria-pressed={family === name}
                onClick={() => setFamily(name)}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        {visible.map((item) => (
          <button
            className={styles.row}
            key={item.id}
            onClick={() => setSelected(item)}
            aria-pressed={active === item}
          >
            <Box size={21} />
            <span>
              <strong>
                {item.family}-Pick {item.version}
              </strong>
              <time dateTime={item.date}>{item.date}</time>
            </span>
            <span className={styles.score}>
              成功率 <b>{item.successes}%</b>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </section>
      <section className={`panel ${styles.detail}`} aria-live="polite">
        <h2 className="panel-heading">
          <GitBranch size={19} />
          版本详情
        </h2>
        <h3>
          {active.family}-Pick <span>{active.version}</span>
        </h3>
        <p>{active.note}</p>
        <dl>
          <div>
            <dt>创建日期</dt>
            <dd>{active.date}</dd>
          </div>
          <div>
            <dt>训练数据集</dt>
            <dd>{active.dataset}</dd>
          </div>
          <div>
            <dt>训练步数</dt>
            <dd>{active.steps.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>验证成功数</dt>
            <dd>{active.successes} / 100</dd>
          </div>
        </dl>
        <Link href={`/inference?model=${active.id}`}>
          查看推理样例 <ArrowUpRight size={17} />
        </Link>
      </section>
    </div>
  );
}
