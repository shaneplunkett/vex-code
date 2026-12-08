import type { Todo, TodoSaveInput, TodoState } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BotIcon,
  CalendarIcon,
  CheckIcon,
  CornerDownRightIcon,
  LinkIcon,
  ListChecksIcon,
  PlusIcon,
  StickyNoteIcon,
  XIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { DraftInput } from "~/components/ui/draft-input";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { formatDateTimeTimestamp } from "~/timestampFormat";

import {
  formatDue,
  isClosed,
  parentOf,
  subtaskProgress,
  subtasksOf,
  TODO_MOVE_LABEL,
  TODO_MOVED_LABEL,
  TODO_STATE_LABEL,
  TODO_STATES,
} from "./todoState";

type Save = (input: TodoSaveInput) => void;

interface CardProps {
  readonly todo: Todo;
  /** The whole list, for the todo's parent and subtasks. */
  readonly todos: ReadonlyArray<Todo>;
  readonly showSpace: boolean;
  readonly selected: boolean;
  readonly canEdit: boolean;
  readonly onOpen: (id: Todo["id"]) => void;
  readonly onSave: Save;
}

/** The id as a person says it, so "do 14" means the same thing to them and to an agent. */
export function TodoNumber({ todo }: { readonly todo: Todo }) {
  return <span className="text-xs text-muted-foreground tabular-nums">#{todo.id}</span>;
}

function TodoChips({ todo, todos, showSpace }: Pick<CardProps, "todo" | "todos" | "showSpace">) {
  const gt = useGT();
  const progress = subtaskProgress(todos, todo);
  return (
    <div className="flex max-w-full flex-wrap items-center gap-1.5">
      <TodoNumber todo={todo} />
      {showSpace ? (
        <Badge variant={todo.space === "work" ? "info" : "secondary"} size="sm">
          {todo.space === "work" ? <T>Work</T> : <T>Personal</T>}
        </Badge>
      ) : null}
      {todo.due !== null ? (
        <Badge variant="outline" size="sm">
          <CalendarIcon className="size-3" />
          {formatDue(todo.due)}
        </Badge>
      ) : null}
      {todo.links[0] ? (
        <Badge variant="outline" size="sm" className="max-w-full">
          <LinkIcon className="size-3 shrink-0" />
          <span className="truncate">{todo.links[0].label}</span>
        </Badge>
      ) : null}
      {progress !== null ? (
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <ListChecksIcon className="size-3" />
          {progress}
        </span>
      ) : null}
      {todo.notes !== "" ? (
        <StickyNoteIcon className="size-3 text-muted-foreground" aria-label={gt`Has notes`} />
      ) : null}
      {todo.waitingOn !== null ? (
        <span className="text-xs text-muted-foreground">
          <T>
            on <Var>{todo.waitingOn}</Var>
          </T>
        </span>
      ) : null}
      {todo.addedBy === "agent" ? (
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <BotIcon className="size-3" />
          <T>Agent</T>
        </span>
      ) : null}
    </div>
  );
}

/** Names the todo a subtask belongs to, on a card that shows the subtask by itself. */
function ParentLine({ todo, todos }: Pick<CardProps, "todo" | "todos">) {
  const parent = parentOf(todos, todo);
  if (parent === null) return null;
  return (
    <span className="flex max-w-full items-center gap-1 text-xs text-muted-foreground">
      <CornerDownRightIcon className="size-3 shrink-0" />
      <span className="truncate">{parent.title}</span>
    </span>
  );
}

/** A todo's subtasks: tick one to finish it, tap its name to open it. */
function SubtaskList({
  todo,
  todos,
  canEdit,
  onOpen,
  onSave,
  showLetGo = false,
}: Pick<CardProps, "todo" | "todos" | "canEdit" | "onOpen" | "onSave"> & {
  readonly showLetGo?: boolean;
}) {
  const m = useMessages();
  const subtasks = subtasksOf(todos, todo).filter(
    (subtask) => showLetGo || subtask.state !== "letgo",
  );
  if (subtasks.length === 0) return null;
  // Unticking puts a subtask back beside its parent.
  const reopened = isClosed(todo.state) ? "next" : todo.state;
  return (
    <ol className="flex flex-col gap-1.5">
      {subtasks.map((subtask, index) => (
        <li key={subtask.id} className="flex items-center gap-2.5 text-sm">
          <Checkbox
            checked={subtask.state === "done"}
            disabled={!canEdit}
            onCheckedChange={() =>
              onSave({ id: subtask.id, state: subtask.state === "done" ? reopened : "done" })
            }
            aria-label={subtask.title}
          />
          <span className="w-4 text-right text-xs text-muted-foreground tabular-nums">
            {index + 1}
          </span>
          <button
            type="button"
            className={cn(
              "min-w-0 flex-1 cursor-pointer text-left wrap-break-word",
              isClosed(subtask.state) && "text-muted-foreground line-through",
            )}
            onClick={() => onOpen(subtask.id)}
          >
            {subtask.title}
          </button>
          {subtask.state !== todo.state && subtask.state !== "done" ? (
            <Badge variant="outline" size="sm">
              {m(TODO_STATE_LABEL[subtask.state])}
            </Badge>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function QuickAdd({
  placeholder,
  label,
  size = "default",
  disabled = false,
  onAdd,
  className,
}: {
  readonly placeholder: string;
  readonly label: string;
  readonly size?: "default" | "lg";
  readonly disabled?: boolean;
  readonly onAdd: (value: string) => void;
  readonly className?: string;
}) {
  const [draft, setDraft] = useState("");
  return (
    <form
      className={cn("flex items-center gap-2", className)}
      onSubmit={(event) => {
        event.preventDefault();
        const value = draft.trim();
        if (!value) return;
        onAdd(value);
        setDraft("");
      }}
    >
      <div className="min-w-0 flex-1">
        <Input
          size={size}
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={label}
          onChange={(event) => setDraft(event.target.value)}
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        size={size === "lg" ? "icon" : "icon-sm"}
        disabled={disabled}
        aria-label={label}
      >
        <PlusIcon />
      </Button>
    </form>
  );
}

/** The big Today card: notes and subtasks inline, one tick to finish. */
export function TodayCard({
  todo,
  todos,
  showSpace,
  selected,
  canEdit,
  onOpen,
  onSave,
}: CardProps) {
  const gt = useGT();
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card p-4",
        (todo.doing || selected) && "border-primary/60",
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          className="mt-0.5"
          disabled={!canEdit}
          onCheckedChange={() => onSave({ id: todo.id, state: "done" })}
          aria-label={gt`Done: ${{ title: todo.title }}`}
        />
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-1.5 text-left"
          onClick={() => onOpen(todo.id)}
        >
          <ParentLine todo={todo} todos={todos} />
          <span className="max-w-full text-base font-medium wrap-break-word">{todo.title}</span>
          <TodoChips todo={todo} todos={todos} showSpace={showSpace} />
        </button>
      </div>
      {todo.notes !== "" ? (
        <p className="line-clamp-2 pl-7 text-sm text-muted-foreground">{todo.notes}</p>
      ) : null}
      <div className="pl-7 empty:hidden">
        <SubtaskList todo={todo} todos={todos} canEdit={canEdit} onOpen={onOpen} onSave={onSave} />
      </div>
      <div className="flex items-center gap-1 pl-6">
        {todo.doing ? (
          <span className="px-1.5 text-xs font-medium text-primary">
            <T>On it now</T>
          </span>
        ) : (
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={!canEdit}
            onClick={() => onSave({ id: todo.id, doing: true })}
          >
            <T context="button: begin working on this todo">Start</T>
          </Button>
        )}
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={!canEdit}
          onClick={() => onSave({ id: todo.id, state: "next" })}
        >
          <T>Not today</T>
        </Button>
        <Button size="xs" variant="ghost-muted" onClick={() => onOpen(todo.id)}>
          <T context="button: show this todo's details">Open</T>
        </Button>
      </div>
    </li>
  );
}

// Inbox and Later are their own views, so the board's back arrow from Next parks a todo in Later.
const BOARD_MOVES: Partial<
  Record<TodoState, readonly [back: TodoState, forward: TodoState | null]>
> = {
  next: ["later", "today"],
  today: ["next", "done"],
  waiting: ["next", "today"],
  done: ["today", null],
};

/** The compact board card: tap to open, arrows to move along. */
export function LaneCard({ todo, todos, showSpace, selected, canEdit, onOpen, onSave }: CardProps) {
  const m = useMessages();
  const [back, forward] = BOARD_MOVES[todo.state] ?? [null, null];
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-xs/5",
        selected && "border-primary/60",
      )}
    >
      <button
        type="button"
        className="flex cursor-pointer flex-col items-start gap-2 text-left"
        onClick={() => onOpen(todo.id)}
      >
        <ParentLine todo={todo} todos={todos} />
        <span
          className={cn(
            "max-w-full text-sm wrap-break-word",
            todo.state === "done" && "text-muted-foreground line-through",
          )}
        >
          {todo.title}
        </span>
        <TodoChips todo={todo} todos={todos} showSpace={showSpace} />
      </button>
      {canEdit ? (
        <div className="flex items-center justify-end gap-0.5">
          {back ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={m(TODO_MOVE_LABEL[back])}
              onClick={() => onSave({ id: todo.id, state: back })}
            >
              <ArrowLeftIcon />
            </Button>
          ) : null}
          {forward ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={m(TODO_MOVE_LABEL[forward])}
              onClick={() => onSave({ id: todo.id, state: forward })}
            >
              {forward === "done" ? <CheckIcon /> : <ArrowRightIcon />}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** A row in the Inbox and Later lists: tap to open, buttons to send it somewhere. */
export function ListRow({
  todo,
  todos,
  showSpace,
  selected,
  canEdit,
  moves,
  onOpen,
  onSave,
}: CardProps & {
  readonly moves: ReadonlyArray<{ readonly to: TodoState; readonly label: ReactNode }>;
}) {
  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2.5",
        selected && "border-primary/60",
      )}
    >
      <button
        type="button"
        className="flex min-w-48 flex-1 cursor-pointer flex-col items-start gap-1.5 text-left"
        onClick={() => onOpen(todo.id)}
      >
        <ParentLine todo={todo} todos={todos} />
        <span className="max-w-full text-sm wrap-break-word">{todo.title}</span>
        <TodoChips todo={todo} todos={todos} showSpace={showSpace} />
      </button>
      {canEdit ? (
        <div className="flex items-center gap-1">
          {moves.map((move) => (
            <Button
              key={move.to}
              size="xs"
              variant={move.to === "letgo" ? "ghost-muted" : "outline"}
              onClick={() => onSave({ id: todo.id, state: move.to })}
            >
              {move.label}
            </Button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function Field({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
      {children}
    </div>
  );
}

/** Saves when focus leaves, so an agent's edit to another field is not overwritten per keystroke. */
function NotesField({
  value,
  canEdit,
  onCommit,
}: {
  readonly value: string;
  readonly canEdit: boolean;
  readonly onCommit: (next: string) => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      rows={5}
      value={draft ?? value}
      disabled={!canEdit}
      placeholder={gt`Context, where things are, what done looks like…`}
      aria-label={gt`Notes`}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
    />
  );
}

const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? url : null);

/** A pasted address becomes a link named after itself; an agent can give it a better label. */
const linkFromText = (text: string) => {
  const url = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  return { label: url.replace(/^https?:\/\//i, "").replace(/\/$/, "") || url, url };
};

/** Everything a todo holds, shown in the side panel. */
export function TodoDetail({
  todo,
  todos,
  canEdit,
  onOpen,
  onSave,
}: Pick<CardProps, "todo" | "todos" | "canEdit" | "onOpen" | "onSave">) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const parent = parentOf(todos, todo);
  const progress = subtaskProgress(todos, todo);
  return (
    <div className="flex flex-col gap-5">
      {parent ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button size="xs" variant="ghost-muted" onClick={() => onOpen(parent.id)}>
            <ArrowLeftIcon />
            <span className="max-w-56 truncate">{parent.title}</span>
          </Button>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={!canEdit}
            onClick={() => onSave({ id: todo.id, parentId: null })}
          >
            <T>Make it its own todo</T>
          </Button>
        </div>
      ) : null}
      <DraftInput
        size="lg"
        value={todo.title}
        disabled={!canEdit}
        aria-label={gt`Title`}
        onCommit={(next) => {
          const title = next.trim();
          if (title) onSave({ id: todo.id, title });
        }}
      />

      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Field label={<T>Status</T>}>
          <Select
            value={todo.state}
            disabled={!canEdit}
            onValueChange={(next) => {
              const state = TODO_STATES.find((candidate) => candidate === next);
              if (state) onSave({ id: todo.id, state });
            }}
          >
            <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Status`}>
              <SelectValue>{m(TODO_STATE_LABEL[todo.state])}</SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {TODO_STATES.map((state) => (
                <SelectItem key={state} value={state}>
                  {m(TODO_STATE_LABEL[state])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>
        <Field label={<T>Due</T>}>
          <Input
            type="date"
            value={todo.due ?? ""}
            disabled={!canEdit}
            aria-label={gt`Due`}
            onChange={(event) => onSave({ id: todo.id, due: event.target.value || null })}
          />
        </Field>
        {parent ? null : (
          <Field label={<T>Space</T>}>
            <ToggleGroup
              aria-label={gt`Space`}
              value={[todo.space]}
              disabled={!canEdit}
              onValueChange={(next) => {
                if (next[0] === "personal" || next[0] === "work") {
                  onSave({ id: todo.id, space: next[0] });
                }
              }}
            >
              <Toggle value="personal">
                <T>Personal</T>
              </Toggle>
              <Toggle value="work">
                <T>Work</T>
              </Toggle>
            </ToggleGroup>
          </Field>
        )}
        <Field label={<T>Waiting on</T>}>
          <DraftInput
            value={todo.waitingOn ?? ""}
            disabled={!canEdit}
            placeholder={gt`Nobody`}
            aria-label={gt`Waiting on`}
            onCommit={(next) => onSave({ id: todo.id, waitingOn: next.trim() || null })}
          />
        </Field>
      </div>

      <Field label={<T>Notes</T>}>
        <NotesField
          value={todo.notes}
          canEdit={canEdit}
          onCommit={(notes) => onSave({ id: todo.id, notes })}
        />
      </Field>

      {parent ? null : (
        <Field
          label={
            progress === null ? (
              <T>Subtasks</T>
            ) : (
              <T>
                Subtasks · <Var>{progress}</Var>
              </T>
            )
          }
        >
          <SubtaskList
            todo={todo}
            todos={todos}
            canEdit={canEdit}
            onOpen={onOpen}
            onSave={onSave}
            showLetGo
          />
          <QuickAdd
            placeholder={gt`Add a subtask…`}
            label={gt`Add subtask`}
            disabled={!canEdit}
            onAdd={(title) => onSave({ title, parentId: todo.id })}
          />
        </Field>
      )}

      <Field label={<T>Links</T>}>
        {todo.links.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {todo.links.map((link) => {
              const href = safeHref(link.url);
              return (
                <li key={link.url} className="flex items-center gap-2 text-sm">
                  <LinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate underline decoration-dotted underline-offset-4"
                    >
                      {link.label}
                    </a>
                  ) : (
                    <span className="min-w-0 flex-1 truncate">{link.label}</span>
                  )}
                  {canEdit ? (
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={gt`Remove link`}
                      onClick={() =>
                        onSave({
                          id: todo.id,
                          links: todo.links.filter((other) => other.url !== link.url),
                        })
                      }
                    >
                      <XIcon />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <QuickAdd
          placeholder={gt`Paste a link…`}
          label={gt`Add link`}
          disabled={!canEdit}
          onAdd={(value) => {
            const link = linkFromText(value);
            if (todo.links.some((other) => other.url === link.url)) return;
            onSave({ id: todo.id, links: [...todo.links, link] });
          }}
        />
      </Field>

      <Field label={<T>Activity</T>}>
        <ul className="flex flex-col gap-2.5">
          {todo.activity.map((entry) => (
            <li
              key={`${entry.at}:${entry.to ?? ""}:${entry.comment ?? ""}`}
              className="flex flex-col gap-0.5 text-sm"
            >
              <div className="flex items-baseline gap-2">
                <span className="shrink-0 text-xs font-medium">
                  {entry.by === "agent" ? <T>Agent</T> : <T>You</T>}
                </span>
                <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                  {entry.to !== undefined ? (
                    m(TODO_MOVED_LABEL[entry.to])
                  ) : entry.comment === undefined ? (
                    <T>Added it</T>
                  ) : null}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatDateTimeTimestamp(entry.at, timestampFormat)}
                </span>
              </div>
              {entry.comment === undefined ? null : (
                <p className="wrap-break-word whitespace-pre-wrap">{entry.comment}</p>
              )}
            </li>
          ))}
        </ul>
        <QuickAdd
          placeholder={gt`Add a comment…`}
          label={gt`Add comment`}
          disabled={!canEdit}
          onAdd={(comment) => onSave({ id: todo.id, comment })}
        />
      </Field>
    </div>
  );
}
