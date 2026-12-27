import {
  closestCorners,
  pointerWithin,
  DndContext,
  DragOverlay,
  useDroppable,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Todo, TodoSpace } from "@t3tools/contracts/todo";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "~/components/ui/button";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

import { AddRow, CountBadge, StateDot } from "./TodoBits";
import { CalendarAgenda, PlaceTask, PlanDays, useDayPlan } from "./TodoCalendar";
import { LaneCard, ParentHeader, TodayCard, type CardProps } from "./TodoCards";
import type { TodoActions } from "./todoActions";
import {
  dropOrder,
  firstOf,
  parentRuns,
  SortableGroup,
  SortableItem,
  sortIds,
  useTodoAnnouncements,
  useTodoSensors,
} from "./todoDnd";
import type { TodoNudge } from "./todoNudge";
import {
  cardsIn,
  doneToday,
  newestFirst,
  rankAt,
  TODO_STATE_LABEL,
  type TodoViewProps,
} from "./todoState";

const LANES = ["next", "today", "waiting", "done"] as const;
type Lane = (typeof LANES)[number];
type Columns = Readonly<Record<Lane, ReadonlyArray<Todo["id"]>>>;

/** Done keeps a month of todos; the lane shows the newest so it stays a glance, then more on asking. */
const DONE_LANE_STEP = 15;

const laneId = (lane: Lane) => `lane:${lane}`;
const laneFromId = (id: UniqueIdentifier) => LANES.find((lane) => laneId(lane) === id) ?? null;
const indexIn = (ids: ReadonlyArray<Todo["id"]>, id: UniqueIdentifier) =>
  ids.findIndex((other) => other === firstOf(id));

/** A phone shows one lane and hides the rest, which then measure as empty boxes at the edge. */
const shownLanes = (scroller: HTMLElement) =>
  [...scroller.querySelectorAll("section")].filter((lane) => lane.offsetWidth > 0);

/** How far into the board's padding a lane may sit before it counts as off screen. */
const EDGE_SLACK = 8;

/** Marks the board's edges that have a lane past them, for the fade and the arrow buttons. */
function markEdges(scroller: HTMLElement) {
  const frame = scroller.parentElement;
  const lanes = shownLanes(scroller);
  const first = lanes[0];
  const last = lanes[lanes.length - 1];
  if (!frame || !first || !last) return;
  const box = scroller.getBoundingClientRect();
  frame.toggleAttribute(
    "data-more-start",
    first.getBoundingClientRect().left < box.left + EDGE_SLACK,
  );
  frame.toggleAttribute(
    "data-more-end",
    last.getBoundingClientRect().right > box.right - EDGE_SLACK,
  );
}
const watchEdges = (scroller: HTMLDivElement | null) =>
  scroller ? observeResize(scroller, () => markEdges(scroller)) : undefined;

/** Scrolls the board one lane over, from an arrow button beside it. */
function scrollLane(button: HTMLElement, direction: 1 | -1) {
  const scroller = button.closest("[data-board-frame]")?.querySelector("[data-board-scroller]");
  const lane = scroller?.querySelector("section");
  if (!scroller || !lane) return;
  const gap = Number.parseFloat(getComputedStyle(scroller).columnGap) || 0;
  scroller.scrollBy({ left: direction * (lane.offsetWidth + gap), behavior: "smooth" });
}

/** A group of subtasks whose parent is in another lane reads as one card. */
const GROUP_CARD =
  "overflow-hidden rounded-lg border border-foreground/15 bg-card shadow-xs/5 dark:border-border dark:shadow-xs/5";

export interface BoardProps extends TodoViewProps {
  readonly actions: TodoActions;
  /** Where a todo added at the foot of a lane lands. */
  readonly landing: TodoSpace;
  readonly nudge: TodoNudge;
}

function Lane({
  lane,
  count,
  phoneHidden,
  header,
  children,
}: {
  readonly lane: Lane;
  /** One figure: the open count, or for Today once something is done, "2/8" done of the day. */
  readonly count: ReactNode;
  readonly phoneHidden: boolean;
  readonly header?: ReactNode;
  readonly children: ReactNode;
}) {
  const m = useMessages();
  const { setNodeRef, isOver } = useDroppable({ id: laneId(lane) });
  const isToday = lane === "today";
  return (
    <section
      ref={setNodeRef}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border p-2 transition-colors max-sm:w-full max-sm:border-0 max-sm:bg-transparent max-sm:p-0",
        // A hairline marks Today in light mode, where a wash would muddy the cards; dark takes a wash.
        isToday
          ? "border-primary/35 bg-accent/50 sm:min-w-64 sm:flex-[1.6] dark:border-primary/25 dark:bg-primary/10"
          : "border-transparent bg-accent/50 sm:min-w-60 sm:flex-1 dark:bg-muted/40",
        isOver && "ring-2 ring-foreground/20 ring-inset",
        phoneHidden && "max-sm:hidden",
      )}
    >
      {header ?? (
        <h2 className="flex h-7 items-center gap-2 px-1.5 text-base font-semibold max-sm:hidden">
          <StateDot state={lane} />
          {m(TODO_STATE_LABEL[lane])}
          <CountBadge count={count} />
        </h2>
      )}
      {children}
    </section>
  );
}

/** The phone shows one lane at a time, picked from a row of underlined tabs. */
function LaneTabs({
  todos,
  value,
  onChange,
}: {
  readonly todos: ReadonlyArray<Todo>;
  readonly value: Lane;
  readonly onChange: (lane: Lane) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div role="tablist" aria-label={gt`Lane`} className="flex border-b sm:hidden">
      {LANES.map((lane) => (
        <button
          key={lane}
          type="button"
          role="tab"
          aria-selected={lane === value}
          className="-mb-px flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-2 border-transparent text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 focus-visible:ring-inset aria-selected:border-foreground aria-selected:font-medium aria-selected:text-foreground"
          onClick={() => onChange(lane)}
        >
          {m(TODO_STATE_LABEL[lane])}
          <span className="text-xs text-muted-foreground tabular-nums">
            {cardsIn(todos, lane).length}
          </span>
        </button>
      ))}
    </div>
  );
}

/** What an empty lane says, so it reads as somewhere to drop a card rather than a gap. */
const EMPTY_LANE = {
  next: <T>Drop a todo here, or add what comes after today.</T>,
  today: <T>No todos planned.</T>,
  waiting: <T>Nothing waiting on anyone. Drop a todo here when it is stuck.</T>,
  done: <T>Nothing done yet. Tick a circle and it lands here.</T>,
} as const;

/**
 * The board. Today is a wide lane in the middle; cards drag between lanes and within one, and
 * the drop is saved as the person's own order. Inbox and Later live in their own views.
 */
export function TodosBoard({
  todos,
  showSpace,
  canEdit,
  openId,
  onOpen,
  actions,
  landing,
  nudge,
}: BoardProps) {
  const gt = useGT();
  const m = useMessages();
  const sensors = useTodoSensors();
  const announcements = useTodoAnnouncements(todos);
  const [phoneLane, setPhoneLane] = useState<Lane>("today");
  const [doneShown, setDoneShown] = useState(DONE_LANE_STEP);
  const [drag, setDrag] = useState<{
    readonly id: Todo["id"];
    readonly columns: Columns;
  } | null>(null);

  const plan = useDayPlan(actions.environmentId, todos);
  const activeCard = plan.pinned;
  const laneCards = (lane: Lane) => {
    const cards = cardsIn(todos, lane);
    if (lane === "today") return cards.filter((todo) => !plan.scheduled.has(todo.id));
    return lane === "done" ? newestFirst(cards).slice(0, doneShown) : cards;
  };
  const shown: Columns = {
    next: laneCards("next").map((todo) => todo.id),
    today: laneCards("today").map((todo) => todo.id),
    waiting: laneCards("waiting").map((todo) => todo.id),
    done: laneCards("done").map((todo) => todo.id),
  };
  const columns = drag?.columns ?? shown;
  const byId = (id: UniqueIdentifier) => todos.find((todo) => todo.id === id);
  const laneOf = (id: UniqueIdentifier, from: Columns = columns) =>
    laneFromId(id) ?? LANES.find((lane) => indexIn(from[lane], id) !== -1) ?? null;
  const dragged = drag ? (byId(drag.id) ?? null) : null;
  const lookup = (ids: ReadonlyArray<Todo["id"]>) =>
    ids.flatMap((id) => todos.filter((todo) => todo.id === id));
  // An open subtask quietly marks its parent's card too, so both ends of the link show.
  const openParentId = todos.find((todo) => todo.id === openId)?.parentId ?? null;

  /** The lifted copy takes the look of the lane it is over. */
  const overlay = (todo: Todo) => {
    const props: CardProps = {
      todo,
      todos,
      showSpace,
      selected: false,
      canEdit,
      actions,
      onOpen,
    };
    return laneOf(todo.id) === "today" || plan.scheduled.has(todo.id) ? (
      <TodayCard {...props} />
    ) : (
      <LaneCard {...props} />
    );
  };

  return (
    <div className="flex flex-1 flex-col gap-3 px-3 sm:px-6">
      <LaneTabs todos={todos} value={phoneLane} onChange={setPhoneLane} />
      <DndContext
        sensors={sensors}
        accessibility={{ announcements }}
        collisionDetection={(args) => {
          // Moving a card changes its size and its neighbours. Let the pointer pick the
          // lane first so those measurements can't bounce it back into the previous lane.
          const hits = pointerWithin(args);
          const gap = hits.find(({ id }) => String(id).startsWith("gap:"));
          if (gap) return [gap];
          const target = hits.find((hit) => laneFromId(hit.id) !== null);
          const lane = target && laneFromId(target.id);
          if (!lane) return [];
          const ids = new Set<UniqueIdentifier>(columns[lane]);
          ids.add(laneId(lane));
          return closestCorners({
            ...args,
            droppableContainers: args.droppableContainers.filter(({ id }) => ids.has(firstOf(id))),
          });
        }}
        onDragStart={({ active }) => {
          const todo = byId(active.id);
          if (todo) setDrag({ id: todo.id, columns: shown });
        }}
        onDragCancel={() => setDrag(null)}
        onDragOver={({ active, over }) => {
          if (drag === null || over === null) return;
          const from = laneOf(active.id);
          const to = laneOf(over.id);
          if (from === null || to === null || from === to) return;
          const target = columns[to];
          const overIndex = indexIn(target, over.id);
          const index = overIndex === -1 ? target.length : overIndex;
          setDrag({
            ...drag,
            columns: {
              ...columns,
              [from]: columns[from].filter((id) => id !== drag.id),
              [to]: [...target.slice(0, index), drag.id, ...target.slice(index)],
            },
          });
        }}
        onDragEnd={({ active, over }) => {
          const current = columns;
          setDrag(null);
          const todo = byId(active.id);
          const lane = laneOf(active.id, current);
          if (!todo || over === null) return;
          const gap = plan.day.gaps.find((item) => over.id === `gap:${item.start}`);
          if (plan.ready && gap && todo !== activeCard) {
            actions.schedule(todo, plan.placeAt(gap));
            return;
          }
          if (plan.scheduled.has(todo.id)) {
            const target = laneOf(over.id);
            if (target === "today") actions.schedule(todo, null);
            else if (target) {
              actions.move(todo, target);
              if (target === "waiting" && todo.waitingOn === null)
                onOpen(todo.id, { askWhy: true });
            }
            return;
          }
          if (lane === null || (lane === "today" && todo === activeCard)) return;
          const inList = (id: Todo["id"]) => lane !== "today" || id !== activeCard?.id;
          const order = dropOrder(
            parentRuns(lookup(current[lane].filter(inList)), todos),
            todo.id,
            over.id,
          );
          if (lane === "done") {
            if (todo.state !== "done") actions.move(todo, "done");
            return;
          }
          const index = order.indexOf(todo.id);
          const others = order
            .filter((id) => id !== todo.id)
            .flatMap((id) => todos.filter((other) => other.id === id));
          const rank = rankAt(others, index);
          if (todo.state !== lane) {
            actions.move(todo, lane, rank);
            if (lane === "waiting" && todo.waitingOn === null) onOpen(todo.id, { askWhy: true });
          } else if (index !== shown[lane].filter(inList).indexOf(todo.id) && rank !== undefined) {
            actions.reorder(todo, rank);
          }
        }}
      >
        {/* Lanes keep a readable width; a narrow window scrolls the board sideways instead. */}
        <div data-board-frame className="group/board relative -mx-3 flex flex-1 sm:-mx-6">
          <div
            ref={watchEdges}
            data-board-scroller
            data-drag-active={drag === null ? undefined : true}
            className="flex flex-1 items-stretch gap-3 overflow-x-auto px-3 pb-2 sm:px-6"
            onScroll={(event) => markEdges(event.currentTarget)}
          >
            {LANES.map((lane) => {
              const pinned =
                lane === "today" && activeCard && columns[lane].includes(activeCard.id)
                  ? activeCard
                  : null;
              const ids = columns[lane].filter((id) => id !== pinned?.id);
              const total = cardsIn(todos, lane).length;
              const units = parentRuns(lookup(ids), todos);
              const sortable = sortIds(units, drag?.id ?? null);
              // Fewer ids than cards means groups are moving whole, so their members take no drops.
              const sealed = drag !== null && sortable.length !== ids.length;
              const card = (todo: Todo, grouped: boolean) => (
                <SortableItem
                  key={todo.id}
                  id={todo.id}
                  disabled={!canEdit}
                  sealed={todo === pinned || plan.scheduled.has(todo.id) || (sealed && grouped)}
                >
                  {(itemDrag) => {
                    const props: CardProps = {
                      todo,
                      todos,
                      showSpace,
                      selected: todo.id === openId,
                      related: todo.id === openParentId,
                      canEdit,
                      actions,
                      onOpen,
                      drag: itemDrag,
                      ...(lane === "done" || todo === pinned ? {} : { nudge }),
                    };
                    const shape = grouped ? "flat" : "card";
                    return lane === "today" ? (
                      <TodayCard
                        {...props}
                        shape={shape}
                        placement={
                          canEdit && plan.ready && todo !== pinned && todo.state === "today" ? (
                            <PlaceTask plan={plan} todo={todo} actions={actions} />
                          ) : null
                        }
                      />
                    ) : (
                      <LaneCard {...props} shape={shape} />
                    );
                  }}
                </SortableItem>
              );
              const adder =
                lane === "done" ? null : (
                  <AddRow
                    label={<T>Add</T>}
                    placeholder={gt`Add to ${{ lane: m(TODO_STATE_LABEL[lane]) }}…`}
                    disabled={!canEdit}
                    onAdd={(title) => actions.save({ title, state: lane, space: landing })}
                  />
                );
              const finished = lane === "today" ? doneToday(todos) : 0;
              const open = lane === "today" ? total - plan.following.placed.length : total;
              const count =
                finished > 0 ? gt`${{ done: finished }}/${{ all: finished + open }} done` : open;
              return (
                <Lane
                  key={lane}
                  lane={lane}
                  count={count}
                  header={
                    lane === "today" && plan.visible ? <PlanDays plan={plan} count={count} /> : null
                  }
                  phoneHidden={lane !== phoneLane}
                >
                  {pinned && !plan.nextDay ? <ul>{card(pinned, false)}</ul> : null}
                  {lane === "today" ? (
                    <CalendarAgenda
                      plan={plan}
                      canEdit={canEdit}
                      actions={actions}
                      landing={landing}
                      renderCard={(todo) => card(todo, false)}
                      board
                    />
                  ) : null}
                  {ids.length === 0 && !pinned && !(lane === "today" && plan.ready) ? (
                    <div className="flex flex-col gap-2 rounded-lg border border-dashed border-foreground/15 p-2 pt-5 text-center text-xs text-balance text-muted-foreground">
                      <p className="px-2">{EMPTY_LANE[lane]}</p>
                      {adder ?? <span className="h-3" />}
                    </div>
                  ) : (
                    <>
                      <SortableContext items={sortable} strategy={verticalListSortingStrategy}>
                        <ul className="flex flex-col gap-1.5">
                          {units.map((unit) =>
                            unit.parent ? (
                              <SortableGroup
                                key={unit.id}
                                unit={unit}
                                sealed={sealed}
                                className={GROUP_CARD}
                                header={
                                  <ParentHeader
                                    parent={unit.parent}
                                    todos={todos}
                                    onOpen={onOpen}
                                  />
                                }
                              >
                                {unit.members.map((todo) => card(todo, true))}
                              </SortableGroup>
                            ) : (
                              unit.members.map((todo) => card(todo, false))
                            ),
                          )}
                        </ul>
                      </SortableContext>
                      {lane === "done" && total > ids.length ? (
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          className="self-center"
                          onClick={() => setDoneShown(doneShown + DONE_LANE_STEP)}
                        >
                          <ChevronDownIcon />
                          <T>Show older</T>
                        </Button>
                      ) : null}
                      {adder}
                    </>
                  )}
                </Lane>
              );
            })}
          </div>
          {/* Details lie over the board while open, and the board stays exactly as it was under them. */}
          {openId === null ? (
            <>
              {/* z-10 so the fades cover the cards' circles, which sit at z-10 themselves. */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 start-0 z-10 hidden w-16 bg-linear-to-r from-background from-40% to-transparent group-data-more-start/board:block max-sm:hidden"
              />
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 end-0 z-10 hidden w-16 bg-linear-to-l from-background from-40% to-transparent group-data-more-end/board:block max-sm:hidden"
              />
              {/* A solid backing, so the lane heading under an arrow never shows through it. */}
              <span className="absolute start-2 top-2 z-20 hidden rounded-full bg-background group-data-more-start/board:inline-flex max-sm:hidden">
                <Button
                  size="icon-sm-pill"
                  variant="outline"
                  aria-label={gt`Scroll to earlier lanes`}
                  onClick={(event) => scrollLane(event.currentTarget, -1)}
                >
                  <ChevronLeftIcon />
                </Button>
              </span>
              <span className="absolute end-2 top-2 z-20 hidden rounded-full bg-background group-data-more-end/board:inline-flex max-sm:hidden">
                <Button
                  size="icon-sm-pill"
                  variant="outline"
                  aria-label={gt`Scroll to later lanes`}
                  onClick={(event) => scrollLane(event.currentTarget, 1)}
                >
                  <ChevronRightIcon />
                </Button>
              </span>
            </>
          ) : null}
        </div>
        {createPortal(
          <DragOverlay dropAnimation={null} zIndex={100}>
            {dragged ? <ul>{overlay(dragged)}</ul> : null}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
    </div>
  );
}
