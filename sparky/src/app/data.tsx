import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "cn";
import { StatusStrip } from "@/components/status-strip";
import { buttonVariants } from "@/components/ui/button";
import { withCheckedLines } from "../domain/bill-lines.ts";
import { buildModel, type Model } from "../domain/model.ts";
import { decodeSeed, type SeedFile } from "../domain/seed.ts";
import { dayOf } from "../domain/time.ts";
import { collectPages, combineSeedWithUploads, type IngestedLoad, type IngestedPage } from "./load-data.ts";
import { ingestedFailure, isJsonResponse, loadErrorMessage, nonJsonIngestedFailure, type IngestedFailure } from "./load-error.ts";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "./settings.ts";

interface AppState {
  model: Model;
  /** Epoch seconds. `?now=<ISO time>` pins it, for screenshots and tests. */
  now: number;
  today: number;
  online: boolean;
  settings: Settings;
  setSettings: (next: Settings) => void;
}

export const Context = createContext<AppState | null>(null);

export const useApp = (): AppState => {
  const value = useContext(Context);
  if (!value) throw new Error("useApp outside DataProvider");
  return value;
};

const readNow = (): number => {
  const pinned = new URLSearchParams(location.search).get("now");
  const parsed = pinned ? Date.parse(pinned) : Number.NaN;
  return Number.isFinite(parsed) ? parsed / 1000 : Date.now() / 1000;
};

const useOnline = (): boolean => {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    addEventListener("online", up);
    addEventListener("offline", down);
    return () => {
      removeEventListener("online", up);
      removeEventListener("offline", down);
    };
  }, []);
  return online;
};

const LOAD_TIMEOUT_MS = 12_000;

/** A page refused with a failure the owner should see, rather than a network fault. */
class IngestedRefused extends Error {
  constructor(readonly failure: IngestedFailure) {
    super(failure.kind);
    this.name = "IngestedRefused";
  }
}

const fetchIngestedPage = async (after: string | null): Promise<IngestedPage> => {
  const url = after === null ? "/api/ingested" : `/api/ingested?after=${encodeURIComponent(after)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    throw new IngestedRefused(ingestedFailure(response.status, body));
  }
  if (!isJsonResponse(response.headers.get("content-type"))) {
    throw new IngestedRefused(nonJsonIngestedFailure(location.hostname));
  }
  const body = (await response.json()) as { readings?: IngestedPage["readings"]; bills?: IngestedPage["bills"]; next?: string | null };
  if (body.readings === undefined) throw new Error("Uploaded readings answered without readings.");
  return { readings: body.readings, bills: body.bills ?? [], next: body.next ?? null };
};

/**
 * The readings uploaded through the Worker, read page by page. With no database yet there is nothing to
 * merge and the committed seed stays; any other failure is reported, and the seed still shows.
 */
const loadIngestedReadings = async (): Promise<IngestedLoad> => {
  try {
    const collected = await collectPages(fetchIngestedPage);
    return { kind: "readings", readings: collected.readings, bills: collected.bills };
  } catch (error) {
    if (error instanceof IngestedRefused) {
      if (error.failure.kind === "unavailable") return { kind: "none" };
      console.warn("Uploaded readings are unavailable.", error.failure);
      return { kind: "error", message: error.failure.message };
    }
    console.warn("Uploaded readings could not be loaded.", error);
    return { kind: "error", message: "Uploaded readings could not be loaded. Check your connection and try again." };
  }
};

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; model: Model; notice: string | null };

export function DataProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const online = useOnline();
  const now = useMemo(readNow, []);

  const fetchData = useCallback(async () => {
    setLoad({ status: "loading" });
    try {
      const response = await fetch("/seed/dataset.json", { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
      if (!response.ok) {
        setLoad({ status: "error", message: await loadErrorMessage(response) });
        return;
      }
      const seed = decodeSeed((await response.json()) as SeedFile);
      const { data, notice } = combineSeedWithUploads(seed, await loadIngestedReadings());
      const checked = withCheckedLines(data.bills);
      const uploadNotice = notice === null ? null : `${notice} Your stored data is shown without them.`;
      const notices = [uploadNotice, checked.notice].filter((line): line is string => line !== null);
      setLoad({
        status: "ready",
        model: buildModel({ ...data, bills: checked.bills }),
        notice: notices.length > 0 ? notices.join(" ") : null,
      });
    } catch (error) {
      console.warn("The data could not be loaded", error);
      setLoad({ status: "error", message: "The data could not be loaded. Check your connection and try again." });
    }
  }, []);

  useEffect(() => {
    setSettingsState(loadSettings());
    void fetchData();
  }, [fetchData]);

  const setSettings = useCallback((next: Settings) => {
    setSettingsState(next);
    saveSettings(next);
  }, []);

  if (load.status === "loading") {
    return (
      <>
        <StatusStrip />
        <main className="mx-auto max-w-sm px-6 pb-6 pt-[calc(env(safe-area-inset-top)+max(0.75rem,12px)+1.5rem)] text-muted-foreground">
          Loading…
        </main>
      </>
    );
  }
  if (load.status === "error") {
    return (
      <>
        <StatusStrip />
        <main className="mx-auto max-w-sm px-6 pb-6 pt-[calc(env(safe-area-inset-top)+max(0.75rem,12px)+1.5rem)]">
          <h1 className="text-base font-medium">sparky can't show your usage right now.</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {online ? load.message : "You're offline. sparky needs a connection to load your data."}
          </p>
          <button
            type="button"
            className={cn(buttonVariants(), "mt-4 min-h-11 px-4")}
            // A full reload, so an expired Access session reaches the sign-in page.
            onClick={() => location.reload()}
          >
            Try again
          </button>
        </main>
      </>
    );
  }
  return (
    <Context.Provider value={{ model: load.model, now, today: dayOf(now), online, settings, setSettings }}>
      {load.notice !== null && (
        <p role="alert" className="mx-auto max-w-md px-4 pt-2 text-sm text-amber-700 dark:text-amber-300">
          {load.notice}
        </p>
      )}
      {children}
    </Context.Provider>
  );
}
