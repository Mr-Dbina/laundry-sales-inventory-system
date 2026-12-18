// CMP-5: full table from 640 px; stacked cards below, same fields, no horizontal page scroll.
import type { ReactNode } from 'react';
import { cx } from './ui';

export type Column<T> = {
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'right';
  /** Shown as the card title on mobile instead of a label/value row. */
  primary?: boolean;
};

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  caption,
  onRowClick,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  caption: string;
  onRowClick?: (row: T) => void;
}) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-lg border border-border sm:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-surface text-muted">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.header}
                  scope="col"
                  className={cx('px-3 py-2 font-medium', c.align === 'right' && 'text-right')}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={rowKey(r)}
                onClick={onRowClick && (() => onRowClick(r))}
                className={cx(
                  'border-t border-border hover:bg-surface-2',
                  onRowClick && 'cursor-pointer',
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.header}
                    className={cx('px-3 py-2', c.align === 'right' && 'num text-right')}
                  >
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-2 sm:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li
            key={rowKey(r)}
            onClick={onRowClick && (() => onRowClick(r))}
            className="rounded-lg border border-border bg-surface p-4"
          >
            {columns
              .filter((c) => c.primary)
              .map((c) => (
                <div key={c.header} className="mb-2 font-semibold break-words">
                  {c.cell(r)}
                </div>
              ))}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {columns
                .filter((c) => !c.primary && c.header)
                .map((c) => (
                  <div key={c.header} className="contents">
                    <dt className="text-muted">{c.header}</dt>
                    <dd className={cx('min-w-0 text-right break-words', c.align && 'num')}>
                      {c.cell(r)}
                    </dd>
                  </div>
                ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
