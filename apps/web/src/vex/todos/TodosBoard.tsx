import type { Todo } from "@t3tools/contracts";
import { T, useMessages } from "gt-react";

import { cn } from "~/lib/utils";

import { LaneCard, TodayCard } from "./TodoBits";
import { cardsIn, TODO_STATE_LABEL, type TodoViewProps } from "./todoState";

const LANES = ["next", "today", "waiting", "done"] as const;
/** Done keeps a month of todos; the lane shows the newest so it stays a glance. */
const DONE_LANE_LIMIT = 15;

const newestFirst = (todos: ReadonlyArray<Todo>) =>
  todos.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** The board. Today is a wide lane of big cards; Inbox and Later live in their own views. */
export function TodosBoard({ todos, showSpace, canEdit, openId, onOpen, onSave }: TodoViewProps) {
  const m = useMessages();
  return (
    // The app styles scrollbar width only; a sideways one needs its height set to match.
    <div className="flex snap-x scroll-px-5 items-start gap-3 overflow-x-auto px-5 pb-2 sm:scroll-px-6 sm:px-6 [&::-webkit-scrollbar]:h-1.5">
      {LANES.map((state) => {
        const all = cardsIn(todos, state);
        const cards = state === "done" ? newestFirst(all).slice(0, DONE_LANE_LIMIT) : all;
        const isToday = state === "today";
        return (
          <section
            key={state}
            className={cn(
              "flex shrink-0 snap-start flex-col gap-2 rounded-xl p-2 sm:shrink",
              // On a phone only one lane fits, so Today goes first.
              isToday
                ? "w-[min(26rem,85vw)] bg-accent max-sm:order-first sm:min-w-80 sm:flex-[1.6]"
                : "w-64 bg-muted/40 sm:min-w-52 sm:flex-1",
            )}
          >
            <h2
              className={cn(
                "flex items-baseline gap-2 px-1.5 pt-1 font-semibold",
                isToday ? "text-base" : "text-sm",
              )}
            >
              {m(TODO_STATE_LABEL[state])}
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {all.length}
              </span>
            </h2>
            <ul className="flex flex-col gap-2">
              {cards.map((todo) =>
                isToday ? (
                  <TodayCard
                    key={todo.id}
                    todo={todo}
                    todos={todos}
                    showSpace={showSpace}
                    selected={todo.id === openId}
                    canEdit={canEdit}
                    onOpen={onOpen}
                    onSave={onSave}
                  />
                ) : (
                  <LaneCard
                    key={todo.id}
                    todo={todo}
                    todos={todos}
                    showSpace={showSpace}
                    selected={todo.id === openId}
                    canEdit={canEdit}
                    onOpen={onOpen}
                    onSave={onSave}
                  />
                ),
              )}
            </ul>
            {all.length === 0 ? (
              <p className="px-1.5 py-3 text-xs text-muted-foreground">
                <T>Nothing here.</T>
              </p>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
