import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DraggableSyntheticListeners,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Todo } from "@t3tools/contracts/todo";
import { useGT } from "gt-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "~/lib/utils";

import { parentOf, rankAt } from "./todoState";

/** What a card needs to be picked up: it drags by its whole face, by mouse or a long press. */
export interface TodoDrag {
  readonly ref: (node: HTMLElement | null) => void;
  readonly style: CSSProperties;
  readonly listeners: DraggableSyntheticListeners;
  readonly dragging: boolean;
}

/** A press on a button inside a card is a press, not the start of a drag. */
export const stopDrag = { onMouseDown: stopEvent, onTouchStart: stopEvent };
function stopEvent(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

export function useTodoSensors() {
  return useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
}

export function useTodoAnnouncements(todos: ReadonlyArray<Todo>): Announcements {
  const gt = useGT();
  const name = (id: UniqueIdentifier) => todos.find((todo) => todo.id === id)?.title ?? String(id);
  return {
    onDragStart: ({ active }) => gt`Picked up ${{ item: name(active.id) }}.`,
    onDragOver: () => undefined,
    onDragMove: () => undefined,
    onDragEnd: ({ active, over }) =>
      over === null
        ? gt`Put ${{ item: name(active.id) }} back.`
        : gt`Dropped ${{ item: name(active.id) }}.`,
    onDragCancel: ({ active }) => gt`Put ${{ item: name(active.id) }} back.`,
  };
}

function useTodoDrag(id: Todo["id"], disabled: boolean, sealed: boolean): TodoDrag {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id,
    disabled: { draggable: disabled, droppable: disabled || sealed },
  });
  return {
    ref: setNodeRef,
    style: { transform: CSS.Translate.toString(transform), transition },
    listeners,
    dragging: isDragging,
  };
}

export function SortableItem({
  id,
  disabled,
  sealed = false,
  children,
}: {
  readonly id: Todo["id"];
  readonly disabled: boolean;
  /** In a group that moves as one, so nothing drops beside it. */
  readonly sealed?: boolean;
  readonly children: (drag: TodoDrag) => ReactNode;
}) {
  return children(useTodoDrag(id, disabled, sealed));
}

/** One todo, or a run of two or more sibling subtasks shown together under their parent's name. */
export interface TodoUnit {
  /** The todo's id, or the group's own. */
  readonly id: string;
  /** Set for a group. */
  readonly parent: Todo | null;
  readonly members: ReadonlyArray<Todo>;
}

const GROUP = "group:";

/** The todo a group's id stands for when it is dropped on: its first member. */
export const firstOf = (id: UniqueIdentifier) =>
  String(id).startsWith(GROUP) ? String(id).slice(GROUP.length) : id;

export function parentRuns(
  cards: ReadonlyArray<Todo>,
  todos: ReadonlyArray<Todo>,
): ReadonlyArray<TodoUnit> {
  const runs: Array<Array<Todo>> = [];
  for (const todo of cards) {
    const run = runs.at(-1);
    const sibling =
      run !== undefined &&
      todo.parentId !== null &&
      run[0]?.parentId === todo.parentId &&
      parentOf(todos, todo) !== null;
    if (run && sibling) run.push(todo);
    else runs.push([todo]);
  }
  return runs.flatMap((run): ReadonlyArray<TodoUnit> => {
    const first = run[0];
    const parent = first ? parentOf(todos, first) : null;
    return parent && first
      ? [{ id: GROUP + first.id, parent, members: run }]
      : run.map((todo) => ({ id: todo.id, parent: null, members: [todo] }));
  });
}

/**
 * What the list sorts while `activeId` moves. A todo from outside every group moves past whole
 * groups, so the gap opens above or below one and never inside it.
 */
export function sortIds(units: ReadonlyArray<TodoUnit>, activeId: UniqueIdentifier | null) {
  const member = units.some(
    (unit) => unit.parent !== null && unit.members.some((todo) => todo.id === activeId),
  );
  return activeId === null || member
    ? units.flatMap((unit) => unit.members.map((todo): string => todo.id))
    : units.map((unit) => unit.id);
}

/** The order of the todos once `activeId` is dropped on `overId`. */
export function dropOrder(
  units: ReadonlyArray<TodoUnit>,
  activeId: UniqueIdentifier,
  overId: UniqueIdentifier,
): ReadonlyArray<Todo["id"]> {
  const ids = sortIds(units, activeId);
  const from = ids.indexOf(String(activeId));
  const to = ids.indexOf(String(overId));
  const moved = from === -1 || to === -1 ? ids : arrayMove(ids, from, to);
  const expand = new Map<string, ReadonlyArray<Todo["id"]>>();
  for (const unit of units) {
    expand.set(
      unit.id,
      unit.members.map((todo) => todo.id),
    );
    for (const todo of unit.members) expand.set(todo.id, [todo.id]);
  }
  return moved.flatMap((id) => expand.get(id) ?? []);
}

/**
 * A run of subtasks in one group, their parent's name at the top. While a todo from outside moves,
 * the group moves as one piece.
 */
export function SortableGroup({
  unit,
  sealed,
  header,
  className,
  children,
}: {
  readonly unit: TodoUnit;
  readonly sealed: boolean;
  readonly header: ReactNode;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const { setNodeRef, transform, transition } = useSortable({
    id: unit.id,
    disabled: { draggable: true, droppable: !sealed },
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-todo-group
      className={cn("flex flex-col", className)}
    >
      {header}
      <ul className="flex flex-col pb-1">{children}</ul>
    </li>
  );
}

/**
 * A list the person can put in their own order. The overlay is a copy of the card, lifted; the
 * card left behind is the gap it will drop into.
 */
export function SortableTodos({
  items,
  todos,
  disabled,
  descending = false,
  className,
  onReorder,
  renderItem,
  renderOverlay,
  renderHeader,
  groupClassName,
}: {
  readonly items: ReadonlyArray<Todo>;
  /** The whole list, for names in announcements and for gathering subtasks by parent. */
  readonly todos: ReadonlyArray<Todo>;
  readonly disabled: boolean;
  /** Shown newest first, so higher ranks come first. */
  readonly descending?: boolean;
  readonly className?: string;
  readonly onReorder: (todo: Todo, rank: number) => void;
  /** `grouped` is true for a subtask that sits in a group under its parent's name. */
  readonly renderItem: (todo: Todo, drag: TodoDrag, grouped: boolean) => ReactNode;
  readonly renderOverlay: (todo: Todo) => ReactNode;
  /** Gathers runs of sibling subtasks into a group under this header. */
  readonly renderHeader?: (parent: Todo) => ReactNode;
  /** How a group looks in this list, such as a card of its own on the board. */
  readonly groupClassName?: string;
}) {
  const sensors = useTodoSensors();
  const announcements = useTodoAnnouncements(todos);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const active = items.find((todo) => todo.id === activeId) ?? null;
  const units: ReadonlyArray<TodoUnit> = renderHeader
    ? parentRuns(items, todos)
    : items.map((todo) => ({ id: todo.id, parent: null, members: [todo] }));
  const ids = sortIds(units, activeId);
  // Fewer ids than todos means groups are moving whole, so their members take no drops.
  const sealed = activeId !== null && ids.length !== items.length;
  return (
    <DndContext
      sensors={sensors}
      accessibility={{ announcements }}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToFirstScrollableAncestor]}
      onDragStart={({ active: picked }) => setActiveId(picked.id)}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={({ active: dropped, over }) => {
        setActiveId(null);
        if (over === null || dropped.id === over.id) return;
        const order = dropOrder(units, dropped.id, over.id);
        const todo = items.find((item) => item.id === dropped.id);
        const index = order.findIndex((id) => id === dropped.id);
        if (todo === undefined || index === -1) return;
        const others = order
          .filter((id) => id !== todo.id)
          .flatMap((id) => items.filter((item) => item.id === id));
        const rank = rankAt(others, index, descending);
        if (rank !== undefined) onReorder(todo, rank);
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul data-drag-active={activeId === null ? undefined : true} className={className}>
          {units.map((unit) => {
            const item = (todo: Todo) => (
              <SortableItem
                key={todo.id}
                id={todo.id}
                disabled={disabled}
                sealed={sealed && unit.parent !== null}
              >
                {(drag) => renderItem(todo, drag, unit.parent !== null)}
              </SortableItem>
            );
            return unit.parent && renderHeader ? (
              <SortableGroup
                key={unit.id}
                unit={unit}
                sealed={sealed}
                header={renderHeader(unit.parent)}
                className={groupClassName}
              >
                {unit.members.map(item)}
              </SortableGroup>
            ) : (
              unit.members.map(item)
            );
          })}
        </ul>
      </SortableContext>
      {createPortal(
        <DragOverlay dropAnimation={null} zIndex={100}>
          {active ? <ul>{renderOverlay(active)}</ul> : null}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
