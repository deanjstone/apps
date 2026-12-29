import { useEffect, useState } from "react";

export type Tab = "home" | "history" | "circuits" | "bills" | "settings" | "upload";

export interface Route {
  tab: Tab;
  /** The part after the tab: a circuit id or a bill id. */
  id: string | null;
}

/** The old whole-house link: it opens the History chart, not a circuit. */
const REST_LINK = "rest";

export const parseRoute = (hash: string): Route => {
  const [tab, id] = hash.replace(/^#\/?/, "").split("/");
  if (tab === "circuits" && id === REST_LINK) return { tab: "history", id: null };
  const known: Tab[] = ["home", "history", "circuits", "bills", "settings", "upload"];
  return { tab: known.includes(tab as Tab) ? (tab as Tab) : "home", id: id || null };
};

export const href = (tab: Tab, id?: string): string => `#/${tab}${id ? `/${id}` : ""}`;

export const useRoute = (): Route => {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(location.hash));
      scrollTo(0, 0);
    };
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return route;
};
