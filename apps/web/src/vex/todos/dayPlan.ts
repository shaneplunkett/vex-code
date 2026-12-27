import type { Todo, TodoCalendarEvent } from "@t3tools/contracts/todo";

export interface Gap {
  readonly start: number;
  readonly end: number;
  readonly cards: Todo[];
}

type Row = { readonly event: TodoCalendarEvent } | { readonly gap: Gap };

export function planDay(
  events: readonly TodoCalendarEvent[],
  cards: readonly Todo[],
  start: number,
  end: number,
  now: number,
) {
  const rows: Row[] = [];
  const gaps: Gap[] = [];
  const earlier: TodoCalendarEvent[] = [];
  const notes: TodoCalendarEvent[] = [];
  let cursor = start;
  const addGap = (until: number) => {
    if (until <= cursor || until <= now) return;
    // Keep the original boundary as time passes: tasks stay put until their gap ends.
    const gap = {
      start: cursor,
      end: until,
      cards: cards.filter((todo) => {
        if (!todo.plannedAt) return false;
        const at = Date.parse(todo.plannedAt);
        return at >= cursor && at < until;
      }),
    };
    gaps.push(gap);
    rows.push({ gap });
  };
  // Events arrive in start order. Overlaps and back-to-back meetings leave no gap.
  for (const event of events) {
    if (event.allDay) {
      notes.push(event);
      continue;
    }
    const finish = Date.parse(event.end);
    if (finish <= now) earlier.push(event);
    if (event.transparency === "free") {
      if (finish > now) notes.push(event);
      continue;
    }
    if (finish > now) {
      addGap(Date.parse(event.start));
      rows.push({ event });
    }
    cursor = Math.max(cursor, finish);
  }
  addGap(end);
  return { start, end, rows, gaps, earlier, notes, placed: gaps.flatMap((gap) => gap.cards) };
}
