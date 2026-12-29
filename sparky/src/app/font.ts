// The font option: IBM Plex Sans (the default) or Aspekta with Azeret Mono. Stored on this
// device under its own key, and applied to <html> as data-font="aspekta". The default sets
// no attribute, so a phone that never opts in gets exactly the page it always had.
// The faces are declared in src/design-system/font-faces.css.

export const FONTS = ["default", "aspekta"] as const;

export type Font = (typeof FONTS)[number];

export const DEFAULT_FONT: Font = "default";

export const FONT_LABELS: Record<Font, string> = {
  default: "IBM Plex Sans",
  aspekta: "Aspekta + Azeret Mono",
};

const KEY = "sparky.font.v1";

const isFont = (value: string): value is Font => (FONTS as readonly string[]).includes(value);

export const parseFont = (raw: string | null | undefined): Font => (raw && isFont(raw) ? raw : DEFAULT_FONT);

export const loadFont = (): Font => {
  try {
    return parseFont(localStorage.getItem(KEY));
  } catch (error) {
    console.warn("Font choice could not be read on this device", error);
    return DEFAULT_FONT;
  }
};

export const saveFont = (font: Font): void => {
  try {
    localStorage.setItem(KEY, font);
  } catch (error) {
    console.warn("Font choice could not be saved on this device", error);
  }
};

type FontRoot = Pick<HTMLElement, "setAttribute" | "removeAttribute">;

export const applyFont = (font: Font, root: FontRoot = document.documentElement): void => {
  if (font === DEFAULT_FONT) root.removeAttribute("data-font");
  else root.setAttribute("data-font", font);
};
