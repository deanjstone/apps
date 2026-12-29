import { useState } from "react";
import { Card } from "../components/ui.tsx";
import { buttonVariants } from "@/components/ui/button";
import { useApp } from "../data.tsx";
import { href } from "../router.ts";
import { applyFont, FONTS, FONT_LABELS, loadFont, saveFont, type Font } from "../font.ts";
import { DEFAULT_SETTINGS, STALE_CHOICES } from "../settings.ts";
import { sortCircuitsByLabel } from "../circuit-order.ts";

const hoursText = (hours: number): string => (hours >= 48 ? `${hours / 24} days` : `${hours} hours`);

export function SettingsScreen() {
  const { settings, setSettings } = useApp();
  const [font, setFont] = useState<Font>(loadFont);
  const [circuitOrder] = useState(() => sortCircuitsByLabel(["c1", "c2", "c3"] as const, settings.labels));

  const chooseFont = (next: Font) => {
    setFont(next);
    saveFont(next);
    applyFont(next);
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Data</h2>
        <p className="text-sm text-muted-foreground">Add an Emporia export or a bill from this phone.</p>
        <a href={href("upload")} className={buttonVariants({ variant: "secondary" }) + " min-h-11 justify-center"}>
          Add data
        </a>
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Font</h2>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Typeface for the whole app</span>
          <select
            value={font}
            onChange={(event) => chooseFont(event.target.value as Font)}
            className="min-h-11 rounded-lg border border-input bg-background px-3 text-base"
          >
            {FONTS.map((option) => (
              <option key={option} value={option}>
                {FONT_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
      </Card>

      <Card className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold">Circuit names</h2>
          <p className="text-sm text-muted-foreground">Name each circuit for what it runs. The names show everywhere in sparky.</p>
        </div>
        {circuitOrder.map((id) => (
          <label key={id} className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">{DEFAULT_SETTINGS.labels[id]}</span>
            <input
              type="text"
              value={settings.labels[id]}
              maxLength={24}
              placeholder={DEFAULT_SETTINGS.labels[id]}
              onChange={(event) => setSettings({ ...settings, labels: { ...settings.labels, [id]: event.target.value } })}
              className="min-h-11 rounded-lg border border-input bg-background px-3 text-base"
            />
          </label>
        ))}
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Old data warning</h2>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Turn “Monitor data to” amber when the newest reading is older than</span>
          <select
            value={settings.staleHours}
            onChange={(event) => setSettings({ ...settings, staleHours: Number(event.target.value) })}
            className="min-h-11 rounded-lg border border-input bg-background px-3 text-base"
          >
            {STALE_CHOICES.map((hours) => (
              <option key={hours} value={hours}>
                {hoursText(hours)}
              </option>
            ))}
          </select>
        </label>
      </Card>

      <p className="text-xs text-muted-foreground">These settings are saved on this phone.</p>
    </div>
  );
}
