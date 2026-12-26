export const sources = { datacenter: "DataCenter", datapanel: "DataPanel" };
export type LogSource = keyof typeof sources;

export type LogEntry = {
  cursor: string;
  timestamp: number;
  message: string;
  priority: number;
};

export type LogPage = {
  entries: LogEntry[];
  hasMore: boolean;
};

export const logLevels = ["info", "warning", "error"] as const;
type LogLevel = (typeof logLevels)[number];

function messageLevel({ message, priority }: LogEntry): LogLevel {
  if (
    priority <= 3 ||
    /^\s*\[?(?:ERROR|CRITICAL|FATAL)\b|^[\w.]*(?:Error|Exception):/i.test(
      message,
    )
  )
    return "error";
  if (priority === 4 || /^\s*\[?WARN(?:ING)?\b/i.test(message))
    return "warning";
  return "info";
}

export function classifyLogs(entries: LogEntry[]) {
  // journal 可能逐行存储 Python 堆栈。先按原始顺序识别，再执行级别和关键词筛选。
  let traceback = false;
  return entries.map((entry) => {
    const { message } = entry;
    traceback =
      /^(?:Traceback \(|During handling of the above exception|The above exception was the direct cause)|^\s+File ".+", line \d+/.test(
        message,
      ) ||
      (traceback && /^(?:\s|$)/.test(message));
    const level: LogLevel = traceback ? "error" : messageLevel(entry);
    return { ...entry, level };
  });
}
