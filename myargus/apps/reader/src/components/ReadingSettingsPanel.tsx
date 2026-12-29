import { ALargeSmallIcon, CheckIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from 'cn'
import {
  LINE_SPACINGS,
  READING_FONTS,
  READING_THEMES,
  TEXT_SIZES,
  type LineSpacing,
  type ReadingTheme,
  type ReadingViewSettings,
  type TextSize,
} from '@/lib/reading-view'
import type { Font } from '@/lib/font-preference'

const THEME_LABELS: Record<ReadingTheme, string> = {
  light: 'Light',
  sepia: 'Sepia',
  dark: 'Dark',
  night: 'Night',
}

// The article colours each reading theme paints (see article-prose.css), drawn
// as the swatch for its option.
const THEME_SWATCHES: Record<ReadingTheme, string> = {
  light: '#ffffff',
  sepia: '#f6efdd',
  dark: '#24211e',
  night: '#000000',
}

const FONT_LABELS: Record<Font, string> = {
  default: 'Default',
  aspekta: 'Aspekta + Azeret Mono',
}

const TEXT_SIZE_LABELS: Record<TextSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  'x-large': 'Extra large',
}

const LINE_SPACING_LABELS: Record<LineSpacing, string> = {
  compact: 'Compact',
  normal: 'Normal',
  relaxed: 'Relaxed',
}

type Props = {
  settings: ReadingViewSettings
  onSettingsChange: (next: ReadingViewSettings) => void
}

function OptionGroup({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: readonly { value: string; label: string; swatch?: string }[]
  onChange: (next: string) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <ToggleGroup
        aria-label={label}
        variant="outline"
        spacing={0}
        value={[value]}
        onValueChange={(next) => {
          const chosen = next[0]
          if (chosen && chosen !== value) onChange(chosen)
        }}
        className="w-full"
      >
        {options.map((option) => (
          <ToggleGroupItem key={option.value} value={option.value} className="min-h-11 flex-1 gap-1.5">
            {option.swatch ? (
              <span
                aria-hidden="true"
                className="size-4 shrink-0 rounded-full border border-border"
                style={{ backgroundColor: option.swatch }}
              />
            ) : null}
            {option.label}
            {option.value === value ? <CheckIcon aria-hidden="true" className="text-primary-text" /> : null}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

// The reading-view choices, opened from the article. A bottom sheet on a phone
// leaves the article visible above it, so each change applies live.
export default function ReadingSettingsPanel({ settings, onSettingsChange }: Props) {
  const trigger = (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Reading settings"
      className={cn('size-11 text-muted-foreground')}
    >
      <ALargeSmallIcon aria-hidden="true" />
    </Button>
  )

  return (
    <Sheet>
      <SheetTrigger render={trigger} />
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-xl">
        <SheetHeader>
          <SheetTitle>Reading settings</SheetTitle>
          <SheetDescription>Font, text size, line spacing and theme for this article. Saved on this device.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-5 overflow-y-auto px-4 pb-4">
          <OptionGroup
            label="Reading theme"
            value={settings.theme}
            options={READING_THEMES.map((theme) => ({ value: theme, label: THEME_LABELS[theme], swatch: THEME_SWATCHES[theme] }))}
            onChange={(theme) => onSettingsChange({ ...settings, theme: theme as ReadingTheme })}
          />
          <OptionGroup
            label="Font"
            value={settings.font}
            options={READING_FONTS.map((font) => ({ value: font, label: FONT_LABELS[font] }))}
            onChange={(font) => onSettingsChange({ ...settings, font: font as Font })}
          />
          <OptionGroup
            label="Text size"
            value={settings.textSize}
            options={TEXT_SIZES.map((textSize) => ({ value: textSize, label: TEXT_SIZE_LABELS[textSize] }))}
            onChange={(textSize) => onSettingsChange({ ...settings, textSize: textSize as TextSize })}
          />
          <OptionGroup
            label="Line spacing"
            value={settings.lineSpacing}
            options={LINE_SPACINGS.map((lineSpacing) => ({ value: lineSpacing, label: LINE_SPACING_LABELS[lineSpacing] }))}
            onChange={(lineSpacing) => onSettingsChange({ ...settings, lineSpacing: lineSpacing as LineSpacing })}
          />
        </div>
      </SheetContent>
    </Sheet>
  )
}
