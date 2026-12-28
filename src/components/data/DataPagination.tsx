import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./DataPagination.module.css";

const PAGE_SIZE = 10;

export function useDataPages<T>(items: T[]) {
  const listRef = useRef<HTMLElement>(null);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  // 删除或刷新后记住新的末页，后续新增数据时不跳页。
  if (page > pages) setPage(pages);
  const start = (page - 1) * PAGE_SIZE;
  return {
    listRef,
    pageRows: items.slice(start, start + PAGE_SIZE),
    resetPage: () => setPage(1),
    pagination: {
      page,
      pages,
      total: items.length,
      onChange(next: number) {
        if (next === page) return;
        setPage(next);
        const list = listRef.current;
        if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView();
      },
    },
  };
}

export function DataPagination({
  label,
  page,
  pages,
  total,
  onChange,
}: {
  label: string;
  page: number;
  pages: number;
  total: number;
  onChange: (page: number) => void;
}) {
  if (pages <= 1) return null;
  const first = Math.max(1, Math.min(page - 2, pages - 4));
  const numbers = Array.from(
    { length: Math.min(5, pages) },
    (_, i) => first + i,
  );
  return (
    <nav className={styles.pagination} aria-label={label}>
      <span aria-live="polite">
        第 {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)}{" "}
        条，共 {total} 条
      </span>
      <div>
        <button
          type="button"
          aria-label="上一页"
          disabled={page === 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={16} />
          <span>上一页</span>
        </button>
        {numbers.map((n) => (
          <button
            type="button"
            key={n}
            aria-label={`第 ${n} 页`}
            aria-current={n === page ? "page" : undefined}
            onClick={() => onChange(n)}
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          aria-label="下一页"
          disabled={page === pages}
          onClick={() => onChange(page + 1)}
        >
          <span>下一页</span>
          <ChevronRight size={16} />
        </button>
      </div>
    </nav>
  );
}
