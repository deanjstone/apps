import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SettingsPage as RegistrySettingsPage } from "@/components/settings-page";
import { cn } from "@/lib/utils";

export type SettingsSection = "general" | "inboxes";

// The settings screen: the registry's page header over the General / Inboxes
// switch and the section's blocks.
export function SettingsPage(props: {
  active: SettingsSection;
  onOpenGeneral: () => void;
  onOpenInboxes: () => void;
  children: ReactNode;
}) {
  return (
    <RegistrySettingsPage className="w-full max-w-[780px] gap-6">
      <nav aria-label="Settings sections" className="-mb-2 flex gap-5 border-b">
        <SettingsTab active={props.active === "general"} onClick={props.onOpenGeneral}>
          General
        </SettingsTab>
        <SettingsTab active={props.active === "inboxes"} onClick={props.onOpenInboxes}>
          Inboxes
        </SettingsTab>
      </nav>
      <div className="space-y-10">{props.children}</div>
    </RegistrySettingsPage>
  );
}

function SettingsTab(props: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="ghost"
      onClick={props.onClick}
      aria-current={props.active ? "page" : undefined}
      className={cn(
        "relative -mb-px h-auto min-h-11 rounded-none rounded-t-sm px-0 pt-0 pb-2.5 text-[13px] font-normal hover:bg-transparent active:not-aria-[haspopup]:translate-y-0 dark:hover:bg-transparent",
        "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:transition-colors",
        props.active
          ? "font-medium text-foreground after:bg-foreground"
          : "text-muted-foreground after:bg-transparent hover:text-foreground",
      )}
    >
      {props.children}
    </Button>
  );
}

export function SettingsBlock(props: {
  id: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={props.id}>
      <div className="mb-3 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 id={props.id} className="font-heading text-lg font-semibold tracking-tight text-foreground">
            {props.title}
          </h2>
          {props.description && (
            <p className="mt-1 max-w-xl text-[13px] leading-5 text-muted-foreground">
              {props.description}
            </p>
          )}
        </div>
        {props.action && <div className="shrink-0">{props.action}</div>}
      </div>
      {props.children}
    </section>
  );
}

export function SettingsPanel(props: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-background", props.className)}>
      {props.children}
    </div>
  );
}
