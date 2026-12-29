import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { SESSION_EXPIRED_MESSAGE } from "../../shared/access-session";
import { sessionExpiredStore } from "../api";

/** App-wide notice shown once an /api request is redirected to Cloudflare Access. */
export function SessionExpiredBanner() {
  const expired = useSyncExternalStore(
    sessionExpiredStore.subscribe,
    sessionExpiredStore.getSnapshot,
  );
  if (!expired) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 border-b bg-destructive px-4 py-2 text-sm text-destructive-foreground"
    >
      <span>{SESSION_EXPIRED_MESSAGE}</span>
      <Button type="button" size="sm" variant="secondary" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}
