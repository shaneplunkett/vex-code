import { T, useGT } from "gt-react";
import { KeyboardIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

function KeyRow({
  keys,
  children,
}: {
  readonly keys: ReadonlyArray<string>;
  readonly children: ReactNode;
}) {
  return (
    <li className="flex h-8 items-center justify-between gap-4 text-sm">
      <span>{children}</span>
      <KbdGroup>
        {keys.map((key) => (
          <Kbd key={key} variant="outline">
            {key}
          </Kbd>
        ))}
      </KbdGroup>
    </li>
  );
}

/** Every key the todo lists answer to, one press of "?" away. */
export function TodoKeysSheet({
  open,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Keyboard shortcuts`}
              onClick={() => onOpenChange(true)}
            />
          }
        >
          <KeyboardIcon />
        </TooltipTrigger>
        <TooltipPopup>
          <span className="flex items-center gap-2">
            <T>Keyboard shortcuts</T>
            <Kbd>?</Kbd>
          </span>
        </TooltipPopup>
      </Tooltip>
      <DialogPopup className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            <T>Keyboard shortcuts</T>
          </DialogTitle>
          <DialogDescription>
            <T>With a todo focused. Tab or click one to start.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <ul className="flex flex-col divide-y divide-border/70">
            <KeyRow keys={["J", "K"]}>
              <T>Next or previous todo</T>
            </KeyRow>
            <KeyRow keys={["Enter"]}>
              <T>Open details</T>
            </KeyRow>
            <KeyRow keys={["X"]}>
              <T>Done, or not done</T>
            </KeyRow>
            <KeyRow keys={["T", "N", "L"]}>
              <T>Move to Today, Next or Later</T>
            </KeyRow>
            <KeyRow keys={["I", "G"]}>
              <T>Move to Inbox or Let go</T>
            </KeyRow>
            <KeyRow keys={["W"]}>
              <T>Move to Waiting, and say why</T>
            </KeyRow>
            <KeyRow keys={["S"]}>
              <T>Start or stop working on it</T>
            </KeyRow>
            <KeyRow keys={["C"]}>
              <T>Start a thread about it</T>
            </KeyRow>
            <KeyRow keys={["E"]}>
              <T>Rename</T>
            </KeyRow>
            <KeyRow keys={["Alt", "↑", "↓"]}>
              <T>Move up or down</T>
            </KeyRow>
            <KeyRow keys={["Esc"]}>
              <T>Leave a field, then close details</T>
            </KeyRow>
            <KeyRow keys={["/"]}>
              <T>Add a todo, from anywhere on the page</T>
            </KeyRow>
            <KeyRow keys={["?"]}>
              <T>Show these keys</T>
            </KeyRow>
          </ul>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
