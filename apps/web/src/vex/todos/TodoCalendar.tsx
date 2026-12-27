import { useDroppable } from "@dnd-kit/core";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Todo, TodoCalendarEvent, TodoSpace } from "@t3tools/contracts/todo";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { ArrowDownIcon, CalendarIcon, ClockIcon, PlusIcon } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { useMcpSignInDialog } from "~/components/chat/McpSignInDialog";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Switch } from "~/components/ui/switch";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { formatShortTimestamp } from "~/timestampFormat";
import { cn } from "~/lib/utils";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { AddRow, CountBadge } from "./TodoBits";
import { planDay, type Gap } from "./dayPlan";
import type { TodoActions } from "./todoActions";
import { stopDrag } from "./todoDnd";
import { activeTodayCard, cardsIn, parentOf, TODO_STATE_LABEL } from "./todoState";
import {
  calendarEvents,
  calendarStatus,
  completeCalendar,
  connectCalendar,
  disconnectCalendar,
  agendaWindow,
  showCalendar,
} from "./todoCalendarState";

const GOOGLE_CALENDAR = "Google Calendar";

interface Client {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** Asks for the Google client the first time, or when the person wants another one. */
function ClientDialog({
  open,
  saved,
  onCancel,
  onSubmit,
}: {
  readonly open: boolean;
  readonly saved: boolean;
  readonly onCancel: () => void;
  readonly onSubmit: (client: Client | null) => void;
}) {
  const formId = useId();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const typed = clientId.trim() !== "" && clientSecret.trim() !== "";
  const ready = typed || (saved && clientId.trim() === "" && clientSecret.trim() === "");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Connect Google Calendar</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Your meetings show beside your todos, read-only: nothing is ever changed in Google.
              Use an OAuth client of type Desktop app from your Google Cloud project, with the
              Calendar API turned on.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!ready) return;
              onSubmit(
                typed ? { clientId: clientId.trim(), clientSecret: clientSecret.trim() } : null,
              );
            }}
          >
            <label className="grid gap-1.5 text-sm">
              <T>Client ID</T>
              <Input
                autoComplete="off"
                spellCheck={false}
                maxLength={512}
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              <T>Client secret</T>
              <Input
                type="password"
                autoComplete="off"
                spellCheck={false}
                maxLength={512}
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
              />
            </label>
            {saved ? (
              <p className="text-xs text-muted-foreground">
                <T>Leave both empty to use the client saved last time.</T>
              </p>
            ) : null}
          </form>
        </DialogPanel>
        <DialogFooter variant="bare">
          <Button variant="outline" onClick={onCancel}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" form={formId} disabled={!ready}>
            <T>Continue</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/**
 * The calendar control in the Todos header: connect Google Calendar, pick which of its calendars
 * show, or disconnect. It is the only way in; the agenda stays out of sight until connected.
 */
export function TodoCalendarControl({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const status = useEnvironmentQuery(calendarStatus({ environmentId, input: {} })).data;
  const canManage = useAtomValue(connectCalendar.permissionAtom(environmentId));
  const connect = useAtomCommand(connectCalendar, { reportFailure: false });
  const complete = useAtomCommand(completeCalendar, { reportFailure: false });
  const disconnect = useAtomCommand(disconnectCalendar);
  const show = useAtomCommand(showCalendar);
  const [askClient, setAskClient] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const client = useRef<Client | null>(null);
  const { begin, dialog } = useMcpSignInDialog({
    server: GOOGLE_CALENDAR,
    start: async () => {
      const result = await connect({ environmentId, input: client.current ?? {} });
      client.current = null;
      return result._tag === "Failure"
        ? { ok: false, message: formatEnvironmentQueryError(result.cause, m) }
        : { ok: true, value: result.value.authorizationUrl };
    },
    complete: async (callbackUrl) => {
      const result = await complete({ environmentId, input: { callbackUrl } });
      return result._tag === "Failure"
        ? { ok: false, message: formatEnvironmentQueryError(result.cause, m) }
        : { ok: true, value: result.value };
    },
  });

  if (status === null || (!status.connected && !canManage)) return null;

  return (
    <>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger
          render={<Button size="icon-xs" variant="ghost-muted" aria-label={gt`Calendar`} />}
        >
          <CalendarIcon className={cn(status.connected && "text-primary")} />
        </PopoverTrigger>
        <PopoverPopup align="end" padding="compact" aria-label={gt`Calendar`}>
          <div className="flex w-64 flex-col gap-3 text-sm">
            <p className="text-xs text-muted-foreground">
              <T>Agents can read event titles and times from the calendars you show here.</T>
            </p>
            {status.connected ? (
              <>
                <p className="font-medium">
                  <T>Google Calendar</T>
                </p>
                {status.calendars === null ? (
                  <p className="text-xs text-muted-foreground">
                    <T>Couldn't reach Google Calendar.</T>
                  </p>
                ) : (
                  <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
                    {status.calendars.map((calendar) => (
                      <li key={calendar.id}>
                        <label className="flex cursor-pointer items-center justify-between gap-3">
                          <span className="min-w-0 truncate">{calendar.name}</span>
                          <Switch
                            size="sm"
                            checked={calendar.shown}
                            disabled={!canManage}
                            aria-label={gt`Show ${{ calendar: calendar.name }}`}
                            onCheckedChange={(shown) =>
                              void show({
                                environmentId,
                                input: { calendarId: calendar.id, shown: Boolean(shown) },
                              })
                            }
                          />
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                {canManage ? (
                  <Button
                    size="xs"
                    variant="outline"
                    className="self-start"
                    onClick={() => void disconnect({ environmentId, input: {} })}
                  >
                    <T>Disconnect from T3</T>
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">
                  <T>See today's meetings beside your todos. Nothing is ever changed in Google.</T>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="xs"
                    onClick={() => {
                      setMenuOpen(false);
                      if (status.hasClient) void begin();
                      else setAskClient(true);
                    }}
                  >
                    <T>Connect Google Calendar</T>
                  </Button>
                  {status.hasClient ? (
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      onClick={() => {
                        setMenuOpen(false);
                        setAskClient(true);
                      }}
                    >
                      <T>Use another client</T>
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </PopoverPopup>
      </Popover>
      {askClient ? (
        <ClientDialog
          open
          saved={status.hasClient}
          onCancel={() => setAskClient(false)}
          onSubmit={(typed) => {
            client.current = typed;
            setAskClient(false);
            void begin();
          }}
        />
      ) : null}
      {dialog}
    </>
  );
}

function EventLink({
  event,
  className,
  children,
}: {
  readonly event: TodoCalendarEvent;
  readonly className: string;
  readonly children: React.ReactNode;
}) {
  const href =
    event.htmlLink !== null && /^https:\/\//i.test(event.htmlLink) ? event.htmlLink : null;
  const look = cn(className, event.transparency === "free" && "opacity-60");
  return href === null ? (
    <span className={look}>{children}</span>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={cn(look, "hover:bg-accent")}>
      {children}
    </a>
  );
}

export function useDayPlan(environmentId: EnvironmentId, todos: readonly Todo[]) {
  const [tomorrowOpen, setTomorrowOpen] = useState(false);
  const format = useClientSettings((settings) => settings.timestampFormat);
  const now = Date.parse(`${useNowMinute()}:00.000Z`);
  const { tomorrowDate, tomorrowMs, input } = agendaWindow(new Date(now));
  const status = useEnvironmentQuery(calendarStatus({ environmentId, input: {} }));
  const query = useEnvironmentQuery(
    status.data?.connected ? calendarEvents({ environmentId, input }) : null,
  );
  const calendars = status.data?.calendars;
  const events = (query.data?.events ?? []).filter((event) =>
    calendars?.some((calendar) => calendar.shown && calendar.id === event.calendarId),
  );
  // A meeting spanning midnight belongs to both lists, but only starts once.
  const today = events.filter((event) =>
    event.allDay ? event.start < tomorrowDate : Date.parse(event.start) < tomorrowMs,
  );
  const tomorrow = events.filter((event) =>
    event.allDay ? event.end > tomorrowDate : Date.parse(event.end) > tomorrowMs,
  );
  const connected = status.data?.connected === true;
  const unavailable =
    status.error !== null ||
    (connected && (calendars === null || query.error !== null || query.data?.connected === false));
  const noneShown = calendars?.every((calendar) => !calendar.shown);
  const incomplete = unavailable || noneShown || query.data?.incomplete;
  const visible = unavailable || (connected && query.data !== null);
  const ready = visible && !incomplete;
  const pinned = activeTodayCard(todos);
  const unpinned = cardsIn(todos, "today").filter((todo) => todo !== pinned);
  const cards = ready ? unpinned : [];
  const current = planDay(today, cards, Date.parse(input.timeMin), tomorrowMs, now);
  const following = planDay(tomorrow, cards, tomorrowMs, Date.parse(input.timeMax), now);
  const scheduled = new Set([...current.placed, ...following.placed].map((todo) => todo.id));
  const anytime = unpinned.filter((todo) => !scheduled.has(todo.id));
  const otherCards = (state: "next" | "inbox") =>
    cardsIn(todos, state).filter((todo) => parentOf(todos, todo)?.state !== "today");
  const nextDay = tomorrowOpen && visible;
  const day = nextDay ? following : current;
  const time = (ms: number) => formatShortTimestamp(new Date(ms).toISOString(), format);
  return {
    now,
    status,
    query,
    calendars,
    unavailable,
    noneShown,
    incomplete,
    visible,
    ready,
    pinned,
    day,
    following,
    nextDay,
    setTomorrowOpen,
    scheduled,
    anytime,
    otherCards,
    time,
    placeAt: (gap: Gap) => new Date(Math.max(gap.start, now)).toISOString(),
  };
}

function duration(locale: string, ms: number) {
  const minutes = Math.ceil(ms / 60_000);
  const unit = (value: number, name: "minute" | "hour") =>
    new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "narrow" }).format(
      value,
    );
  if (minutes < 60) return unit(minutes, "minute");
  return [unit(Math.floor(minutes / 60), "hour"), minutes % 60 ? unit(minutes % 60, "minute") : ""]
    .join(" ")
    .trim();
}

type Plan = ReturnType<typeof useDayPlan>;

export function PlanDays({ plan, count }: { readonly plan: Plan; readonly count: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 border-b border-border/70 px-1">
      {[false, true].map((next) => (
        <button
          key={String(next)}
          type="button"
          aria-pressed={plan.nextDay === next}
          className="-mb-px flex h-8 cursor-pointer items-center gap-1.5 border-b-2 border-transparent text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
          onClick={() => plan.setTomorrowOpen(next)}
        >
          {next ? <T>Tomorrow</T> : <T>Today</T>}
          {!next ? (
            <CountBadge count={count} />
          ) : plan.following.placed.length ? (
            <CountBadge count={plan.following.placed.length} />
          ) : null}
        </button>
      ))}
    </div>
  );
}

function Meeting({ event, plan }: { readonly event: TodoCalendarEvent; readonly plan: Plan }) {
  const gt = useGT();
  const { now, time, calendars } = plan;
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  const current = !event.allDay && start <= now && end > now;
  const free = event.transparency === "free";
  const source = calendars?.find((calendar) => calendar.id === event.calendarId)?.name;
  return (
    <EventLink
      event={event}
      className={cn(
        "flex min-w-0 items-start gap-2 rounded-e-md border-s-2 px-2.5 py-2 text-sm",
        free || event.allDay ? "border-muted-foreground/40" : "border-info/70 bg-info/8",
        current && "border-primary bg-primary/10",
      )}
    >
      <CalendarIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-info" />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="line-clamp-2 min-w-0 wrap-anywhere">{event.title || gt`Busy`}</span>
        <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {current ? (
            <span className="font-medium text-primary">
              <T>Now</T>
            </span>
          ) : null}
          <span className="tabular-nums">
            {event.allDay ? gt`All day` : `${time(start)}–${time(end)}`}
          </span>
          {free ? <T>Free</T> : null}
          {event.response === "tentative" ? <T>Tentative</T> : null}
        </span>
        {source && (calendars?.filter((item) => item.shown).length ?? 0) > 1 ? (
          <span className="w-full truncate text-xs text-muted-foreground">{source}</span>
        ) : null}
      </span>
    </EventLink>
  );
}

function gapLabel(plan: Plan, gap: Gap, gt: ReturnType<typeof useGT>, locale: string) {
  const { time, day, now, nextDay } = plan;
  if (gap.start <= now) {
    if (gap.end === day.end) return gt`No more meetings today.`;
    return gt`${{ left: duration(locale, gap.end - now) }} until ${{ time: time(gap.end) }}`;
  }
  if (nextDay && gap.start === day.start) {
    return gap.end === day.end ? gt`All day` : gt`Before ${{ time: time(gap.end) }}`;
  }
  if (gap.end === day.end) return gt`After ${{ time: time(gap.start) }}`;
  return `${time(gap.start)} · ${duration(locale, gap.end - gap.start)}`;
}

export function PlaceTask({
  plan,
  todo,
  actions,
}: {
  readonly plan: Plan;
  readonly todo: Todo;
  readonly actions: TodoActions;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const scheduled = plan.scheduled.has(todo.id);
  if (!plan.ready || plan.pinned === todo || (!scheduled && !plan.day.gaps.length)) return null;
  const place = (gap: Gap | null) => {
    setOpen(false);
    actions.schedule(todo, gap ? plan.placeAt(gap) : null);
  };
  return (
    <span {...stopDrag} className="relative z-10 -my-0.5 shrink-0">
      {scheduled ? (
        <Button size="xs" variant="ghost-muted" onClick={() => place(null)}>
          <T>Anytime</T>
          <ArrowDownIcon />
        </Button>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<Button size="xs" variant="ghost-muted" />}>
            <ClockIcon />
            <T context="place a task into a gap">Place…</T>
          </PopoverTrigger>
          <PopoverPopup align="end" padding="compact">
            <p className="px-1 py-1 text-xs text-muted-foreground">
              {plan.nextDay ? <T>Tomorrow</T> : <T>Today</T>}
            </p>
            <div className="flex max-h-64 flex-col items-start overflow-auto">
              {plan.day.gaps.map((gap) => (
                <Button key={gap.start} size="sm" variant="ghost" onClick={() => place(gap)}>
                  {gap.end === plan.day.end && gap.start <= plan.now
                    ? gt`Now`
                    : gapLabel(plan, gap, gt, locale)}
                </Button>
              ))}
            </div>
          </PopoverPopup>
        </Popover>
      )}
    </span>
  );
}

function GapRow({
  gap,
  plan,
  canEdit,
  actions,
  landing,
  renderCard,
  board,
}: AgendaProps & { readonly gap: Gap }) {
  const gt = useGT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const m = useMessages();
  const { setNodeRef, isOver } = useDroppable({
    id: `gap:${gap.start}`,
    disabled: !board || !canEdit,
  });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "ms-1 flex flex-col gap-1 border-s border-dashed border-muted-foreground/35 py-1 ps-2",
        isOver && "rounded-md bg-primary/10 ring-1 ring-primary",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
        <span className="tabular-nums">{gapLabel(plan, gap, gt, locale)}</span>
        {canEdit ? (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={<Button size="xs" variant="ghost-muted" />}>
              <PlusIcon />
              <T>Add task</T>
            </PopoverTrigger>
            <PopoverPopup align="end" padding="compact">
              <div className="flex max-h-64 w-60 flex-col gap-1 overflow-y-auto">
                <AddRow
                  label={<T>New task</T>}
                  placeholder={gt`New task`}
                  disabled={!canEdit}
                  onAdd={(title) => {
                    setOpen(false);
                    actions.save({ title, space: landing, plannedAt: plan.placeAt(gap) });
                  }}
                />
                {open
                  ? (["today", "next", "inbox"] as const).map((state) => {
                      const cards = state === "today" ? plan.anytime : plan.otherCards(state);
                      return cards.length ? (
                        <div key={state} className="flex flex-col">
                          <p className="px-2 py-1 text-xs text-muted-foreground">
                            {state === "today" ? <T>Anytime</T> : m(TODO_STATE_LABEL[state])}
                          </p>
                          {cards.map((todo) => (
                            <Button
                              key={todo.id}
                              size="sm"
                              variant="ghost"
                              className="justify-start"
                              onClick={() => {
                                setOpen(false);
                                actions.schedule(todo, plan.placeAt(gap));
                              }}
                            >
                              <span className="truncate">{todo.title}</span>
                            </Button>
                          ))}
                        </div>
                      ) : null;
                    })
                  : null}
              </div>
            </PopoverPopup>
          </Popover>
        ) : null}
      </div>
      {gap.cards.length ? (
        <ul className="flex flex-col gap-1.5">{gap.cards.map(renderCard)}</ul>
      ) : null}
    </div>
  );
}

interface AgendaProps {
  readonly plan: Plan;
  readonly canEdit: boolean;
  readonly actions: TodoActions;
  readonly landing: TodoSpace;
  readonly renderCard: (todo: Todo) => ReactNode;
  readonly board?: boolean;
}

export function CalendarAgenda(props: AgendaProps) {
  const { plan } = props;
  const { status, query, incomplete, unavailable, noneShown, day, following } = plan;
  if (!plan.visible) return null;
  const first =
    !incomplete && !plan.nextDay && !day.rows.some((row) => "event" in row)
      ? following.rows.find((row) => "event" in row)?.event
      : undefined;
  const meeting = (event: TodoCalendarEvent) => (
    <Meeting key={event.id} event={event} plan={plan} />
  );
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {incomplete ? (
        <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 text-xs text-warning">
          <span>
            {unavailable ? (
              <T>Calendar unavailable</T>
            ) : noneShown ? (
              <T>No calendars selected</T>
            ) : (
              <T>Some calendars couldn’t load</T>
            )}
          </span>
          {!noneShown ? (
            <Button
              variant="ghost-muted"
              size="xs"
              disabled={query.isPending || status.isPending}
              onClick={() => {
                status.refresh();
                query.refresh();
              }}
            >
              <T>Retry</T>
            </Button>
          ) : null}
        </div>
      ) : null}
      {day.earlier.length ? (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer px-1.5 py-1">
            <T>Earlier today</T> · {day.earlier.length}
          </summary>
          <div className="flex flex-col gap-1 py-1">{day.earlier.map(meeting)}</div>
        </details>
      ) : null}
      {day.notes.map(meeting)}
      {day.rows.map((row) =>
        "event" in row ? (
          meeting(row.event)
        ) : incomplete ? null : (
          <GapRow {...props} key={row.gap.start} gap={row.gap} />
        ),
      )}
      {first ? (
        <button
          type="button"
          onClick={() => plan.setTomorrowOpen(true)}
          className="flex min-w-0 cursor-pointer flex-wrap gap-x-1.5 rounded-md px-1 py-1 text-start text-xs hover:bg-accent"
        >
          <span className="text-muted-foreground">
            <T>First up tomorrow</T>
          </span>
          <span className="truncate">
            {plan.time(Date.parse(first.start))} · {first.title || <T>Busy</T>}
          </span>
        </button>
      ) : null}
      {plan.ready && plan.anytime.length ? (
        <h3 className="mt-2 border-t px-1 pt-2 text-xs font-medium text-muted-foreground">
          <T>Anytime</T>
        </h3>
      ) : null}
    </div>
  );
}
