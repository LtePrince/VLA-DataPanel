import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { LogEntry, LogPage, LogSource } from "@/lib/logs";

const run = promisify(execFile);
const units = {
  datacenter: "vla-datacenter.service",
  datapanel: "vla-datapanel.service",
};
const pageSize = 200;

export function decodeCursor(value: string) {
  if (!/^[\w-]{1,1024}$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64url");
  const raw = bytes.toString();
  // 仅将 journalctl 自身返回的字段形式作为 --cursor 的值。
  if (
    bytes.toString("base64url") !== value ||
    !/^[a-z]=[0-9a-f]+(?:;[a-z]=[0-9a-f]+)+$/.test(raw)
  )
    return null;
  return raw;
}

function parseEntry(line: string): LogEntry {
  const row = JSON.parse(line);
  const timestamp = Number(row.__REALTIME_TIMESTAMP) / 1000;
  if (!row.__CURSOR || !Number.isFinite(timestamp))
    throw new Error("日志格式无效");
  // journalctl 的 JSON 输出会把含非打印字符的消息编码为字节数组。
  const message = Array.isArray(row.MESSAGE)
    ? Buffer.from(row.MESSAGE).toString()
    : String(row.MESSAGE ?? "");
  return {
    cursor: Buffer.from(row.__CURSOR).toString("base64url"),
    timestamp,
    message,
    priority: Number(row.PRIORITY ?? 6),
  };
}

export async function readJournal(
  source: LogSource,
  after: boolean,
  cursor: string | null,
  signal: AbortSignal,
): Promise<LogPage | null> {
  // 包含游标自身以核实日志轮转后仍然连续，再多取一条判断还有没有下一页。
  const { stdout } = await run(
    "/usr/bin/journalctl",
    [
      "--user",
      "--unit=" + units[source],
      "--no-pager",
      "--quiet",
      "--output=json",
      "--output-fields=MESSAGE,PRIORITY",
      "--all",
      "--lines=" + (pageSize + (cursor ? 2 : 1)),
      ...(after ? [] : ["--reverse"]),
      ...(cursor ? ["--cursor=" + cursor] : []),
    ],
    { signal, timeout: 5000, maxBuffer: 24 * 1024 * 1024 },
  );
  const rows = stdout.split("\n").filter(Boolean).map(parseEntry);
  if (
    cursor &&
    rows.shift()?.cursor !== Buffer.from(cursor).toString("base64url")
  )
    return null;
  const entries = rows.slice(0, pageSize);
  return {
    entries: after ? entries : entries.reverse(),
    hasMore: rows.length > pageSize,
  };
}
