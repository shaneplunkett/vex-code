import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "~/state/environments";

const TODOS_ENVIRONMENT_KEY = "t3code:vex-todos-environment";
const PickedEnvironment = Schema.NullOr(EnvironmentId);

/**
 * Each server keeps its own list, so the Todos page shows one server's at a time: the one picked
 * last, else this app's own server, else the first one connected. A picked server that is away
 * stays picked, so the page never swaps to another server's list on its own.
 */
export function useTodosEnvironment() {
  const { environments } = useEnvironments();
  const primaryId = usePrimaryEnvironmentId();
  const connectedIds = useConnectedEnvironmentIds();
  const [pickedId, pick] = useLocalStorage(TODOS_ENVIRONMENT_KEY, null, PickedEnvironment);
  const known = (id: EnvironmentId | null) =>
    environments.find((environment) => environment.environmentId === id)?.environmentId ?? null;

  return {
    environmentId: known(pickedId) ?? known(primaryId) ?? known(connectedIds[0] ?? null),
    environments,
    pick,
  };
}
