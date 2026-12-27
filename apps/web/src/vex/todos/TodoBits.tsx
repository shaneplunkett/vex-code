import type { Todo, TodoSpace, TodoState } from "@t3tools/contracts/todo";
import { T, useGT, useMessages } from "gt-react";
import {
  ArchiveIcon,
  ArrowRightIcon,
  BotIcon,
  CalendarIcon,
  CheckIcon,
  CircleCheckIcon,
  CircleArrowRightIcon,
  CircleSlashIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  EllipsisIcon,
  HourglassIcon,
  InboxIcon,
  LinkIcon,
  ListChecksIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  SquarePenIcon,
  StickyNoteIcon,
  SunIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Kbd } from "~/components/ui/kbd";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";

import { stopDrag } from "./todoDnd";
import { SPACE_FILTERS, type SpaceFilter } from "./todoSpace";
import {
  dueTone,
  formatDue,
  isClosed,
  linkTitle,
  subtaskProgress,
  subtasksOf,
  TODO_STATE_TONE,
  TODO_STATE_LABEL,
  TODO_STATES,
} from "./todoState";

/** The id as a person says it, so "do 14" means the same thing to them and to an agent. */
export function TodoNumber({
  todo,
  className,
}: {
  readonly todo: Todo;
  readonly className?: string;
}) {
  return (
    <span className={cn("text-xs text-muted-foreground tabular-nums", className)}>#{todo.id}</span>
  );
}

const STATE_ICON = {
  inbox: InboxIcon,
  next: CircleArrowRightIcon,
  today: SunIcon,
  waiting: HourglassIcon,
  later: ArchiveIcon,
  done: CircleCheckIcon,
  letgo: CircleSlashIcon,
} as const;

/** A status's mark: its own shape as well as its own colour. */
export function StateDot({ state }: { readonly state: TodoState }) {
  const Icon = STATE_ICON[state];
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", TODO_STATE_TONE[state])} />;
}

/** Called once per element, so a field shown on request takes the cursor without stealing it later. */
export const focusOnMount = (element: HTMLElement | null) => element?.focus();

/** How long a tick shows filled, with the title struck, before the todo moves to Done. */
const COMPLETING_MS = 350;

/**
 * The round tick every todo has, wherever it shows. It is its own button: pointing at it shows the
 * tick it will leave, and on a card it fills and strikes the title for a moment before the todo
 * leaves for Done.
 */
export function CompleteCircle({
  todo,
  size = "md",
  disabled,
  onToggle,
  animate = false,
  className,
}: {
  readonly todo: Todo;
  readonly size?: "sm" | "md" | "lg";
  readonly disabled: boolean;
  readonly onToggle: () => void;
  /** On a card: fill and strike the title before it moves away. */
  readonly animate?: boolean;
  readonly className?: string;
}) {
  const gt = useGT();
  const [completing, setCompleting] = useState(false);
  const done = todo.state === "done" || completing;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={
        todo.state === "done"
          ? gt`Not done: ${{ title: todo.title }}`
          : gt`Done: ${{ title: todo.title }}`
      }
      data-completing={completing || undefined}
      disabled={disabled || completing}
      onClick={() => {
        if (!animate || todo.state === "done") {
          onToggle();
          return;
        }
        setCompleting(true);
        setTimeout(() => {
          onToggle();
          setCompleting(false);
        }, COMPLETING_MS);
      }}
      {...stopDrag}
      className={cn(
        "group/circle relative z-10 grid shrink-0 cursor-pointer place-items-center rounded-full border-2 border-muted-foreground/70 text-transparent outline-none transition-colors duration-200 hover:border-foreground/70 hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-foreground/40 focus-visible:ring-inset disabled:cursor-default aria-checked:border-success aria-checked:bg-success aria-checked:text-background",
        // Green is for the moment of ticking off; finished todos at rest keep a small quiet tick.
        todo.state === "done" &&
          !completing &&
          "aria-checked:border-muted-foreground/40 aria-checked:bg-transparent aria-checked:text-muted-foreground",
        size === "sm" && "size-4",
        size === "md" && "size-5",
        size === "lg" && "size-6",
        todo.state === "letgo" && "border-dashed",
        className,
      )}
    >
      <CheckIcon
        aria-hidden
        strokeWidth={3}
        className={cn(size === "sm" ? "size-2.5" : size === "md" ? "size-3" : "size-3.5")}
      />
    </button>
  );
}

/** A small icon button that names itself on hover and focus. */
export function IconAction({
  label,
  shortcut,
  onClick,
  disabled,
  children,
}: {
  readonly label: string;
  /** The key that does the same while the todo is focused. */
  readonly shortcut?: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup>
        <TipWithKey label={label} shortcut={shortcut} />
      </TooltipPopup>
    </Tooltip>
  );
}

/** A tooltip's words with the matching key beside them. */
export function TipWithKey({
  label,
  shortcut,
}: {
  readonly label: ReactNode;
  readonly shortcut?: string | undefined;
}) {
  return (
    <span className="flex items-center gap-2">
      {label}
      {shortcut ? <Kbd>{shortcut}</Kbd> : null}
    </span>
  );
}

/** A card's main action, labelled or as an icon alone, with its name and key in the tooltip. */
export function TextAction({
  label,
  text = label,
  shortcut,
  icon,
  disabled,
  iconOnly = false,
  onClick,
}: {
  readonly label: string;
  /** A shorter word on the button itself; the tooltip keeps the full label. */
  readonly text?: string;
  readonly shortcut?: string | undefined;
  readonly icon: ReactNode;
  readonly disabled: boolean;
  readonly iconOnly?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size={iconOnly ? "icon-xs" : "xs"}
            variant="ghost"
            aria-label={iconOnly ? label : undefined}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        {icon}
        {iconOnly ? null : text}
      </TooltipTrigger>
      <TooltipPopup>
        <TipWithKey label={label} shortcut={shortcut} />
      </TooltipPopup>
    </Tooltip>
  );
}

/**
 * The "⋯" menu on every card and row: rename, every place it can go, and moving it up or down,
 * each with its key.
 */
/** Where a right-click opened a card's menu. */
export interface MenuPoint {
  readonly x: number;
  readonly y: number;
}

export function CardMenu({
  todo,
  disabled,
  at = null,
  onClose,
  onMove,
  onRename,
  onNudge,
  onDoing,
  onThread,
}: {
  readonly todo: Todo;
  readonly disabled: boolean;
  /** Set by a right-click on the card: the menu opens there instead of under "⋯". */
  readonly at?: MenuPoint | null;
  readonly onClose?: () => void;
  readonly onMove: (state: TodoState) => void;
  readonly onRename: () => void;
  /** Starts or stops working on it, for Today todos. */
  readonly onDoing?: (() => void) | undefined;
  /** Moves it one place up or down among its neighbours; left out where order is not the person's. */
  readonly onNudge?: ((direction: "up" | "down") => void) | undefined;
  readonly onThread: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const point = at;
  return (
    <Menu
      open={open || point !== null}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onClose?.();
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`More actions`}
                  disabled={disabled}
                />
              }
            />
          }
        >
          <EllipsisIcon />
        </TooltipTrigger>
        <TooltipPopup>
          <T>More actions</T>
        </TooltipPopup>
      </Tooltip>
      <MenuPopup
        align={point === null ? "end" : "start"}
        {...(point === null
          ? {}
          : {
              anchor: {
                getBoundingClientRect: () => DOMRect.fromRect({ x: point.x, y: point.y }),
              },
              sideOffset: 0,
            })}
      >
        {onDoing ? (
          <MenuItem onClick={onDoing}>
            {todo.doing ? <PauseIcon /> : <PlayIcon />}
            {todo.doing ? (
              <T context="button: stop working on this todo for now">Stop</T>
            ) : (
              <T context="button: begin working on this todo">Start</T>
            )}
            <MenuShortcut>S</MenuShortcut>
          </MenuItem>
        ) : null}
        {todo.state === "today" ? (
          <MenuItem onClick={() => onMove("next")}>
            <STATE_ICON.next />
            <T>Move to Next</T>
            <MenuShortcut>N</MenuShortcut>
          </MenuItem>
        ) : null}
        <MenuItem onClick={onRename}>
          <PencilIcon />
          <T>Rename</T>
          <MenuShortcut>E</MenuShortcut>
        </MenuItem>
        <MenuSub>
          <MenuSubTrigger>
            <ArrowRightIcon />
            <T>Move to</T>
          </MenuSubTrigger>
          <MenuSubPopup>
            {TODO_STATES.filter(
              (state) => state !== todo.state && !(todo.state === "today" && state === "next"),
            ).map((state) => (
              <MenuItem key={state} onClick={() => onMove(state)}>
                <StateDot state={state} />
                {m(TODO_STATE_LABEL[state])}
                {MOVE_KEYS[state] ? <MenuShortcut>{MOVE_KEYS[state]}</MenuShortcut> : null}
              </MenuItem>
            ))}
          </MenuSubPopup>
        </MenuSub>
        <MenuSeparator />
        <MenuItem onClick={onThread}>
          <SquarePenIcon />
          <T>Start a thread</T>
          <MenuShortcut>{THREAD_KEY}</MenuShortcut>
        </MenuItem>
        {onNudge ? (
          <>
            <MenuSeparator />
            <MenuItem onClick={() => onNudge("up")}>
              <ArrowUpIcon />
              <T>Move up</T>
              <MenuShortcut>Alt+↑</MenuShortcut>
            </MenuItem>
            <MenuItem onClick={() => onNudge("down")}>
              <ArrowDownIcon />
              <T>Move down</T>
              <MenuShortcut>Alt+↓</MenuShortcut>
            </MenuItem>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

/** Room at the end of a reason's last line for the icon actions and their fade on hover. */
const ACTIONS_ROOM = "inline-block h-0 w-20";

/** The single keys that send a focused todo somewhere, shown beside every way of doing the same. */
export const MOVE_KEYS: Partial<Record<TodoState, string>> = {
  inbox: "I",
  today: "T",
  next: "N",
  waiting: "W",
  later: "L",
  done: "X",
  letgo: "G",
};

/** The key that opens a draft thread about the focused todo. */
export const THREAD_KEY = "C";

const DUE_TEXT = {
  outline: "",
  warning: "text-warning-foreground",
  error: "text-destructive-foreground",
} as const;

interface MetaInput {
  readonly todo: Todo;
  readonly todos: ReadonlyArray<Todo>;
  /** Names the space, for when every space is showing. */
  readonly showSpace: boolean;
}

/** A waiting todo with no typed reason waits on its open subtasks; their count is in the meta line. */
const openWhileWaiting = (todos: ReadonlyArray<Todo>, todo: Todo) =>
  todo.state === "waiting" && (todo.waitingOn ?? "").trim() === ""
    ? subtasksOf(todos, todo).filter((subtask) => !isClosed(subtask.state)).length
    : 0;

/**
 * Whether a todo has a meta line at all. A lone agent mark is not worth a line of its own; it sits
 * at the end of the title instead, as do a few quiet marks under a waiting reason or "On it now".
 */
export function metaShape({ todo, todos, showSpace }: MetaInput) {
  if (todo.due !== null || subtaskProgress(todos, todo) !== null) return "line";
  const words = showSpace || todo.links.length > 0 || todo.notes !== "";
  if (!words) return todo.addedBy === "agent" ? "agent" : "none";
  // Under a waiting reason or "On it now" a line of only these would sit stranded, so they trail
  // the title instead and drop when it has no room.
  return todo.doing || todo.state === "waiting" ? "trail" : "line";
}

/**
 * Lights up both ends of a parent split across lanes: its card's note and its group's header.
 * The two live in different lanes, so they find each other by the parent's id.
 */
export const lightSplit = (id: Todo["id"], on: boolean) => {
  for (const element of document.querySelectorAll(`[data-split-of="${id}"]`)) {
    element.toggleAttribute("data-lit", on);
  }
};

/** The small robot that says an agent added this todo. */
export function AgentMark({ className }: { readonly className?: string }) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn("relative z-10 inline-flex shrink-0 text-muted-foreground", className)}
            aria-label={gt`Added by an agent`}
          />
        }
      >
        <BotIcon className="size-3" />
      </TooltipTrigger>
      <TooltipPopup>
        <T>Added by an agent</T>
      </TooltipPopup>
    </Tooltip>
  );
}

/**
 * A todo's details on one quiet line, always in the same order: due, what it waits on, subtask
 * count, space, then link, notes and agent marks. What does not fit drops off the end unseen, so
 * the line only changes when the card itself changes width.
 */
export function TodoMeta({
  todo,
  todos,
  showSpace,
  subtasks,
  panel = false,
  columns = false,
}: MetaInput & {
  /** Shown in place of the plain count, such as a button that folds the list away. */
  readonly subtasks?: ReactNode;
  readonly panel?: boolean;
  /** Full-page rows: due, subtasks and space in fixed columns at the row's end, so rows line up. */
  readonly columns?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const progress = subtaskProgress(todos, todo);
  // Open subtasks sitting in another lane, so the card says its work is split.
  const away = subtasksOf(todos, todo).filter(
    (subtask) => !isClosed(subtask.state) && subtask.state !== todo.state,
  );
  const awayIn = away[0]?.state;
  const link = todo.links[0];
  const essential = [
    todo.due === null ? null : (
      <span
        key="due"
        className={cn("inline-flex shrink-0 items-center gap-1", DUE_TEXT[dueTone(todo)])}
      >
        <CalendarIcon className="size-3" />
        {formatDue(todo.due)}
      </span>
    ),
    progress === null ? null : (
      <span key="progress" className="inline-flex shrink-0">
        {subtasks ?? (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <ListChecksIcon className="size-3" />
            {progress}
            {awayIn === undefined || columns ? null : (
              <span
                data-split-of={todo.id}
                className="relative z-10 rounded-sm px-0.5 data-lit:bg-accent data-lit:text-foreground"
                onPointerEnter={() => lightSplit(todo.id, true)}
                onPointerLeave={() => lightSplit(todo.id, false)}
              >
                {"· "}
                {gt`${{ count: away.filter((subtask) => subtask.state === awayIn).length }} in ${{ lane: m(TODO_STATE_LABEL[awayIn]) }}`}
              </span>
            )}
          </span>
        )}
      </span>
    ),
  ].filter((item) => item !== null);
  const optional = [
    showSpace ? (
      <span key="space" className="shrink-0">
        {todo.space === "work" ? <T>Work</T> : <T>Personal</T>}
      </span>
    ) : null,
    link ? (
      <span key="link" className="inline-flex shrink-0">
        <LinkIcon className="size-3" aria-label={gt`Has a link: ${{ link: linkTitle(link) }}`} />
      </span>
    ) : null,
    todo.notes === "" ? null : (
      <span key="notes" className="inline-flex shrink-0">
        <StickyNoteIcon className="size-3" aria-label={gt`Has notes`} />
      </span>
    ),
    todo.addedBy === "agent" ? <AgentMark key="agent" /> : null,
  ].filter((item) => item !== null);
  const text = "text-xs whitespace-nowrap text-muted-foreground";
  if (columns) {
    // A row's agent mark rides on its title, like a card's.
    const marks = optional.filter((item) => item.key !== "space" && item.key !== "agent");
    return (
      // Fixed columns line rows up. They are laid out from the row's end, so with no room the
      // marks wrap away first and the space last. Every column is a full line tall, or a wrapped
      // line would show under a shorter first one. The row's actions take their place on hover.
      <div
        className={cn(
          "flex h-5 min-w-0 flex-1 basis-0 flex-row-reverse flex-wrap gap-x-3 overflow-hidden transition-opacity group-hover/card:opacity-0 group-has-[:focus-visible]/card:opacity-0 group-has-data-popup-open/card:opacity-0",
          text,
        )}
      >
        {showSpace ? (
          <span className="flex h-5 w-14 items-center justify-end">{optional[0]}</span>
        ) : null}
        <span className="flex h-5 min-w-10 items-center justify-end">
          {essential.find((item) => item.key === "progress")}
        </span>
        <span className="flex h-5 w-16 items-center justify-end">
          {essential.find((item) => item.key === "due")}
        </span>
        {marks.length === 0 ? null : <span className="flex h-5 items-center gap-2">{marks}</span>}
      </div>
    );
  }
  if (essential.length + optional.length === 0) return null;
  if (panel) {
    const marks = optional.filter((item) => item.key !== "agent");
    return (
      <div className={cn("flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1", text)}>
        {essential}
        {marks.length ? <span className="inline-flex items-center gap-1">{marks}</span> : null}
      </div>
    );
  }
  // The due date and subtask count take a second line before they would be cut. The rest only
  // shows beside them on one line, so a narrower card never shows more than a wider one.
  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-x-2", text)}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2">{essential}</span>
      {optional.length === 0 ? null : (
        // Its margin cancels the gap before it, so with no room left it stays on the line, empty. The
        // empty lead item carries the gap, and any item that would be cut wraps out of sight instead.
        <span className="-ms-2 flex h-4 min-w-0 flex-1 basis-0 flex-wrap items-center gap-x-2 overflow-hidden">
          <span aria-hidden className="h-4" />
          {optional}
        </span>
      )}
    </div>
  );
}

/**
 * What a waiting todo waits on, on its own amber line when someone typed a reason. Open subtasks
 * are counted in the meta line instead; with neither, a quiet prompt opens the field to say why.
 */
export function WaitingLine({
  todo,
  todos,
  onAskWhy,
  room = false,
}: {
  readonly todo: Todo;
  readonly todos: ReadonlyArray<Todo>;
  readonly onAskWhy: () => void;
  /** The card's actions float over this line's end, so the text wraps short of them. */
  readonly room?: boolean;
}) {
  // The full reason only needs a tooltip when two lines cut it short.
  const [clipped, setClipped] = useState(false);
  if (todo.state !== "waiting") return null;
  const reason = (todo.waitingOn ?? "").trim();
  const open = openWhileWaiting(todos, todo);
  const line = "flex items-start gap-1.5 text-xs leading-4 text-warning-foreground";
  if (reason !== "") {
    return (
      <Tooltip disabled={!clipped}>
        <TooltipTrigger
          render={
            <p
              className={cn(line, "relative z-10 w-fit cursor-default")}
              onPointerEnter={(event) => {
                const text = event.currentTarget.lastElementChild;
                setClipped(text !== null && text.scrollHeight > text.clientHeight + 1);
              }}
            />
          }
        >
          <HourglassIcon aria-hidden className="mt-0.5 size-3 shrink-0" />
          {room ? (
            // The last word carries an unbreakable spacer as wide as the actions, so they share the
            // last line when it has room and a line is added only when the reason fills it.
            <span className="line-clamp-2">
              {reason.slice(0, reason.lastIndexOf(" ") + 1)}
              <span className="whitespace-nowrap">
                {reason.slice(reason.lastIndexOf(" ") + 1)}
                <span aria-hidden className={ACTIONS_ROOM} />
              </span>
            </span>
          ) : (
            <span className="line-clamp-2">{reason}</span>
          )}
        </TooltipTrigger>
        <TooltipPopup side="bottom" className="max-w-xs">
          {reason}
        </TooltipPopup>
      </Tooltip>
    );
  }
  if (open > 0) return null;
  return (
    <button
      type="button"
      onClick={onAskWhy}
      {...stopDrag}
      className={cn(
        line,
        "relative z-10 w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-warning-foreground focus-visible:ring-2 focus-visible:ring-foreground/40 focus-visible:ring-inset",
      )}
    >
      <T>No reason yet: add one</T>
      {room ? <span aria-hidden className={ACTIONS_ROOM} /> : null}
    </button>
  );
}

export function SpaceFilterToggle({
  value,
  onChange,
}: {
  readonly value: SpaceFilter;
  readonly onChange: (next: SpaceFilter) => void;
}) {
  const gt = useGT();
  return (
    <ToggleGroup
      size="xs"
      variant="pill"
      aria-label={gt`Space`}
      value={[value]}
      onValueChange={(next) => {
        const picked = SPACE_FILTERS.find((candidate) => candidate === next[0]);
        if (picked) onChange(picked);
      }}
    >
      <Toggle value="all">
        <T context="filter: every todo space">All</T>
      </Toggle>
      <Toggle value="personal">
        <T>Personal</T>
      </Toggle>
      <Toggle value="work">
        <T>Work</T>
      </Toggle>
    </ToggleGroup>
  );
}

/**
 * The add field. It says where a new todo lands; with every space showing, the space is a toggle
 * on the field itself, so nothing lands somewhere the person cannot see.
 */
export function QuickAdd({
  placeholder,
  label,
  space,
  size = "default",
  place,
  disabled = false,
  onAdd,
  className,
}: {
  readonly placeholder: string;
  /** Where a new todo lands, such as Inbox or Later. */
  readonly place: string;
  readonly label: string;
  readonly space: SpaceFilter;
  readonly size?: "default" | "lg";
  readonly disabled?: boolean;
  readonly onAdd: (title: string, space: TodoSpace) => void;
  readonly className?: string;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState("");
  const [picked, setPicked] = useState<TodoSpace>("personal");
  const landing = space === "all" ? picked : space;
  return (
    <form
      data-todo-add
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        const value = draft.trim();
        if (!value) return;
        onAdd(value, landing);
        setDraft("");
      }}
    >
      <InputGroup>
        <InputGroupInput
          size={size}
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={label}
          onChange={(event) => setDraft(event.target.value)}
        />
        <InputGroupAddon align="inline-end">
          <Menu>
            <MenuTrigger
              disabled={space !== "all"}
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={gt`New todos land in ${{ place: `${place} · ${landing === "work" ? gt`Work` : gt`Personal`}` }}`}
                />
              }
            >
              {landing === "work" ? <T>Work</T> : <T>Personal</T>}
              {space === "all" ? <ChevronDownIcon /> : null}
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => setPicked("personal")}>
                <T>Personal</T>
              </MenuItem>
              <MenuItem onClick={() => setPicked("work")}>
                <T>Work</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
          <Button
            type="submit"
            variant="ghost"
            size="icon-xs"
            disabled={disabled || draft.trim() === ""}
            aria-label={label}
          >
            <PlusIcon />
          </Button>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

/** A quiet "+ Add …" line that becomes a field when chosen, and goes back when left empty. */
export function AddRow({
  label,
  placeholder,
  disabled,
  onAdd,
  startOpen = false,
  className,
  after = null,
}: {
  readonly label: ReactNode;
  readonly placeholder: string;
  readonly disabled: boolean;
  readonly onAdd: (value: string) => void;
  /** Opened from somewhere else, so it starts as a field with the cursor in it. */
  readonly startOpen?: boolean;
  readonly className?: string;
  /** More quiet buttons on the same row, beside this one while it is closed. */
  readonly after?: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const [draft, setDraft] = useState("");
  if (!open) {
    const button = (
      <Button
        size="xs"
        variant="ghost-muted"
        className={cn("w-full justify-start", className)}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <PlusIcon />
        {label}
      </Button>
    );
    return after === null ? (
      button
    ) : (
      <div className="flex items-center">
        {button}
        {after}
      </div>
    );
  }
  return (
    <form
      className={cn("flex h-7 items-center gap-1.5 rounded-md bg-accent/50 ps-2 sm:h-6", className)}
      onSubmit={(event) => {
        event.preventDefault();
        const value = draft.trim();
        if (!value) return;
        onAdd(value);
        setDraft("");
      }}
    >
      <PlusIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <Input
        unstyled
        size="compact"
        ref={focusOnMount}
        value={draft}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          setDraft("");
          setOpen(false);
        }}
        onBlur={() => {
          if (draft.trim() === "") setOpen(false);
        }}
      />
    </form>
  );
}

/** The count beside a view or lane name, the same pill everywhere. */
export function CountBadge({ count }: { readonly count: ReactNode }) {
  return (
    <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-muted px-1.5 text-xs font-normal text-muted-foreground tabular-nums">
      {count}
    </span>
  );
}
