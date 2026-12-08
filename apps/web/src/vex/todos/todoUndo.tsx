import { useGT } from "gt-react";
import { CheckIcon, XIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

interface Undo {
  readonly key: number;
  /** What happened, such as "Moved to Today". */
  readonly label: string;
  readonly title: string;
  /** The one action the bar offers; Undo unless it says otherwise. */
  readonly action?: string;
  readonly onAction: () => void;
}

const UNDO_SHOWN_MS = 6000;

let current: Undo | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const read = () => current;

function dismissUndo() {
  clearTimeout(timer);
  current = null;
  emit();
}

/** Offers one Undo, or another follow-up, at a time; a newer change replaces the older offer. */
export function offerUndo(undo: Omit<Undo, "key">) {
  clearTimeout(timer);
  current = { ...undo, key: (current?.key ?? 0) + 1 };
  emit();
  timer = setTimeout(dismissUndo, UNDO_SHOWN_MS);
}

/**
 * The small bar that offers Undo, on one line with the title cut short. The page and the
 * panel each place one where it suits them.
 */
export function TodoUndoBar({ className }: { readonly className: string }) {
  const gt = useGT();
  const undo = useSyncExternalStore(subscribe, read, read);
  return (
    <div className={cn("pointer-events-none z-50", className)}>
      {undo ? (
        <div
          key={undo.key}
          role="status"
          className="pointer-events-auto flex h-10 max-w-md min-w-0 items-center gap-2 rounded-lg border bg-popover ps-3 pe-1 text-sm text-popover-foreground shadow-lg shadow-black/25 transition-[opacity,translate] duration-200 starting:translate-y-2 starting:opacity-0"
        >
          <CheckIcon aria-hidden className="size-4 shrink-0 text-success" />
          <span className="shrink-0 font-medium">{undo.label}</span>
          <span className="min-w-0 truncate text-muted-foreground">{undo.title}</span>
          <Button
            size="xs"
            variant="ghost"
            className="shrink-0"
            onClick={() => {
              dismissUndo();
              undo.onAction();
            }}
          >
            {undo.action ?? gt`Undo`}
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="shrink-0"
            aria-label={gt`Dismiss`}
            onClick={dismissUndo}
          >
            <XIcon />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
