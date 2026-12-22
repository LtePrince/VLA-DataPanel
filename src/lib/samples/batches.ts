// 两页共用同一组本地示例，按录像或会话分批。质检结果与采集现场保留数分别统计。
export const sources = ["主从遥操作", "手持 UMI"] as const;
export type Source = (typeof sources)[number];
export const verdicts = ["合格", "待判", "不合格"] as const;

export type Batch = {
  id: string;
  product: string;
  source: Source;
  episodes: {
    seconds: number;
    locked?: boolean;
    review?: "合格" | "不合格";
    verdict: (typeof verdicts)[number];
    reason: string;
  }[];
};

export const batches: Batch[] = [
  {
    id: "teleop_1218_02",
    product: "矿泉水",
    source: "主从遥操作",
    episodes: [
      { seconds: 8, verdict: "合格", reason: "起点在容差内" },
      { seconds: 9.2, verdict: "待判", reason: "未测出起点" },
      {
        seconds: 6.4,
        verdict: "不合格",
        locked: true,
        reason: "现场丢弃，已锁定",
      },
    ],
  },
  {
    id: "X3_1218_01",
    product: "罐装咖啡",
    source: "手持 UMI",
    episodes: [
      { seconds: 10, verdict: "合格", reason: "起点在容差内" },
      { seconds: 8.7, verdict: "合格", reason: "起点在容差内" },
      { seconds: 7.9, verdict: "不合格", reason: "起点偏移超出容差" },
      { seconds: 10.5, verdict: "待判", reason: "未识别到货框" },
    ],
  },
  {
    id: "teleop_1217_02",
    product: "盒装牛奶",
    source: "主从遥操作",
    episodes: [
      { seconds: 8.6, verdict: "合格", reason: "起点在容差内" },
      { seconds: 8.2, verdict: "合格", reason: "起点在容差内" },
      { seconds: 9.7, verdict: "合格", reason: "起点在容差内" },
      {
        seconds: 6.2,
        verdict: "不合格",
        locked: true,
        reason: "录制中断，已锁定",
      },
    ],
  },
  {
    id: "X3_1217_01",
    product: "袋装麦片",
    source: "手持 UMI",
    episodes: [
      { seconds: 9.1, verdict: "合格", reason: "起点在容差内" },
      { seconds: 8.7, verdict: "合格", reason: "起点在容差内" },
      { seconds: 9.9, verdict: "合格", reason: "起点在容差内" },
    ],
  },
];

type Episode = Batch["episodes"][number];
export function resultOf(episode: Episode) {
  return episode.locked ? episode.verdict : (episode.review ?? episode.verdict);
}
