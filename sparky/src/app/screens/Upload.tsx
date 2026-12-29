import { useEffect, useState, type FormEvent } from "react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "../components/ui.tsx";
import { uploadErrorMessage } from "../load-error.ts";

type Kind = "emporia" | "bill";

interface Accepted {
  file_name: string;
  kind: Kind;
  rows: number;
  detail: string;
  duplicate: boolean;
}

interface Result {
  ok: boolean;
  file_name: string;
  message: string;
}

interface Recent {
  sha256: string;
  kind: Kind;
  file_name: string;
  detail: string;
  received_at: string;
}

const FILE_TYPES = ".csv,.zip,.pdf,.html,.htm";
const KWH_INPUTS = [
  ["kwh", "Total kWh"],
  ["peak_kwh", "Peak kWh"],
  ["off_peak_kwh", "Off-peak kWh"],
  ["general_kwh", "General kWh"],
] as const;
const fieldClass = "min-h-11 rounded-lg border border-input bg-background px-3 text-base";

// Browsers name a picked file with spaces and brackets; the Worker takes letters, digits, dots, dashes and spaces.
const safeName = (name: string): string => name.replace(/[^A-Za-z0-9._ -]/g, "_");

async function sendFile(file: File, kind: Kind, form: HTMLFormElement): Promise<Result> {
  const params = new URLSearchParams({ kind, name: safeName(file.name) });
  if (kind === "emporia") {
    params.set("resolution", new FormData(form).get("resolution")?.toString() ?? "15MIN");
  } else {
    const data = new FormData(form);
    for (const [name] of KWH_INPUTS) {
      const value = data.get(name)?.toString() ?? "";
      if (value !== "") params.set(name, value);
    }
    params.set("start", data.get("start")?.toString() ?? "");
    params.set("end", data.get("end")?.toString() ?? "");
    params.set("amount_cents", String(Math.round(Number(data.get("amount")?.toString() ?? "0") * 100)));
  }
  const response = await fetch(`/api/uploads?${params.toString()}`, {
    method: "POST",
    body: file,
    signal: AbortSignal.timeout(120_000),
  });
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) {
    const accepted = body as Partial<Accepted>;
    const prefix = accepted.duplicate === true ? "Already ingested" : "Ingested";
    return { ok: true, file_name: file.name, message: `${prefix}: ${accepted.detail ?? "done."}` };
  }
  return { ok: false, file_name: file.name, message: uploadErrorMessage(response.status, body) };
}

const RECENT_CONNECTION_PROBLEM = "The ingested files could not be loaded. Check your connection and reload the page.";
const RECENT_NO_DATABASE_PROBLEM = "Uploads are not available yet: the database is not set up.";

export function UploadScreen() {
  const [kind, setKind] = useState<Kind>("emporia");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [recentProblem, setRecentProblem] = useState<string>(RECENT_CONNECTION_PROBLEM);

  const loadRecent = async () => {
    try {
      const response = await fetch("/api/uploads", { signal: AbortSignal.timeout(12_000) });
      if (!response.ok) {
        setRecent(null);
        setRecentProblem(response.status === 503 ? RECENT_NO_DATABASE_PROBLEM : `The ingested files could not be loaded (${response.status}). Reload the page to try again.`);
        return;
      }
      const body = (await response.json()) as { uploads: Recent[] };
      setRecent(body.uploads);
    } catch (error) {
      console.warn("The recent uploads could not be loaded", error);
      setRecent(null);
      setRecentProblem(RECENT_CONNECTION_PROBLEM);
    }
  };

  useEffect(() => {
    void loadRecent();
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem("file");
    const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!file) {
      setResults([{ ok: false, file_name: "", message: "Pick a file first." }]);
      return;
    }
    setBusy(true);
    try {
      const result = await sendFile(file, kind, form);
      setResults((previous) => [result, ...previous]);
      form.reset();
      await loadRecent();
    } catch (error) {
      console.warn("The upload did not reach the Worker", error);
      setResults((previous) => [{ ok: false, file_name: file.name, message: "The upload did not reach sparky. Check the connection and try again." }, ...previous]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold">Add a file</h2>
          <p className="text-sm text-muted-foreground">
            An Emporia export (CSV, or the zip it comes in) adds its readings. A bill (PDF, or a saved HTML summary) adds the bill with the dates, amount and any kWh you type here; nothing is read from the file.
          </p>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">What is it</span>
            <select value={kind} onChange={(event) => setKind(event.target.value as Kind)} className={fieldClass} name="kind">
              <option value="emporia">Emporia export</option>
              <option value="bill">Bill</option>
            </select>
          </label>
          {kind === "emporia" ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">Interval</span>
              <select name="resolution" defaultValue="15MIN" className={fieldClass}>
                <option value="15MIN">15 minutes</option>
                <option value="1H">1 hour</option>
              </select>
            </label>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted-foreground">Period start</span>
                <input name="start" type="date" required className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted-foreground">Period end</span>
                <input name="end" type="date" required className={fieldClass} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted-foreground">Amount due, $</span>
                <input name="amount" type="number" inputMode="decimal" step="0.01" min="0" required className={fieldClass} />
              </label>
              <fieldset className="grid grid-cols-2 gap-3">
                <legend className="mb-1 text-sm text-muted-foreground">Usage on the bill (optional)</legend>
                {KWH_INPUTS.map(([name, label]) => (
                  <label key={name} className="flex min-w-0 flex-col gap-1 text-sm">
                    <span className="text-muted-foreground">{label}</span>
                    <input name={name} type="number" inputMode="decimal" step="0.001" min="0" className={`${fieldClass} w-full`} />
                  </label>
                ))}
              </fieldset>
            </>
          )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">File</span>
            <input name="file" type="file" accept={FILE_TYPES} required className="min-h-11 text-base" />
          </label>
          <button type="submit" disabled={busy} className={cn(buttonVariants(), "min-h-11 px-4")}>
            {busy ? "Uploading…" : "Upload"}
          </button>
        </form>
      </Card>

      {results.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">This visit</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {results.map((result, index) => (
              <li key={`${result.file_name}-${index}`} className={result.ok ? "text-foreground" : "text-destructive"}>
                <span className="font-medium">{result.file_name || "No file"}</span>: {result.message}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Ingested files</h2>
        {recent === null && (
          <p className="text-sm text-muted-foreground">{recentProblem}</p>
        )}
        {recent !== null && recent.length === 0 && <p className="text-sm text-muted-foreground">Nothing uploaded yet.</p>}
        {recent !== null && recent.length > 0 && (
          <ul className="flex flex-col gap-2 text-sm">
            {recent.map((row) => (
              <li key={row.sha256}>
                <span className="font-medium">{row.file_name}</span> · {row.detail}
                <span className="block text-xs text-muted-foreground">{new Date(row.received_at).toLocaleString("en-AU", { timeZone: "Australia/Sydney" })}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
