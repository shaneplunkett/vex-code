import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  selectEnvironmentQueryData,
} from "@t3tools/client-runtime/state/runtime";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../../connection/runtime";

export const calendarStatus = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:todos:calendar-status",
  tag: WS_METHODS.todosCalendarStatus,
  staleTimeMs: 60_000,
  refreshIntervalMs: 5 * 60_000,
});

/** Changes whenever connecting or the shown calendars change, so the agenda asks again. */
const shownCalendars = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const status = selectEnvironmentQueryData(get(calendarStatus({ environmentId, input: {} })));
    if (status === null || !status.connected) return "";
    return (status.calendars ?? [])
      .filter((calendar) => calendar.shown)
      .map((calendar) => calendar.id)
      .join("\n");
  }),
);

export const calendarEvents = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:todos:calendar-events",
  tag: WS_METHODS.todosCalendarEvents,
  staleTimeMs: 60_000,
  refreshIntervalMs: 5 * 60_000,
  refreshTrigger: ({ environmentId }) => shownCalendars(environmentId),
});

const refreshStatus = {
  onSettled: (
    target: { readonly environmentId: EnvironmentId },
    registry: { readonly refresh: (atom: Atom.Atom<unknown>) => void },
  ) =>
    Effect.sync(() =>
      registry.refresh(calendarStatus({ environmentId: target.environmentId, input: {} })),
    ),
};

export const connectCalendar = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "todos:calendar:connect",
  tag: WS_METHODS.todosCalendarConnect,
});

export const completeCalendar = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "todos:calendar:complete",
  tag: WS_METHODS.todosCalendarComplete,
  ...refreshStatus,
});

export const disconnectCalendar = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "todos:calendar:disconnect",
  tag: WS_METHODS.todosCalendarDisconnect,
  ...refreshStatus,
});

export const showCalendar = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "todos:calendar:show",
  tag: WS_METHODS.todosCalendarShow,
  ...refreshStatus,
});

const localDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

/** Local midnights can be 23 or 25 hours apart. Google uses exclusive ends for all-day dates too. */
export function agendaWindow(now: Date) {
  const midnight = (offset: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const tomorrow = midnight(1);
  return {
    tomorrowDate: localDay(tomorrow),
    tomorrowMs: tomorrow.getTime(),
    input: { timeMin: midnight(0).toISOString(), timeMax: midnight(2).toISOString() },
  };
}
