import { cn } from "cn";
import { ChartColumnIcon, GitBranchIcon, HouseIcon, ReceiptTextIcon, SettingsIcon } from "lucide-react";
import { AppShell, type ShellSection } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { DataProvider, useApp } from "./data.tsx";
import { href, useRoute, type Tab } from "./router.ts";
import { Bills } from "./screens/Bills.tsx";
import { Circuits } from "./screens/Circuits.tsx";
import { History } from "./screens/History.tsx";
import { Home } from "./screens/Home.tsx";
import { SettingsScreen } from "./screens/Settings.tsx";
import { UploadScreen } from "./screens/Upload.tsx";

const SECTIONS: ShellSection[] = [
  { id: "home", label: "Home", href: href("home"), icon: <HouseIcon aria-hidden="true" /> },
  { id: "history", label: "History", href: href("history"), icon: <ChartColumnIcon aria-hidden="true" /> },
  { id: "circuits", label: "Circuits", href: href("circuits"), icon: <GitBranchIcon aria-hidden="true" /> },
  { id: "bills", label: "Bills", href: href("bills"), icon: <ReceiptTextIcon aria-hidden="true" /> },
];

const TITLES: Record<Tab, string> = {
  home: "This bill period",
  history: "History",
  circuits: "Circuits",
  bills: "Bills",
  settings: "Settings",
  upload: "Add data",
};

function Shell() {
  const route = useRoute();
  const { online } = useApp();

  return (
    <AppShell
      appName="sparky"
      pageTitle={TITLES[route.tab]}
      sections={SECTIONS}
      activeSectionId={route.tab === "settings" ? undefined : route.tab}
      banner={
        online ? undefined : (
          <p role="status" className="text-center text-xs font-semibold text-warning">
            Offline · saved data
          </p>
        )
      }
      headerActions={
        <a
          href={href("settings")}
          aria-label="Settings"
          aria-current={route.tab === "settings" ? "page" : undefined}
          className={cn(
            buttonVariants({ variant: route.tab === "settings" ? "secondary" : "ghost", size: "icon" }),
            "min-h-11 min-w-11 shrink-0 rounded-full text-muted-foreground group-data-[pointer]/shell:focus-visible:ring-0!",
            route.tab === "settings" && "text-foreground",
          )}
        >
          <SettingsIcon aria-hidden="true" className="size-5" />
        </a>
      }
    >
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col">
        <PageHeader title={TITLES[route.tab]} hideOnPhone className="mb-4 max-sm:hidden" />
        {route.tab === "home" && <Home />}
        {route.tab === "history" && <History />}
        {route.tab === "circuits" && <Circuits circuit={route.id} />}
        {route.tab === "bills" && <Bills billId={route.id} />}
        {route.tab === "settings" && <SettingsScreen />}
        {route.tab === "upload" && <UploadScreen />}
      </div>
    </AppShell>
  );
}

export function App() {
  return (
    <DataProvider>
      <Shell />
    </DataProvider>
  );
}
