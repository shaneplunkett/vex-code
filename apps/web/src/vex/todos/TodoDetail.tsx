import type { Todo, TodoState } from "@t3tools/contracts/todo";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  BotIcon,
  CalendarIcon,
  ChevronDownIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GripVerticalIcon,
  LinkIcon,
  PlusIcon,
  PlayIcon,
  PauseIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Calendar } from "~/components/ui/calendar";
import { DraftInput } from "~/components/ui/draft-input";
import { Input } from "~/components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuShortcut, MenuTrigger } from "~/components/ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { RelativeTime } from "~/components/RelativeTime";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { formatDateTimeTimestamp } from "~/timestampFormat";

import {
  AddRow,
  CompleteCircle,
  focusOnMount,
  IconAction,
  MOVE_KEYS,
  StateDot,
  THREAD_KEY,
  TipWithKey,
} from "./TodoBits";
import type { TodoActions } from "./todoActions";
import { SortableTodos, type TodoDrag } from "./todoDnd";
import { useLinkableProjects } from "./todoThread";
import {
  dueDate,
  dueFromDate,
  dueInDays,
  dueTone,
  formatDue,
  isClosed,
  linkFromText,
  linkTitle,
  parentOf,
  safeHref,
  subtaskProgress,
  subtasksOf,
  TODO_MOVED_LABEL,
  TODO_STATE_LABEL,
  TODO_STATES,
  todayDue,
  type TodoOpen,
} from "./todoState";

interface DetailProps {
  readonly todo: Todo;
  readonly todos: ReadonlyArray<Todo>;
  readonly canEdit: boolean;
  readonly actions: TodoActions;
  readonly onOpen: TodoOpen;
  /** Opened by a move to Waiting with no reason, so the cursor starts in "Waiting on". */
  readonly askWhy?: boolean;
}

/** The status menu: every place a todo can sit, each with its mark. */
function StatusSelect({
  todo,
  canEdit,
  onChange,
  finalFocus,
}: {
  readonly todo: Todo;
  readonly canEdit: boolean;
  readonly onChange: (state: TodoState) => void;
  readonly finalFocus?: () => boolean | HTMLElement | null;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <Select
      value={todo.state}
      disabled={!canEdit}
      onValueChange={(next) => {
        const state = TODO_STATES.find((candidate) => candidate === next);
        if (state) onChange(state);
      }}
    >
      <SelectTrigger
        size="xs"
        variant="ghost"
        className="w-auto min-w-0 shrink-0"
        aria-label={gt`Status`}
      >
        <SelectValue>
          <span className="flex items-center gap-2 font-normal text-foreground">
            <StateDot state={todo.state} />
            {m(TODO_STATE_LABEL[todo.state])}
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectPopup
        alignItemWithTrigger={false}
        matchTriggerWidth={false}
        {...(finalFocus ? { finalFocus } : {})}
      >
        {TODO_STATES.map((state) => (
          <SelectItem key={state} value={state}>
            <span className="flex w-full items-center gap-2">
              <StateDot state={state} />
              {m(TODO_STATE_LABEL[state])}
              <span className="ms-auto flex items-center gap-2 ps-4">
                {MOVE_KEYS[state] ? <MenuShortcut>{MOVE_KEYS[state]}</MenuShortcut> : null}
                <CheckIcon
                  aria-hidden
                  className={cn("size-3.5", state === todo.state ? "" : "invisible")}
                />
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

/**
 * A subtask's status as a small chip that opens the status menu. It stays in sight when it differs
 * from the parent's, since that is the one worth reading, and otherwise shows on hover or focus.
 */
function SubtaskStatus({
  subtask,
  parentState,
  canEdit,
  onChange,
}: {
  readonly subtask: Todo;
  readonly parentState: TodoState;
  readonly canEdit: boolean;
  readonly onChange: (state: TodoState) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  if (isClosed(subtask.state)) return null;
  const label = m(TODO_STATE_LABEL[subtask.state]);
  return (
    <Menu>
      <span
        className={cn(
          "shrink-0",
          subtask.state === parentState &&
            "opacity-0 group-hover/subtask:opacity-100 has-focus-visible:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        <MenuTrigger
          render={
            <Button
              size="xs"
              variant="ghost"
              disabled={!canEdit}
              aria-label={gt`Status of ${{ title: subtask.title }}: ${{ status: label }}`}
            />
          }
        >
          <StateDot state={subtask.state} />
          <span className="font-normal text-muted-foreground">{label}</span>
          <ChevronDownIcon className="text-muted-foreground" />
        </MenuTrigger>
      </span>
      <MenuPopup align="end">
        {TODO_STATES.map((state) => (
          <MenuItem key={state} disabled={state === subtask.state} onClick={() => onChange(state)}>
            <StateDot state={state} />
            {m(TODO_STATE_LABEL[state])}
            <span className="ms-auto flex items-center gap-2 ps-4">
              {MOVE_KEYS[state] ? <MenuShortcut>{MOVE_KEYS[state]}</MenuShortcut> : null}
              <CheckIcon
                aria-hidden
                className={cn("size-3.5", state === subtask.state ? "" : "invisible")}
              />
            </span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

/** Every field you can type into shows the same quiet fill on hover and a clear box while typing. */
const EDIT_SURFACE =
  "rounded-md transition-colors hover:bg-accent/60 has-focus:bg-background has-focus:ring-1 has-focus:ring-foreground/40 has-focus:ring-inset";

const DUE_TONE_TEXT = {
  outline: "",
  warning: "text-warning-foreground",
  error: "text-destructive-foreground",
} as const;

/** The due date as a chip that opens a calendar, with the usual picks one click away. */
function DuePicker({ todo, canEdit, actions }: Pick<DetailProps, "todo" | "canEdit" | "actions">) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const pick = (due: string | null) => {
    setOpen(false);
    if (due !== todo.due) actions.save({ id: todo.id, due });
  };
  const selected = todo.due === null ? undefined : dueDate(todo.due);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          // The select triggers beside it pad wider; the margin puts the date on their left edge.
          <Button
            size="xs"
            variant="ghost"
            className="ms-1.5"
            disabled={!canEdit}
            aria-label={gt`Due`}
          />
        }
      >
        <CalendarIcon
          className={todo.due === null ? "text-muted-foreground" : DUE_TONE_TEXT[dueTone(todo)]}
        />
        {todo.due === null ? (
          <span className="font-normal text-muted-foreground">
            <T context="a todo with no due date">No date</T>
          </span>
        ) : (
          <span className={cn("font-normal", DUE_TONE_TEXT[dueTone(todo)])}>
            {formatDue(todo.due)}
          </span>
        )}
      </PopoverTrigger>
      <PopoverPopup align="start" padding="compact" aria-label={gt`Due date`}>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1">
            <Button size="xs" variant="outline" onClick={() => pick(todayDue())}>
              <T context="due date">Today</T>
            </Button>
            <Button size="xs" variant="outline" onClick={() => pick(dueInDays(1))}>
              <T>Tomorrow</T>
            </Button>
            <Button size="xs" variant="outline" onClick={() => pick(dueInDays(7))}>
              <T>In a week</T>
            </Button>
            {todo.due === null ? null : (
              <Button size="xs" variant="ghost-muted" onClick={() => pick(null)}>
                <T context="button: remove the due date">Clear</T>
              </Button>
            )}
          </div>
          <Calendar
            mode="single"
            {...(selected ? { selected, defaultMonth: selected } : {})}
            onSelect={(date) => pick(date ? dueFromDate(date) : null)}
          />
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function Property({
  label,
  children,
}: {
  readonly label: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <>
      <dt className="flex h-7 items-center text-xs text-muted-foreground sm:h-6">{label}</dt>
      <dd className="flex min-w-0 items-center">{children}</dd>
    </>
  );
}

function Section({
  title,
  aside,
  children,
}: {
  readonly title: ReactNode;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5 pt-1">
      <div className="flex h-6 items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-foreground/80">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

const NO_PROJECT = "";

/**
 * The project a thread about this todo starts in, from the live ones on the todo's server. A
 * subtask with none of its own uses its parent's, shown quietly as the empty choice.
 */
function ProjectField({
  todo,
  todos,
  canEdit,
  actions,
}: Pick<DetailProps, "todo" | "todos" | "canEdit" | "actions">) {
  const gt = useGT();
  const projects = useLinkableProjects(actions.environmentId);
  const titleOf = (id: string | null) => projects.find((project) => project.id === id)?.title;
  const inherited =
    todo.projectId === null ? titleOf(parentOf(todos, todo)?.projectId ?? null) : undefined;
  const linked = todo.projectId === null ? undefined : titleOf(todo.projectId);
  return (
    <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
      <Select
        value={todo.projectId ?? NO_PROJECT}
        disabled={!canEdit}
        onValueChange={(next) => {
          const project = projects.find((candidate) => candidate.id === next);
          const projectId = project?.id ?? null;
          if (projectId !== todo.projectId) actions.save({ id: todo.id, projectId });
        }}
      >
        <SelectTrigger
          size="xs"
          variant="ghost"
          className="w-auto min-w-0"
          aria-label={gt`Project`}
        >
          <SelectValue>
            {linked !== undefined ? (
              <span className="truncate font-normal text-foreground">{linked}</span>
            ) : todo.projectId !== null ? (
              <span className="truncate font-normal">
                <T>Project not found</T>
              </span>
            ) : inherited !== undefined ? (
              <span className="truncate font-normal">
                <T>
                  <Var>{inherited}</Var>, from its parent
                </T>
              </span>
            ) : (
              <span className="font-normal">
                <T>None</T>
              </span>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
          <SelectItem value={NO_PROJECT}>
            <T>None</T>
          </SelectItem>
          {projects.map((project) => (
            <SelectItem key={project.id} value={project.id}>
              {project.title}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="xs"
              variant="outline"
              disabled={!canEdit}
              onClick={() => actions.startThread(todo)}
            />
          }
        >
          <SquarePenIcon />
          <T>Start a thread</T>
        </TooltipTrigger>
        <TooltipPopup>
          <TipWithKey label={gt`Opens a draft to read before you send it`} shortcut={THREAD_KEY} />
        </TooltipPopup>
      </Tooltip>
    </span>
  );
}

/** Start beside the title, or "On it now" with its way out while it is being worked on. */
function FocusControl({
  todo,
  canEdit,
  actions,
}: Pick<DetailProps, "todo" | "canEdit" | "actions">) {
  if (isClosed(todo.state)) return null;
  return todo.doing ? (
    <span className="flex items-center gap-1.5">
      <span className="inline-flex h-5 items-center gap-1.5 rounded-full bg-primary/12 px-2 text-xs font-medium text-primary">
        <span aria-hidden className="size-1.5 rounded-full bg-primary" />
        <T>On it now</T>
      </span>
      <Button
        size="xs"
        variant="ghost"
        disabled={!canEdit}
        onClick={() => actions.setDoing(todo, false)}
      >
        <PauseIcon />
        <T context="button: stop working on this todo for now">Stop</T>
      </Button>
    </span>
  ) : (
    <Button
      size="xs"
      variant="outline"
      disabled={!canEdit}
      onClick={() => actions.setDoing(todo, true)}
    >
      <PlayIcon />
      <T context="button: begin working on this todo">Start</T>
    </Button>
  );
}

/** The title as a heading you can type into; Enter or leaving it saves, Escape puts it back. */
function TitleEditor({
  todo,
  canEdit,
  actions,
}: Pick<DetailProps, "todo" | "canEdit" | "actions">) {
  const gt = useGT();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const commit = () => {
    const title = cancelled.current ? undefined : draft?.trim();
    cancelled.current = false;
    setDraft(null);
    if (title && title !== todo.title) actions.save({ id: todo.id, title });
  };
  return (
    <textarea
      rows={1}
      value={draft ?? todo.title}
      readOnly={!canEdit}
      aria-label={gt`Title`}
      className={cn(
        "field-sizing-content -mx-1.5 min-w-0 flex-1 resize-none rounded-md bg-transparent px-1.5 text-lg leading-snug font-semibold outline-none transition-colors hover:bg-accent/60 focus:bg-background focus:ring-1 focus:ring-foreground/40 focus:ring-inset",
        todo.state === "done" && "text-muted-foreground line-through",
      )}
      onChange={(event) => setDraft(event.target.value.replace(/\n/g, " "))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** Saves when focus leaves, so an agent's edit to another field is not overwritten per keystroke. */
function NotesField({
  todo,
  canEdit,
  actions,
  adding,
}: Pick<DetailProps, "todo" | "canEdit" | "actions"> & { readonly adding: boolean }) {
  const gt = useGT();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div
      className={cn(
        "bg-accent/50 text-sm **:[textarea]:min-h-16 **:[textarea]:resize-none",
        EDIT_SURFACE,
      )}
    >
      <Textarea
        ref={adding ? focusOnMount : undefined}
        unstyled
        rows={1}
        size="sm"
        value={draft ?? todo.notes}
        disabled={!canEdit}
        placeholder={gt`Add notes: context, where things are, what done looks like…`}
        aria-label={gt`Notes`}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== todo.notes) actions.save({ id: todo.id, notes: draft });
          setDraft(null);
        }}
      />
    </div>
  );
}

function SubtaskRow({
  subtask,
  parentState,
  canEdit,
  actions,
  onOpen,
  drag,
}: {
  readonly subtask: Todo;
  readonly parentState: TodoState;
  readonly canEdit: boolean;
  readonly actions: TodoActions;
  readonly onOpen: TodoOpen;
  readonly drag?: TodoDrag;
}) {
  const gt = useGT();
  return (
    <li
      ref={drag?.ref}
      style={drag?.style}
      data-dragging={drag?.dragging || undefined}
      className={cn(
        "group/subtask relative -mx-4 flex items-center gap-1.5 rounded-md py-0.5 ps-4 pe-1.5 text-sm transition-colors hover:bg-accent/50 has-focus:bg-accent/50 data-dragging:bg-muted/50 data-dragging:*:invisible",
        // The same hairline as a card's subtasks: from the title's edge to the content's end.
        "not-first:before:pointer-events-none not-first:before:absolute not-first:before:start-12 not-first:before:end-4 not-first:before:top-0 not-first:before:border-t not-first:before:border-border/70",
        drag === undefined && "rotate-1 border bg-popover shadow-lg",
      )}
    >
      <button
        type="button"
        {...drag?.listeners}
        disabled={!canEdit}
        aria-label={gt`Drag to reorder ${{ title: subtask.title }}`}
        className="absolute start-0.5 top-1/2 flex h-6 w-3 -translate-y-1/2 cursor-grab touch-none items-center justify-center text-muted-foreground/60 opacity-0 outline-none group-hover/subtask:opacity-100 hover:text-foreground focus-visible:opacity-100 disabled:hidden pointer-coarse:opacity-100"
      >
        <GripVerticalIcon className="size-3" aria-hidden />
      </button>
      <CompleteCircle
        todo={subtask}
        size="sm"
        disabled={!canEdit}
        onToggle={() => actions.toggleDone(subtask)}
      />
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {isClosed(subtask.state) ? (
          <span className="min-w-0 flex-1 truncate px-2.5 text-muted-foreground line-through">
            {subtask.title}
          </span>
        ) : (
          // The row carries the one hover fill, so the title only shows its box while typing.
          <div className="min-w-0 flex-1 rounded-md has-focus:bg-background has-focus:ring-1 has-focus:ring-foreground/40 has-focus:ring-inset">
            <DraftInput
              unstyled
              size="sm"
              value={subtask.title}
              disabled={!canEdit}
              aria-label={gt`Subtask title`}
              onCommit={(next) => {
                const title = next.trim();
                if (title) actions.save({ id: subtask.id, title });
              }}
            />
          </div>
        )}
        <span className="opacity-0 group-hover/subtask:opacity-100 has-focus-visible:opacity-100 pointer-coarse:opacity-100">
          <IconAction label={gt`Open subtask`} onClick={() => onOpen(subtask.id)}>
            <ChevronRightIcon />
          </IconAction>
        </span>
        <SubtaskStatus
          subtask={subtask}
          parentState={parentState}
          canEdit={canEdit}
          onChange={(state) => actions.move(subtask, state)}
        />
      </div>
    </li>
  );
}

function Subtasks({
  todo,
  todos,
  canEdit,
  actions,
  onOpen,
  adding,
  more,
}: DetailProps & {
  readonly adding: boolean;
  /** The other sections still to add, on the same row as "Add subtask". */
  readonly more: ReactNode;
}) {
  const gt = useGT();
  const [hideDone, setHideDone] = useState(false);
  const all = actions.view(subtasksOf(todos, todo));
  const shown = hideDone ? all.filter((subtask) => !isClosed(subtask.state)) : all;
  const progress = subtaskProgress(todos, todo);
  const closed = all.length - all.filter((subtask) => !isClosed(subtask.state)).length;
  return (
    <Section
      title={
        progress === null ? (
          <T>Subtasks</T>
        ) : (
          <T>
            Subtasks · <Var>{progress}</Var>
          </T>
        )
      }
      aside={
        closed > 0 ? (
          <Button size="xs" variant="ghost-muted" onClick={() => setHideDone(!hideDone)}>
            {hideDone ? (
              <T>
                Show <Var>{closed}</Var> done
              </T>
            ) : (
              <T context="button: hide the subtasks that are finished">Hide done</T>
            )}
          </Button>
        ) : null
      }
    >
      <SortableTodos
        items={shown}
        todos={todos}
        disabled={!canEdit}
        className="flex flex-col"
        onReorder={actions.reorder}
        renderItem={(subtask, drag) => (
          <SubtaskRow
            subtask={subtask}
            parentState={todo.state}
            canEdit={canEdit}
            actions={actions}
            onOpen={onOpen}
            drag={drag}
          />
        )}
        renderOverlay={(subtask) => (
          <SubtaskRow
            subtask={subtask}
            parentState={todo.state}
            canEdit={canEdit}
            actions={actions}
            onOpen={onOpen}
          />
        )}
      />
      <AddRow
        className="-mx-2 w-auto"
        after={more}
        label={more === null ? <T>Add subtask</T> : <T context="button: add a subtask">Subtask</T>}
        placeholder={gt`Subtask title`}
        startOpen={adding}
        disabled={!canEdit}
        onAdd={(title) => actions.save({ title, parentId: todo.id })}
      />
    </Section>
  );
}

function Links({
  todo,
  canEdit,
  actions,
  adding,
}: Pick<DetailProps, "todo" | "canEdit" | "actions"> & { readonly adding: boolean }) {
  const gt = useGT();
  return (
    <Section title={<T>Links</T>}>
      {todo.links.length > 0 ? (
        <ul className="flex flex-col">
          {todo.links.map((link) => {
            const href = safeHref(link.url);
            const title = linkTitle(link);
            return (
              <li
                key={link.url}
                className="group/link -mx-2 flex h-7 items-center gap-2 rounded-md px-2 text-sm hover:bg-accent/50 sm:h-6"
              >
                <LinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 flex-1 truncate hover:underline"
                  >
                    {title}
                  </a>
                ) : (
                  <span className="min-w-0 flex-1 truncate">{title}</span>
                )}
                {canEdit ? (
                  <span className="opacity-0 group-hover/link:opacity-100 has-focus-visible:opacity-100 pointer-coarse:opacity-100">
                    <IconAction
                      label={gt`Remove link`}
                      onClick={() =>
                        actions.save({
                          id: todo.id,
                          links: todo.links.filter((other) => other.url !== link.url),
                        })
                      }
                    >
                      <XIcon />
                    </IconAction>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <AddRow
        className="-mx-2 w-auto"
        label={<T>Add link</T>}
        placeholder={gt`Paste a link`}
        startOpen={adding}
        disabled={!canEdit}
        onAdd={(value) => {
          const link = linkFromText(value);
          if (todo.links.some((other) => other.url === link.url)) return;
          actions.save({ id: todo.id, links: [...todo.links, link] });
        }}
      />
    </Section>
  );
}

/** Entries shown before "Show all", newest first, under an always-open comment field. */
const RECENT_ACTIVITY = 2;

/** A comment field that is always there, the latest entries under it, and the rest on asking. */
function Activity({ todo, canEdit, actions }: Pick<DetailProps, "todo" | "canEdit" | "actions">) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [showAll, setShowAll] = useState(false);
  const [draft, setDraft] = useState("");
  const newest = todo.activity.toReversed();
  const shown = showAll ? newest : newest.slice(0, RECENT_ACTIVITY);
  const hidden = newest.length - shown.length;
  return (
    <Section title={<T>Activity</T>}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const comment = draft.trim();
          if (comment === "") return;
          actions.save({ id: todo.id, comment });
          setDraft("");
        }}
      >
        <Input
          size="sm"
          value={draft}
          disabled={!canEdit}
          placeholder={gt`Write a comment`}
          aria-label={gt`Comment`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && draft !== "") {
              event.stopPropagation();
              setDraft("");
            }
          }}
        />
      </form>
      {shown.length > 0 ? (
        <ul className="flex flex-col gap-2 pt-1">
          {shown.map((entry) => (
            <li
              key={`${entry.at}:${entry.to ?? ""}:${entry.comment ?? ""}`}
              className="flex flex-col gap-0.5 text-sm"
            >
              {/* A comment is something someone said; a move is bookkeeping, so it reads quieter. */}
              <div
                className={cn(
                  "flex items-baseline gap-2 text-xs",
                  entry.comment === undefined && "text-muted-foreground/80",
                )}
              >
                <span className={cn("shrink-0", entry.comment !== undefined && "font-medium")}>
                  {entry.by === "agent" ? <T>Agent</T> : <T>You</T>}
                </span>
                <span className="min-w-0 flex-1 text-muted-foreground">
                  {entry.to !== undefined ? (
                    m(TODO_MOVED_LABEL[entry.to])
                  ) : entry.comment === undefined ? (
                    <T>Added it</T>
                  ) : null}
                </span>
                <Tooltip>
                  <TooltipTrigger
                    render={<time dateTime={entry.at} className="shrink-0 text-muted-foreground" />}
                  >
                    <RelativeTime timestamp={entry.at} />
                  </TooltipTrigger>
                  <TooltipPopup>{formatDateTimeTimestamp(entry.at, timestampFormat)}</TooltipPopup>
                </Tooltip>
              </div>
              {entry.comment === undefined ? null : (
                <p className="wrap-break-word whitespace-pre-wrap">{entry.comment}</p>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {hidden > 0 || showAll ? (
        <Button
          size="xs"
          variant="ghost-muted"
          className="-ms-2 self-start"
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? (
            <T context="button: show only the latest activity">Show less</T>
          ) : (
            <T>
              Show all · <Var>{newest.length}</Var>
            </T>
          )}
        </Button>
      ) : null}
    </Section>
  );
}

/** The sections a todo may hold that stay out of sight while empty. */
const EXTRAS = ["subtask", "note", "link"] as const;
type Extra = (typeof EXTRAS)[number];

/**
 * Everything a todo holds: a title to type into, its properties as quiet rows, then subtasks,
 * notes, links and activity. A subtask shows the way back to its parent above its title.
 */
export function TodoDetail(props: DetailProps) {
  const { todo, todos, canEdit, actions, onOpen, askWhy = false } = props;
  const gt = useGT();
  const parent = parentOf(todos, todo);
  const waitingOnInput = useRef<HTMLInputElement>(null);
  const asking = useRef(false);
  const [askedWhy, setAskedWhy] = useState(askWhy);
  const showWaitingOn = todo.state === "waiting" || askedWhy;
  const [adding, setAdding] = useState<ReadonlyArray<Extra>>([]);
  const filled = {
    subtask: subtasksOf(todos, todo).length > 0,
    note: todo.notes !== "",
    link: todo.links.length > 0,
  };
  const shows = (extra: Extra) =>
    (extra !== "subtask" || parent === null) && (filled[extra] || adding.includes(extra));
  const hidden = EXTRAS.filter(
    (extra) => (extra !== "subtask" || parent === null) && !shows(extra),
  );
  // With subtasks showing, the rest sit beside "Add subtask", so there is only ever one such row.
  const extras = hidden.map((extra, index) => (
    <span key={extra} className="flex items-center">
      {index === 0 && !shows("subtask") ? null : <span aria-hidden>·</span>}
      <Button
        size="xs"
        variant="ghost-muted"
        disabled={!canEdit}
        onClick={() => setAdding([...adding, extra])}
      >
        <PlusIcon />
        {extra === "subtask" ? (
          <T context="button: add a subtask">Subtask</T>
        ) : extra === "note" ? (
          <T context="button: add a note">Note</T>
        ) : (
          <T context="button: add a link">Link</T>
        )}
      </Button>
    </span>
  ));
  return (
    <div
      ref={askWhy ? undefined : focusOnMount}
      tabIndex={-1}
      className="flex flex-col gap-5 outline-none"
    >
      <div className="flex flex-col gap-2 border-b pb-4">
        {parent ? (
          <nav aria-label={gt`Parent todo`} className="-ms-2 flex min-w-0">
            <Button size="xs" variant="ghost-muted" onClick={() => onOpen(parent.id)}>
              <ChevronLeftIcon />
              <span className="max-w-64 truncate">{parent.title}</span>
            </Button>
          </nav>
        ) : null}
        <div className="flex items-start gap-2.5">
          <span className="flex h-7 items-center">
            <CompleteCircle
              todo={todo}
              size="lg"
              disabled={!canEdit}
              onToggle={() => actions.toggleDone(todo)}
            />
          </span>
          <TitleEditor todo={todo} canEdit={canEdit} actions={actions} />
          <span className="flex h-7 shrink-0 items-center">
            <FocusControl todo={todo} canEdit={canEdit} actions={actions} />
          </span>
        </div>
        {todo.addedBy === "agent" ? (
          <p className="flex items-center gap-1.5 ps-8.5 text-xs text-muted-foreground">
            <BotIcon aria-hidden className="size-3.5" />
            <T>Added by agent</T>
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-1 gap-y-0.5">
        <Property label={<T>Status</T>}>
          <StatusSelect
            todo={todo}
            canEdit={canEdit}
            onChange={(state) => {
              asking.current = state === "waiting" && todo.waitingOn === null;
              setAskedWhy(asking.current);
              actions.move(todo, state);
            }}
            // Waiting with no reason hands the cursor to the reason, which can be left empty.
            finalFocus={() => {
              if (!asking.current) return true;
              asking.current = false;
              return waitingOnInput.current;
            }}
          />
        </Property>
        {showWaitingOn ? (
          <Property label={<T>Waiting on</T>}>
            <div className={cn("-ms-0.5 w-full", EDIT_SURFACE)}>
              <DraftInput
                ref={askWhy ? focusOnMount : waitingOnInput}
                unstyled
                size="sm"
                value={todo.waitingOn ?? ""}
                disabled={!canEdit}
                placeholder={gt`Who or what, and what for`}
                aria-label={gt`Waiting on`}
                onCommit={(next) => actions.save({ id: todo.id, waitingOn: next.trim() || null })}
              />
            </div>
          </Property>
        ) : null}
        <Property label={<T>Due</T>}>
          <DuePicker todo={todo} canEdit={canEdit} actions={actions} />
        </Property>
        {parent ? null : (
          <Property label={<T>Space</T>}>
            <Select
              value={todo.space}
              disabled={!canEdit}
              onValueChange={(next) => {
                if (next === "personal" || next === "work") {
                  actions.save({ id: todo.id, space: next });
                }
              }}
            >
              <SelectTrigger size="xs" variant="ghost" className="w-auto" aria-label={gt`Space`}>
                <SelectValue>
                  <span className="font-normal text-foreground">
                    {todo.space === "work" ? <T>Work</T> : <T>Personal</T>}
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
                <SelectItem value="personal">
                  <T>Personal</T>
                </SelectItem>
                <SelectItem value="work">
                  <T>Work</T>
                </SelectItem>
              </SelectPopup>
            </Select>
          </Property>
        )}
        <Property label={<T>Project</T>}>
          <ProjectField todo={todo} todos={todos} canEdit={canEdit} actions={actions} />
        </Property>
      </dl>

      {shows("subtask") ? (
        <Subtasks
          {...props}
          adding={adding.includes("subtask")}
          more={
            extras.length === 0 ? null : (
              <span className="ms-2 flex items-center text-muted-foreground">{extras}</span>
            )
          }
        />
      ) : null}

      {shows("note") ? (
        <Section title={<T>Notes</T>}>
          <NotesField
            todo={todo}
            canEdit={canEdit}
            actions={actions}
            adding={adding.includes("note")}
          />
        </Section>
      ) : null}

      {shows("link") ? (
        <Links todo={todo} canEdit={canEdit} actions={actions} adding={adding.includes("link")} />
      ) : null}

      {/* Sections with nothing in them wait behind one quiet row until asked for. */}
      {hidden.length === 0 || shows("subtask") ? null : (
        <div className="-ms-2 flex items-center text-muted-foreground">{extras}</div>
      )}

      <Activity todo={todo} canEdit={canEdit} actions={actions} />
    </div>
  );
}
