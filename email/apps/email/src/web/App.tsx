import { useDeferredValue, useEffect, useRef, type ReactNode } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import {
  accessSetupError,
  fetchLabels,
  fetchMailboxes,
  fetchThreads,
  searchThreads,
  THREAD_PAGE_SIZE,
  type ThreadCursor,
} from "./api";
import { AccessSetup } from "./components/AccessSetup";
import { AgentSettings } from "./components/AgentSettings";
import { GeneralSettings } from "./components/GeneralSettings";
import { ComposeEmailProvider, useCompose } from "./components/ComposeEmail";
import { SessionExpiredBanner } from "./components/SessionExpiredBanner";
import { ThreadList, type ThreadFilter, type ThreadScope } from "./components/ThreadList";
import { ThreadView } from "./components/ThreadView";
import { useMediaQuery } from "./use-media-query";
import { useUnreadIndicator } from "./use-unread-indicator";
import { APPS } from "./apps";
import { renderRouterLink } from "./render-link";
import { SECTIONS, type ShellSectionId } from "./shell-nav";
import { ArchiveIcon, InboxIcon, SettingsIcon, SquarePen } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyPage } from "@/components/empty-page";
import { Button } from "@/components/ui/button";
import { useThemePreference } from "@/hooks/use-theme-preference";
import { themeCookieDomain } from "@/lib/theme-domain";

type WorkspaceView = ShellSectionId;
type SettingsSection = "general" | "inboxes";

const SECTION_ICONS: Record<ShellSectionId, ReactNode> = {
  inbox: <InboxIcon />,
  archive: <ArchiveIcon />,
  settings: <SettingsIcon />,
};

const SHELL_SECTIONS = SECTIONS.map((section) => ({ ...section, icon: SECTION_ICONS[section.id] }));

// The mail panes scroll inside themselves, so the workspace takes the room the shell's header zone and
// (on a phone) tab bar leave: the shell publishes it as --shell-workspace. The page's own spacing comes
// off it. Below lg that is main's top padding (0.5rem) and the 2.25rem by which its bottom padding
// (6rem plus the tab bar's offset) exceeds the tab bar; from lg, top and bottom padding (2rem). Below lg
// the panes also run full-bleed, past main's side padding, with the border only above and below.
const MAIL_WORKSPACE =
  "flex overflow-hidden border-y bg-background max-lg:-mr-(--edge-x-end) lg:rounded-xl lg:border";
const MAIL_WORKSPACE_HEIGHT =
  "min-h-[28rem] h-[calc(var(--shell-workspace)-2.75rem)] lg:h-[calc(var(--shell-workspace)-2rem)]";
// A phone with a thread open runs the shell in focus mode: no header, no tab bar, so the thread's own
// 64px header is the only one. Main then starts at max(1rem, top inset); 0.5rem more keeps the pane
// below the status bar fill.
const MAIL_FOCUS_HEIGHT = "mt-2 h-[calc(var(--shell-workspace)-max(1rem,var(--safe-t))-0.5rem)]";
// A landscape phone has no bottom bar and a header that scrolls away, so the pane fills the screen
// once it is scrolled into view. Main's left padding already clears the rail, so no negative margin
// there, and the pane gets the left border it would otherwise lack.
const MAIL_RAIL_HEIGHT = "h-[calc(100dvh-var(--edge-b)-0.5rem)] border-l";
const PHONE_QUERY = "(max-width: 767px)";
const RAIL_QUERY = "(orientation: landscape) and (max-height: 500px)";

export function App() {
  return (
    <ComposeEmailProvider>
    <SessionExpiredBanner />
    <Routes>
      <Route path="/" element={<Navigate to="/inbox" replace />} />
      <Route path="/inbox" element={<Workspace view="inbox" />} />
      <Route path="/inbox/:threadId" element={<Workspace view="inbox" />} />
      <Route path="/archive" element={<Workspace view="archive" />} />
      <Route path="/archive/:threadId" element={<Workspace view="archive" />} />
      <Route path="/mailboxes/:mailboxId" element={<Workspace view="inbox" mailboxScoped />} />
      <Route
        path="/mailboxes/:mailboxId/threads/:threadId"
        element={<Workspace view="inbox" mailboxScoped />}
      />
      <Route path="/settings" element={<Navigate to="/settings/general" replace />} />
      <Route
        path="/settings/general"
        element={<Workspace view="settings" settingsSection="general" />}
      />
      <Route
        path="/settings/inboxes"
        element={<Workspace view="settings" settingsSection="inboxes" />}
      />
      <Route
        path="/settings/inboxes/:mailboxId"
        element={<Workspace view="settings" settingsSection="inboxes" />}
      />
      <Route path="*" element={<Navigate to="/inbox" replace />} />
    </Routes>
    </ComposeEmailProvider>
  );
}

function Workspace(props: {
  view: WorkspaceView;
  mailboxScoped?: boolean;
  settingsSection?: SettingsSection;
}) {
  const navigate = useNavigate();
  const openCompose = useCompose();
  const location = useLocation();
  const params = useParams<{ mailboxId?: string; threadId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const autoSelectedScope = useRef<string | null>(null);
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isRail = useMediaQuery(RAIL_QUERY);
  const { preference, setTheme, setMode } = useThemePreference({
    cookieDomain: themeCookieDomain(window.location.hostname),
  });

  const routeMailboxId = parseId(params.mailboxId);
  const selectedMailbox =
    props.mailboxScoped ||
    (props.view === "settings" && props.settingsSection === "inboxes")
      ? routeMailboxId
      : null;
  const selectedThread = parseId(params.threadId);
  const search = searchParams.get("q") ?? "";
  const filter = parseFilter(searchParams.get("filter"));
  const activeLabel = parseId(searchParams.get("label") ?? undefined);
  const deferredSearch = useDeferredValue(search.trim());
  const isArchive = props.view === "archive";
  const isMailView = props.view !== "settings";
  const focusThread = isMailView && isPhone && selectedThread !== null;
  const autoSelected = (location.state as { autoSelected?: boolean } | null)?.autoSelected === true;

  const mailboxes = useQuery({
    queryKey: ["mailboxes"],
    queryFn: fetchMailboxes,
    retry: (failureCount, error) => !accessSetupError(error) && failureCount < 3,
    refetchIntervalInBackground: true,
  });
  useUnreadIndicator(
    accessSetupError(mailboxes.error)
      ? 0
      : mailboxes.data?.reduce((sum, mailbox) => sum + mailbox.unread_count, 0),
  );
  const labels = useQuery({ queryKey: ["labels"], queryFn: () => fetchLabels() });
  const threadQuery = {
    mailboxId: selectedMailbox,
    labelId: activeLabel,
    unread: filter === "unread",
  };
  const threads = useInfiniteQuery({
    queryKey: ["threads", props.view, selectedMailbox, deferredSearch, activeLabel, filter],
    queryFn: ({ pageParam }) =>
      deferredSearch
        ? searchThreads(deferredSearch, threadQuery)
        : fetchThreads({ ...threadQuery, status: isArchive ? "archived" : "open" }, pageParam),
    initialPageParam: null as ThreadCursor | null,
    getNextPageParam: (lastPage) => {
      const last = lastPage.at(-1);
      return deferredSearch || !last || lastPage.length < THREAD_PAGE_SIZE
        ? undefined
        : { at: last.last_message_at, id: last.id };
    },
    placeholderData: keepPreviousData,
    enabled: isMailView,
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) =>
        page.some(
          (thread) =>
            thread.draft_run_status === "queued" || thread.draft_run_status === "generating",
        ),
      )
        ? 3_000
        : 30_000,
  });
  const threadRows = threads.data?.pages.flat() ?? [];

  const listPath = isArchive
    ? "/archive"
    : selectedMailbox === null
      ? "/inbox"
      : `/mailboxes/${selectedMailbox}`;

  useEffect(() => {
    if (selectedThread !== null) autoSelectedScope.current = listPath;
  }, [listPath, selectedThread]);

  useEffect(() => {
    if (
      isMailView &&
      selectedThread === null &&
      autoSelectedScope.current !== listPath &&
      threadRows.length &&
      !threads.isPlaceholderData &&
      window.matchMedia("(min-width: 768px)").matches
    ) {
      autoSelectedScope.current = listPath;
      void navigate(
        { pathname: `${threadListBase(listPath)}/${threadRows[0].id}`, search: location.search },
        { replace: true, state: { autoSelected: true } },
      );
    }
  }, [
    isMailView,
    listPath,
    location.search,
    navigate,
    selectedThread,
    threadRows,
    threads.isPlaceholderData,
  ]);

  useEffect(() => {
    if (
      props.view !== "settings" ||
      props.settingsSection !== "inboxes" ||
      selectedMailbox !== null ||
      !mailboxes.data?.length
    ) return;
    const defaultMailbox =
      mailboxes.data.find((mailbox) => mailbox.agent_mode !== "off") ?? mailboxes.data[0];
    void navigate(`/settings/inboxes/${defaultMailbox.id}`, { replace: true });
  }, [mailboxes.data, navigate, props.settingsSection, props.view, selectedMailbox]);

  const selectMailbox = (id: number | null) => {
    void navigate(id === null ? "/inbox" : `/mailboxes/${id}`);
  };

  const selectScope = (scope: ThreadScope) => {
    if (scope === "archive") void navigate("/archive");
    else selectMailbox(scope === "all" ? null : scope);
  };

  const openInboxSettings = () => {
    const mailboxId =
      selectedMailbox ??
      mailboxes.data?.find((mailbox) => mailbox.agent_mode !== "off")?.id ??
      mailboxes.data?.[0]?.id;
    void navigate(mailboxId ? `/settings/inboxes/${mailboxId}` : "/settings/inboxes");
  };

  const updateQuery = (key: "q" | "filter" | "label", value: string, defaultValue = "") => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (!value || value === defaultValue) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };

  const selectedMailboxName = isArchive
    ? "Archive"
    : selectedMailbox === null
      ? "All inboxes"
      : (mailboxes.data?.find((mailbox) => mailbox.id === selectedMailbox)?.address ??
        "Inbox");
  const scopeUnread = (mailboxes.data ?? [])
    .filter((mailbox) => selectedMailbox === null || mailbox.id === selectedMailbox)
    .reduce((sum, mailbox) => sum + mailbox.unread_count, 0);
  const inboxIsEmpty =
    props.view === "inbox" &&
    selectedThread === null &&
    !threads.isLoading &&
    !threads.isError &&
    !threads.isPlaceholderData &&
    deferredSearch === "" &&
    filter === "all" &&
    activeLabel === null &&
    threadRows.length === 0;

  const setupError = accessSetupError(mailboxes.error);
  if (setupError) {
    return (
      <AccessSetup
        error={setupError}
        onRetry={() => window.location.reload()}
        retrying={mailboxes.isFetching}
      />
    );
  }

  const settingsPane =
    props.settingsSection === "general" ? (
      <GeneralSettings
        preference={preference}
        onThemeChange={setTheme}
        onModeChange={setMode}
        onOpenInboxes={openInboxSettings}
      />
    ) : (
      <AgentSettings
        mailboxes={mailboxes.data ?? []}
        mailboxId={selectedMailbox}
        onSelectMailbox={(id) => navigate(`/settings/inboxes/${id}`)}
        onMailboxDeleted={(nextMailboxId) =>
          navigate(
            nextMailboxId === null ? "/settings/inboxes" : `/settings/inboxes/${nextMailboxId}`,
            { replace: true },
          )
        }
        onOpenGeneral={() => navigate("/settings/general")}
      />
    );

  return (
    <AppShell
      appName="Argus Email"
      sections={SHELL_SECTIONS}
      activeSectionId={props.view}
      apps={APPS}
      currentAppId="mail"
      mode={preference.mode}
      onModeChange={setMode}
      renderLink={renderRouterLink}
      chrome={focusThread ? "none" : "full"}
      headerActions={
        <Button
          type="button"
          variant="outline"
          className={`min-h-11 ${isMailView ? "max-md:hidden" : ""}`}
          onClick={() => openCompose(selectedMailbox)}
        >
          <SquarePen aria-hidden="true" />
          Compose
        </Button>
      }
    >
      {props.view === "settings" ? (
        settingsPane
      ) : (
        <div
          className={`${MAIL_WORKSPACE} ${
            focusThread
              ? `${MAIL_FOCUS_HEIGHT} max-lg:-ml-(--edge-x)`
              : isRail
                ? MAIL_RAIL_HEIGHT
                : `${MAIL_WORKSPACE_HEIGHT} max-lg:-ml-(--edge-x)`
          }`}
        >
          <ThreadList
            mailboxes={mailboxes.data ?? []}
            threads={threadRows}
            labels={labels.data ?? []}
            title={selectedMailboxName}
            selected={selectedThread}
            selectedMailbox={selectedMailbox}
            scope={isArchive ? "archive" : (selectedMailbox ?? "all")}
            archive={isArchive}
            unreadCount={!isArchive && !deferredSearch && activeLabel === null ? scopeUnread : null}
            showMailboxChip={selectedMailbox === null}
            search={search}
            filter={filter}
            activeLabel={activeLabel}
            loading={threads.isLoading}
            fetching={threads.isFetching && !threads.isFetchingNextPage}
            hasMore={threads.hasNextPage}
            loadingMore={threads.isFetchingNextPage}
            onLoadMore={() => threads.fetchNextPage()}
            error={threads.isError}
            detailsOpen={selectedThread !== null}
            emptyInbox={inboxIsEmpty}
            onSearch={(query) => updateQuery("q", query)}
            onFilter={(nextFilter) => updateQuery("filter", nextFilter, "all")}
            onSelectLabel={(id) => updateQuery("label", id === null ? "" : String(id))}
            onSelectScope={selectScope}
            onOpenMailboxSettings={(id) => navigate(`/settings/inboxes/${id}`)}
            onSelect={(id) =>
              navigate({ pathname: `${threadListBase(listPath)}/${id}`, search: location.search })
            }
            onMarkedUnread={(ids) => {
              if (selectedThread !== null && ids.includes(selectedThread)) {
                void navigate({ pathname: listPath, search: location.search });
              }
            }}
          />
          <div
            className={`min-w-0 flex-1 overflow-hidden ${selectedThread === null ? "hidden md:block" : "block"}`}
          >
            {selectedThread !== null ? (
              <ThreadView
                key={selectedThread}
                threadId={selectedThread}
                deferMarkRead={autoSelected}
                onBack={() => navigate({ pathname: listPath, search: location.search })}
                onMoved={() => navigate({ pathname: listPath, search: location.search })}
              />
            ) : (
              <EmptyReadingPane empty={inboxIsEmpty} />
            )}
          </div>
        </div>
      )}
      {isMailView && !focusThread ? (
        // A phone's Compose: above the tab bar (3.75rem and its offset), clear of the display curve on the
        // right. From md the thread sits beside the list and this corner is its reply box, so the header
        // carries Compose instead.
        <Button
          type="button"
          size="icon-lg"
          aria-label="Compose"
          className="fixed right-[max(var(--corner-clear),var(--safe-r))] bottom-[calc(var(--edge-b)+4.5rem)] z-30 size-14 rounded-full shadow-lg md:hidden [@media(orientation:landscape)_and_(max-height:500px)]:bottom-[calc(var(--edge-b)+0.75rem)]"
          onClick={() => openCompose(selectedMailbox)}
        >
          <SquarePen aria-hidden="true" className="size-6" />
        </Button>
      ) : null}
    </AppShell>
  );
}

function EmptyReadingPane(props: { empty: boolean }) {
  return (
    <EmptyPage
      className="h-full min-h-0 bg-muted/40"
      icon={<InboxIcon />}
      title={props.empty ? "Nothing here yet" : "No conversation selected"}
      description={
        props.empty ? (
          "New email sent to your inboxes will appear in the list."
        ) : (
          <>
            Choose one from the list, or press{" "}
            <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border bg-background px-1 align-[1px] font-sans text-[11px] font-medium">
              /
            </kbd>{" "}
            to search.
          </>
        )
      }
    />
  );
}

function parseId(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseFilter(value: string | null): ThreadFilter {
  return value === "unread" ? value : "all";
}

function threadListBase(listPath: string): string {
  return listPath.startsWith("/mailboxes/") ? `${listPath}/threads` : listPath;
}
