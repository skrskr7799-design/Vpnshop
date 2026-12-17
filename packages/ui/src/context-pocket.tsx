import type { ReactNode } from "react";
import { Button, ActionRail } from "./index";
import { geometryAttributes } from "./geometry/core";

/** Presentation only. Selection, permitted actions and their outcomes remain caller-owned. */
export function ContextPocket({ count, onClear, children }: {
  count: number; onClear: () => void; children: ReactNode;
}) {
  if (count <= 0) return null;
  return <section className="mz-context-pocket" aria-label="Действия с выбранными записями" {...geometryAttributes("rounded","card")}>
    <div className="mz-context-pocket-heading">
      <strong role="status">Выбрано: {count}</strong>
      <Button variant="quiet" onClick={onClear}>Снять выбор</Button>
    </div>
    <ActionRail label="Доступные действия">{children}</ActionRail>
  </section>;
}

/** Only currently available items, in their displayed order. Never persist selection. */
export function selectedContextRows<T extends { id: string }>(rows: readonly T[], selected: ReadonlySet<string>): T[] {
  return rows.filter(row => selected.has(row.id));
}
