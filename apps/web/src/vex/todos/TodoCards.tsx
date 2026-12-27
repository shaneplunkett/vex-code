import type { Todo, TodoState } from "@t3tools/contracts/todo";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronDownIcon,
  CornerDownRightIcon,
  ListChecksIcon,
  PauseIcon,
  PlayIcon,
  SquarePenIcon,
  SunIcon,
} from "lucide-react";
import { useState, type MouseEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";

import {
  AgentMark,
  CardMenu,
  lightSplit,
  CompleteCircle,
  type MenuPoint,
  metaShape,
  MOVE_KEYS,
  StateDot,
  TextAction,
  THREAD_KEY,
  TipWithKey,
  TodoMeta,
  WaitingLine,
} from "./TodoBits";
import type { TodoActions } from "./todoActions";
import { stopDrag, type TodoDrag } from "./todoDnd";
import { focusTodo, type TodoNudge } from "./todoNudge";
import {
  isClosed,
  subtaskProgress,
  subtasksOf,
  TODO_STATE_LABEL,
  type TodoOpen,
} from "./todoState";

export interface CardProps {
  readonly todo: Todo;
  /** The whole list, for the todo's parent and subtasks. */
  readonly todos: ReadonlyArray<Todo>;
  readonly showSpace: boolean;
  readonly selected: boolean;
  readonly canEdit: boolean;
  readonly actions: TodoActions;
  readonly onOpen: TodoOpen;
  /** Left out where the list's order is not the person's, such as Done. */
  readonly nudge?: TodoNudge;
  /** A subtask of this todo is open in details, so it gets a quiet mark of its own. */
  readonly related?: boolean;
  /** Left out for the lifted copy that follows the pointer. */
  readonly drag?: TodoDrag;
}

/**
 * How a todo sits: a card of its own, a full-width row in a list, or a flat row inside a group
 * card on the board.
 */
type Shape = "card" | "row" | "flat";

/** Moving to Waiting with no reason opens the todo with the cursor in "Waiting on". */
export const moveTodo = (
  { todo, actions, onOpen }: Pick<CardProps, "todo" | "actions" | "onOpen">,
  state: TodoState,
) => {
  actions.move(todo, state);
  if (state === "waiting" && todo.waitingOn === null) onOpen(todo.id, { askWhy: true });
};

/**
 * The parent's name at the top of a group of its subtasks. Its arrow sits where a circle would, so
 * the rows below line up under its title the way they do under a parent card's title.
 */
export function ParentHeader({
  parent,
  todos,
  onOpen,
}: {
  readonly parent: Todo;
  /** The whole list, for the parent's subtask progress. */
  readonly todos: ReadonlyArray<Todo>;
  readonly onOpen: TodoOpen;
}) {
  const progress = subtaskProgress(todos, parent);
  return (
    <div
      data-split-of={parent.id}
      className="flex min-w-0 items-start gap-1 px-1.5 pt-1.5 pb-1 text-xs leading-5 text-muted-foreground data-lit:text-foreground"
      onPointerEnter={() => lightSplit(parent.id, true)}
      onPointerLeave={() => lightSplit(parent.id, false)}
    >
      <button
        type="button"
        {...stopDrag}
        className="flex min-w-0 cursor-pointer items-start gap-2.5 rounded-md px-1.5 text-start outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-foreground/40 focus-visible:ring-inset"
        onClick={() => onOpen(parent.id)}
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
          <CornerDownRightIcon className="size-3.5" />
        </span>
        <span className="line-clamp-2 min-w-0">{parent.title}</span>
      </button>
      {progress === null ? null : (
        <span className="inline-flex h-5 shrink-0 items-center gap-1 tabular-nums">
          <ListChecksIcon className="size-3" />
          {progress}
        </span>
      )}
    </div>
  );
}

const CARD_CONTROLS = "button, a, input, textarea, select, [role], [contenteditable]";

/**
 * The face every card and row shares: the whole of it opens the todo, it rings on keyboard focus,
 * and drags by any part that is not a button. A card about to be ticked dims as it goes.
 */
function CardShell({
  todo,
  selected,
  related = false,
  drag,
  shape,
  nested = false,
  compact = false,
  onOpen,
  onRename,
  onContextMenu,
  children,
}: Pick<CardProps, "todo" | "selected" | "related" | "drag" | "onOpen"> & {
  readonly shape: Shape;
  /** A finished card keeps to one quiet line. */
  readonly compact?: boolean;
  /** A subtask under its parent's title in the side panel, indented like a group's rows. */
  readonly nested?: boolean;
  readonly onRename: () => void;
  readonly onContextMenu: ((event: MouseEvent) => void) | undefined;
  readonly children: ReactNode;
}) {
  const lifted = drag === undefined;
  return (
    <li
      ref={drag?.ref}
      style={drag?.style}
      {...drag?.listeners}
      data-selected={selected || undefined}
      data-related={(related && !selected) || undefined}
      data-doing={todo.doing || undefined}
      data-dragging={drag?.dragging || undefined}
      // A parent split across lanes and its group header elsewhere light each other up.
      data-split-of={todo.id}
      onPointerEnter={() => lightSplit(todo.id, true)}
      onPointerLeave={() => lightSplit(todo.id, false)}
      onContextMenu={onContextMenu}
      // The open button lies under the title and details, which take the click instead. So a
      // click anywhere on this card that is not on one of its controls opens it too.
      onClick={(event) => {
        const card = event.currentTarget;
        const target = event.target;
        if (!(target instanceof Element) || target.closest("li") !== card) return;
        const control = target.closest(CARD_CONTROLS);
        if (control === null || control === card || !card.contains(control)) onOpen(todo.id);
      }}
      className={cn(
        !lifted && "cursor-pointer",
        "group/card relative flex items-start gap-2.5 transition-[background-color,border-color,opacity] duration-300 has-[[data-completing]]:opacity-60 has-[[data-todo-open]:focus-visible]:ring-2 has-[[data-todo-open]:focus-visible]:ring-foreground/40 has-[[data-todo-open]:focus-visible]:ring-inset",
        shape === "card" &&
          "rounded-lg border bg-card px-3 py-2.5 hover:border-foreground/25 data-doing:border-primary/40 data-related:border-foreground/35 data-lit:border-foreground/35 data-selected:border-foreground/70 data-selected:ring-1 data-selected:ring-foreground/70 data-selected:ring-inset",
        // Light lanes are pale, so cards need a firmer edge and shadow to lift off them.
        shape === "card" &&
          !lifted &&
          "border-foreground/15 shadow-xs/5 dark:border-border dark:shadow-xs/5",
        compact && "py-1.5",
        shape === "row" &&
          "px-3 py-2.5 hover:bg-accent has-[[data-todo-open]:active]:bg-accent sm:rounded-lg pointer-coarse:py-3",
        // Rows under a parent sit with their circle under the parent's title, and the hairline
        // between them starts there too, so a group does not read as cards inside a card.
        shape === "flat" &&
          "mx-1 rounded-lg py-2 ps-9.5 pe-2 not-first:before:absolute not-first:before:inset-x-0 not-first:before:start-9.5 not-first:before:-end-1 not-first:before:top-0 not-first:before:border-t not-first:before:border-border/70",
        nested &&
          "py-2 ps-10.5 not-first:before:absolute not-first:before:inset-x-0 not-first:before:start-10.5 not-first:before:top-0 not-first:before:border-t not-first:before:border-border/70",
        shape !== "card" &&
          "data-selected:bg-accent data-selected:ring-1 data-selected:ring-foreground/50 data-selected:ring-inset",
        "data-dragging:border-dashed data-dragging:border-foreground/30 data-dragging:bg-muted/40 data-dragging:shadow-none data-dragging:*:invisible",
        lifted &&
          "rotate-2 cursor-grabbing rounded-lg border bg-card shadow-2xl ring-1 ring-foreground/20 dark:shadow-black dark:ring-foreground/25",
      )}
    >
      <button
        type="button"
        data-todo-open={todo.id}
        aria-label={todo.title}
        aria-current={selected || undefined}
        className="absolute inset-0 cursor-pointer rounded-lg outline-none"
        onClick={() => onOpen(todo.id)}
      />
      {/* The rename key presses this, since the menu that offers Rename is not open. */}
      <button type="button" hidden data-todo-rename onClick={onRename} />
      {todo.doing ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-2 start-0 w-0.75 rounded-e-full bg-primary"
        />
      ) : null}
      {children}
    </li>
  );
}

/**
 * Straight hairlines between a list's rows. A border on the row itself would curl round the
 * corners its hover fill needs.
 */
export const ROW_RULES =
  "*:relative *:not-first:before:pointer-events-none *:not-first:before:absolute *:not-first:before:inset-x-0 *:not-first:before:top-0 *:not-first:before:border-t *:not-first:before:border-border/70";

/**
 * Actions show while the card is pointed at, holds keyboard focus or has a menu open, and always
 * on touch screens. They float over the card, so showing them never moves anything, and step
 * aside while the card is being ticked off or anything is dragged.
 */
const SHOWN =
  "hidden group-hover/card:flex group-has-[:focus-visible]/card:flex has-data-popup-open:flex pointer-coarse:flex group-has-[[data-completing]]/card:invisible [[data-drag-active]_&]:invisible";

/**
 * Actions laid over the end of a line on the card's own colour, with a short fade on their left
 * so the details under them trail off instead of being cut.
 */
function Veil({ shape, children }: { readonly shape: Shape; readonly children: ReactNode }) {
  // A row lies on the page, not a card. A selected row or flat row is tinted with the translucent
  // accent, so the veil lays the same tint on top.
  const onPage = shape === "row";
  const tinted = shape !== "card";
  return (
    <div
      {...stopDrag}
      className={cn(
        "absolute end-0 z-10 items-center",
        onPage ? "inset-y-0" : "bottom-0 h-4",
        SHOWN,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-full w-6 bg-linear-to-r from-transparent",
          onPage ? "to-background" : "to-card",
        )}
      >
        {tinted ? (
          <span
            className={cn(
              "block size-full from-transparent to-accent group-data-selected/card:bg-linear-to-r",
              onPage && "group-hover/card:bg-linear-to-r",
            )}
          />
        ) : null}
      </span>
      <span className={cn("flex h-full", onPage ? "bg-background" : "bg-card")}>
        <span
          className={cn(
            "flex h-full items-center gap-0.5",
            tinted && "group-data-selected/card:bg-accent",
            onPage && "group-hover/card:bg-accent",
          )}
        >
          {children}
        </span>
      </span>
    </div>
  );
}

const selectOnMount = (element: HTMLTextAreaElement | null) => element?.select();

/**
 * The title, or an editor in its place while it is being renamed. The editor wraps and grows
 * with the same font and spot as the title, so the card keeps its height.
 */
function Title({
  todo,
  actions,
  renaming,
  onDone,
  agent,
  strong = false,
  oneLine = false,
  twoLines = false,
  trailing,
  className,
}: Pick<CardProps, "todo" | "actions"> & {
  readonly renaming: boolean;
  readonly onDone: () => void;
  /** The agent mark, when it is the only detail and so has no line of its own. */
  readonly agent: boolean;
  readonly strong?: boolean;
  /** Rows keep to one line and cut a long title short, hovered or not. */
  readonly oneLine?: boolean;
  /** The narrow thread panel has room for a second line. */
  readonly twoLines?: boolean;
  /** Quiet marks after a short title, dropped when the title fills its line. */
  readonly trailing?: ReactNode;
  readonly className?: string;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState(todo.title);
  const text = cn("text-sm leading-5 wrap-break-word", strong && "font-medium");
  const split = todo.title.lastIndexOf(" ") + 1;
  const head = todo.title.slice(0, split);
  const last = todo.title.slice(split);
  if (renaming) {
    const finish = (save: boolean) => {
      const title = draft.replace(/\s+/g, " ").trim();
      if (save && title && title !== todo.title) actions.save({ id: todo.id, title });
      onDone();
      requestAnimationFrame(() => focusTodo(todo.id));
    };
    return (
      <textarea
        ref={selectOnMount}
        {...stopDrag}
        rows={1}
        value={draft}
        aria-label={gt`Rename ${{ title: todo.title }}`}
        className={cn(
          text,
          // The title's own box and font, so only the caret and the selection show it is editing.
          "relative z-20 field-sizing-content w-auto min-w-0 flex-1 resize-none bg-transparent p-0 outline-none selection:bg-primary/35 selection:text-foreground",
          oneLine && "h-5 overflow-hidden whitespace-nowrap",
        )}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            finish(true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setDraft(todo.title);
            finish(false);
          }
        }}
      />
    );
  }
  return (
    <div className={cn("flex min-w-0 items-start gap-1.5", className)}>
      <span
        className={cn(
          text,
          "min-w-0 transition-colors group-has-[[data-completing]]/card:text-muted-foreground group-has-[[data-completing]]/card:line-through",
          oneLine && "truncate",
          twoLines && "line-clamp-2",
          isClosed(todo.state) && "text-muted-foreground line-through",
        )}
      >
        {agent ? (
          <>
            {head}
            {/* The last word and the mark never part, so the mark never sits on a line alone. */}
            <span className="whitespace-nowrap">
              {last}
              <AgentMark className="ms-1.5 align-middle" />
            </span>
          </>
        ) : (
          todo.title
        )}
      </span>
      {trailing ? (
        <span className="flex h-5 min-w-0 flex-1 basis-0 items-center">{trailing}</span>
      ) : null}
    </div>
  );
}

/** "On it now" stays in sight while it is true, with its way out beside it. */
function DoingRow({
  todo,
  canEdit,
  actions,
  className = "self-start",
  details = null,
}: Pick<CardProps, "todo" | "canEdit" | "actions"> & {
  readonly className?: string;
  /** The space and other quiet marks, which sit on this line rather than trailing the title. */
  readonly details?: ReactNode;
}) {
  if (!todo.doing) return null;
  return (
    <div
      {...stopDrag}
      className={cn(
        "relative z-10 flex items-center gap-1.5",
        details === null ? className : "self-stretch",
      )}
    >
      <span className="inline-flex h-5 items-center gap-1.5 rounded-full bg-primary/12 px-2 text-xs font-medium text-primary">
        <span aria-hidden className="size-1.5 rounded-full bg-primary" />
        <T>On it now</T>
      </span>
      <Button
        size="xs"
        variant="ghost-muted"
        disabled={!canEdit}
        onClick={() => actions.setDoing(todo, false)}
      >
        <PauseIcon />
        <T context="button: stop working on this todo for now">Stop</T>
      </Button>
      {details === null ? null : (
        <span className="ms-auto flex min-w-0 justify-end">{details}</span>
      )}
    </div>
  );
}

/**
 * A card's subtasks as the same rows a group of subtasks uses, under the card's title: a tick, the
 * title, and its status when that differs from the card's, split by hairlines.
 */
function CardSubtasks({
  todo,
  todos,
  canEdit,
  actions,
  className,
}: Pick<CardProps, "todo" | "todos" | "canEdit" | "actions"> & { readonly className: string }) {
  const m = useMessages();
  const subtasks = subtasksOf(todos, todo).filter((subtask) => subtask.state !== "letgo");
  if (subtasks.length === 0) return null;
  return (
    <ol
      className={cn(
        "mt-1 -me-3 flex flex-col divide-y divide-border/70 border-t border-border/70",
        className,
      )}
    >
      {subtasks.map((subtask) => (
        <li key={subtask.id} className="flex min-w-0 items-start gap-2.5 py-2 pe-3">
          <CompleteCircle
            todo={subtask}
            size="sm"
            className="mt-0.5"
            disabled={!canEdit}
            onToggle={() => actions.toggleDone(subtask)}
          />
          <div
            className={cn(
              "min-w-0 flex-1 text-sm leading-5 wrap-break-word",
              isClosed(subtask.state) && "text-muted-foreground line-through",
            )}
          >
            {subtask.title}
            {subtask.doing && todo.state === "today" ? (
              <DoingRow todo={subtask} actions={actions} canEdit={canEdit} />
            ) : null}
          </div>
          {subtask.state !== todo.state && !isClosed(subtask.state) ? (
            <span className="inline-flex h-5 shrink-0 items-center gap-1 text-xs text-muted-foreground">
              <StateDot state={subtask.state} />
              {m(TODO_STATE_LABEL[subtask.state])}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/**
 * The buttons a card or row shows on hover. Cards with a details line name their main action;
 * cards without one keep to "⋯", and rows use icons, named in their tooltips.
 */
function useCardActions(
  props: CardProps & {
    readonly renaming: boolean;
    readonly onRename: () => void;
    readonly mode: "named" | "menu" | "icons" | "panel";
    /** Inbox and Later rows sort with a button per place instead of one main action. */
    readonly moves?: RowMoves | undefined;
  },
): {
  readonly tools: ReactNode;
  readonly onContextMenu: ((event: MouseEvent) => void) | undefined;
} {
  const { todo, canEdit, nudge, renaming, onRename, mode, moves } = props;
  const gt = useGT();
  const [menuAt, setMenuAt] = useState<MenuPoint | null>(null);
  // Out of the way while renaming, and on the lifted copy that follows the pointer.
  if (renaming || props.drag === undefined) return { tools: null, onContextMenu: undefined };
  const iconOnly = mode === "icons" || mode === "panel";
  const doing =
    todo.state === "today" ? () => props.actions.setDoing(todo, !todo.doing) : undefined;
  const main =
    mode === "menu" || moves ? null : todo.state === "today" ? (
      // While on it, "On it now" and Stop are always in sight instead.
      todo.doing ? null : (
        <TextAction
          label={gt({ context: "button: begin working on this todo" })`Start`}
          shortcut="S"
          icon={<PlayIcon />}
          iconOnly={iconOnly}
          disabled={!canEdit}
          onClick={() => props.actions.setDoing(todo, !todo.doing)}
        />
      )
    ) : isClosed(todo.state) ? null : (
      <TextAction
        label={gt`Do today`}
        text={gt({ context: "todo list column" })`Today`}
        shortcut="T"
        icon={<SunIcon />}
        iconOnly={iconOnly}
        disabled={!canEdit}
        onClick={() => moveTodo(props, "today")}
      />
    );
  const buttons = moves
    ? moves.map((move, index) => (
        <Tooltip key={move.to}>
          <TooltipTrigger
            render={
              <Button
                size="xs"
                variant={index === 0 ? "secondary" : "ghost-muted"}
                disabled={!canEdit}
                onClick={() => moveTodo(props, move.to)}
              />
            }
          >
            {move.label}
          </TooltipTrigger>
          <TooltipPopup>
            <TipWithKey label={move.label} shortcut={MOVE_KEYS[move.to]} />
          </TooltipPopup>
        </Tooltip>
      ))
    : null;
  const startThread = () => props.actions.startThread(todo);
  return {
    tools: (
      <>
        {buttons ?? main}
        {/* Only where the details line has room; a corner or reason line keeps to "⋯". */}
        {mode === "named" || mode === "panel" ? (
          <TextAction
            label={gt`Start a thread`}
            shortcut={THREAD_KEY}
            icon={<SquarePenIcon />}
            iconOnly
            disabled={!canEdit}
            onClick={startThread}
          />
        ) : null}
        <CardMenu
          todo={todo}
          disabled={!canEdit}
          at={menuAt}
          onClose={() => setMenuAt(null)}
          onMove={(state) => moveTodo(props, state)}
          onRename={onRename}
          onDoing={doing}
          onNudge={nudge ? (direction) => nudge(todo, direction) : undefined}
          onThread={startThread}
        />
      </>
    ),
    // A right-click opens the same menu as "⋯", where the pointer is.
    onContextMenu: canEdit
      ? (event) => {
          event.preventDefault();
          setMenuAt({ x: event.clientX, y: event.clientY });
        }
      : undefined,
  };
}

/** A card's line of details, with its actions laid over the end of it. */
function MetaLine({
  meta,
  tools,
  shape,
}: {
  readonly meta: ReactNode;
  readonly tools: ReactNode;
  readonly shape: Shape;
}) {
  return (
    <div className="relative flex min-h-4 min-w-0 items-start">
      {meta}
      {tools === null ? null : <Veil shape={shape}>{tools}</Veil>}
    </div>
  );
}

/** "⋯" in the top corner of a card with no details line; the title wraps short of it. */
function CornerTools({ tools }: { readonly tools: ReactNode }) {
  if (tools === null) return null;
  return (
    <div {...stopDrag} className={cn("absolute end-2 top-2 z-10 items-center", SHOWN)}>
      {tools}
    </div>
  );
}

/** The Today card: subtasks inline and foldable, one tick to finish, actions on hover. */
export function TodayCard(
  props: CardProps & {
    /** The lifted copy starts folded, so it stays small while it moves. */
    readonly subtasksOpen?: boolean;
    readonly placement?: ReactNode;
    /** The side panel shows Today as rows, like its Inbox; a group on the board, as flat rows. */
    readonly shape?: Shape;
    /** A subtask row under its parent's title in the side panel. */
    readonly nested?: boolean;
  },
) {
  const { todo, todos, canEdit, actions } = props;
  const shape = props.shape ?? "card";
  const nested = props.nested ?? false;
  // A subtask row leaves the space to its parent or group header.
  const showSpace = props.showSpace && shape !== "flat" && !nested;
  const gt = useGT();
  const [open, setOpen] = useState(props.subtasksOpen ?? true);
  const [renaming, setRenaming] = useState(false);
  const onRename = () => setRenaming(true);
  const progress = subtaskProgress(todos, todo);
  const details = props.placement ? "line" : metaShape({ todo, todos, showSpace });
  const { tools, onContextMenu } = useCardActions({
    ...props,
    renaming,
    onRename,
    mode: shape === "row" ? "panel" : details === "line" ? "named" : "menu",
  });
  const small = shape === "flat" || nested;
  const meta = (
    <TodoMeta
      todo={todo}
      todos={todos}
      showSpace={showSpace}
      panel={shape === "row"}
      subtasks={
        progress === null ? undefined : (
          <button
            type="button"
            {...stopDrag}
            aria-expanded={open}
            aria-label={open ? gt`Hide subtasks` : gt`Show subtasks`}
            className="relative z-10 -my-0.5 inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-accent px-1.5 tabular-nums outline-none hover:bg-input hover:text-foreground focus-visible:ring-2 focus-visible:ring-foreground/40 focus-visible:ring-inset"
            onClick={() => setOpen(!open)}
          >
            <ListChecksIcon className="size-3" />
            {progress}
            <ChevronDownIcon className={cn("size-3", !open && "-rotate-90")} />
          </button>
        )
      }
    />
  );
  const circle = (
    <CompleteCircle
      todo={todo}
      animate
      size={small ? "sm" : "md"}
      className={small ? "mt-0.5" : ""}
      disabled={!canEdit}
      onToggle={() => actions.toggleDone(todo)}
    />
  );
  const shell = { ...props, shape, nested, onRename, onContextMenu };
  const title = (
    <Title
      todo={todo}
      actions={actions}
      renaming={renaming}
      onDone={() => setRenaming(false)}
      agent={details === "agent" || (shape === "row" && todo.addedBy === "agent")}
      twoLines={shape === "row"}
      strong={shape === "card" || (shape === "row" && !nested)}
      trailing={shape !== "row" && details === "trail" && !todo.doing ? meta : undefined}
      className={shape === "row" || details === "line" ? "" : "pe-6"}
    />
  );
  const heading =
    props.placement && !renaming ? (
      <div className="flex min-w-0 items-start justify-between gap-1">
        {title}
        {props.placement}
      </div>
    ) : (
      title
    );
  if (shape === "row") {
    return (
      <CardShell {...shell}>
        {circle}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <RowLine panel title={heading} meta={meta} tools={tools} />
          <DoingRow {...props} />
          {open ? <CardSubtasks {...props} className="-mb-3" /> : null}
        </div>
      </CardShell>
    );
  }
  return (
    <CardShell {...shell}>
      {circle}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {heading}
        <WaitingLine
          todo={todo}
          todos={todos}
          onAskWhy={() => props.onOpen(todo.id, { askWhy: true })}
        />
        {details === "line" ? <MetaLine meta={meta} tools={tools} shape={shape} /> : null}
        <DoingRow {...props} details={details === "trail" ? meta : null} />
        {open ? <CardSubtasks {...props} className="-mb-2.5" /> : null}
      </div>
      {details === "line" ? null : <CornerTools tools={tools} />}
    </CardShell>
  );
}

/** A board card in Next, Waiting or Done: a tick, a title, one quiet line of details. */
export function LaneCard(props: CardProps & { readonly shape?: "card" | "flat" }) {
  const { todo, todos, canEdit, actions } = props;
  const shape = props.shape ?? "card";
  const showSpace = props.showSpace && shape !== "flat";
  // Finished work steps back: one line, a small tick, no details.
  const compact = shape === "card" && isClosed(todo.state);
  const [renaming, setRenaming] = useState(false);
  const onRename = () => setRenaming(true);
  const details = compact ? "none" : metaShape({ todo, todos, showSpace });
  const meta = <TodoMeta todo={todo} todos={todos} showSpace={showSpace} />;
  // A waiting card with no meta line ends on its reason, so its actions sit there instead.
  const onReason = todo.state === "waiting" && details !== "line";
  const reason = (
    <WaitingLine
      todo={todo}
      todos={todos}
      room={onReason}
      onAskWhy={() => props.onOpen(todo.id, { askWhy: true })}
    />
  );
  const { tools, onContextMenu } = useCardActions({
    ...props,
    renaming,
    onRename,
    // On a reason line the main action is just its icon, so the reason keeps to two lines.
    mode: details === "line" ? "named" : onReason ? "icons" : "menu",
  });
  return (
    <CardShell
      {...props}
      shape={shape}
      compact={compact}
      onRename={onRename}
      onContextMenu={onContextMenu}
    >
      <CompleteCircle
        todo={todo}
        animate
        size={shape === "flat" || compact ? "sm" : "md"}
        className={shape === "flat" || compact ? "mt-0.5" : ""}
        disabled={!canEdit}
        onToggle={() => actions.toggleDone(todo)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Title
          todo={todo}
          actions={actions}
          renaming={renaming}
          onDone={() => setRenaming(false)}
          agent={details === "agent"}
          oneLine={compact}
          trailing={details === "trail" ? meta : undefined}
          className={details === "line" || onReason ? "" : "pe-6"}
        />
        {onReason ? <MetaLine meta={reason} tools={tools} shape={shape} /> : reason}
        {details === "line" ? <MetaLine meta={meta} tools={tools} shape={shape} /> : null}
        <DoingRow {...props} />
      </div>
      {details === "line" || onReason ? null : <CornerTools tools={tools} />}
    </CardShell>
  );
}

/**
 * Keep the panel’s controls separate from the date and fold button, even on hover.
 */
function RowLine({
  panel = false,
  title,
  meta,
  tools,
}: {
  readonly panel?: boolean;
  readonly title: ReactNode;
  readonly meta: ReactNode;
  readonly tools: ReactNode;
}) {
  if (panel) {
    return (
      <div className="flex min-w-0 flex-col gap-0.5">
        {title}
        <div className="flex min-h-5 items-center justify-between gap-1">
          {meta}
          {tools ? (
            <span
              {...stopDrag}
              className="relative z-10 ms-auto flex shrink-0 items-center pointer-events-none opacity-0 group-hover/card:pointer-events-auto pointer-coarse:pointer-events-auto group-hover/card:opacity-100 group-has-[:focus-visible]/card:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100"
            >
              {tools}
            </span>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex h-5 min-w-0 items-center gap-3">
      {title}
      {meta}
      {tools === null ? null : <Veil shape="row">{tools}</Veil>}
    </div>
  );
}

export type RowMoves = ReadonlyArray<{ readonly to: TodoState; readonly label: ReactNode }>;

/**
 * A full-width row in Inbox and Later: one line, details beside the title, a button per place on
 * hover. Without `moves`, as in the side panel, it shows only the main action and "⋯".
 */
export function ListRow(
  props: CardProps & {
    readonly moves?: RowMoves | undefined;
    /** A subtask under its parent's title, indented like a group's rows. */
    readonly nested?: boolean;
  },
) {
  const { todo, todos, canEdit, actions, moves } = props;
  const nested = props.nested ?? false;
  const showSpace = props.showSpace && !nested;
  const [renaming, setRenaming] = useState(false);
  const onRename = () => setRenaming(true);
  const { tools, onContextMenu } = useCardActions({
    ...props,
    renaming,
    onRename,
    mode: moves ? "named" : "panel",
  });
  return (
    <CardShell
      {...props}
      shape="row"
      nested={nested}
      onRename={onRename}
      onContextMenu={onContextMenu}
    >
      <CompleteCircle
        todo={todo}
        animate
        size={nested ? "sm" : "md"}
        className={nested ? "mt-0.5" : ""}
        disabled={!canEdit}
        onToggle={() => actions.toggleDone(todo)}
      />
      <div className="min-w-0 flex-1">
        <RowLine
          panel={!moves}
          title={
            <Title
              todo={todo}
              actions={actions}
              renaming={renaming}
              onDone={() => setRenaming(false)}
              agent={todo.addedBy === "agent"}
              oneLine={!!moves}
              twoLines={!moves}
            />
          }
          meta={
            <TodoMeta
              todo={todo}
              todos={todos}
              showSpace={showSpace}
              panel={!moves}
              columns={!!moves}
            />
          }
          tools={tools}
        />
      </div>
    </CardShell>
  );
}
