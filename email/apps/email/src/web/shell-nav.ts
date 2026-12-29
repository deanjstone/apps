export type ShellSectionId = "inbox" | "archive" | "settings";

// The three top-level sections the app shell lists, in tab-bar order.
export const SECTIONS: { id: ShellSectionId; label: string; href: string }[] = [
  { id: "inbox", label: "Inbox", href: "/inbox" },
  { id: "archive", label: "Archive", href: "/archive" },
  { id: "settings", label: "Settings", href: "/settings/general" },
];

// A path inside this app goes through the router; anything else (another app's
// origin, a mailto link, a protocol-relative URL) stays a plain anchor.
export const isInternalHref = (href: string): boolean => href.startsWith("/") && !href.startsWith("//");
