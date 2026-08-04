import { MessageSquare, X } from "lucide-react";

import { useRecentThreadsSidebar } from "@/features/sidebar/ui/useRecentThreadsSidebar";
import type { SearchHit } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/shared/ui/sidebar";

const ROW_ACTION_VISIBILITY_CLASS =
  "group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 md:opacity-0";

/**
 * Sidebar list of threads the viewer has recently opened, so a thread
 * lost behind other conversations can be found again without hunting
 * through the channel it originated in. Self-contained: reads the
 * recent-threads store directly and reuses the existing search-hit
 * navigation path to reopen a panel.
 */
export function RecentThreadsSection({
  currentPubkey,
  onOpenSearchResult,
}: {
  currentPubkey: string | undefined;
  onOpenSearchResult: (hit: SearchHit) => void;
}) {
  const { recentThreads, onOpenThread, onRemoveThread } =
    useRecentThreadsSidebar(currentPubkey, onOpenSearchResult);

  if (recentThreads.length === 0) return null;

  return (
    <SidebarGroup className="group/sidebar-section select-none">
      <SidebarGroupLabel>Active Threads</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu data-testid="recent-threads-list">
          {recentThreads.map((thread) => (
            <SidebarMenuItem className="group/menu-item" key={thread.rootId}>
              <SidebarMenuButton
                className="group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground"
                data-testid={`recent-thread-${thread.rootId}`}
                onClick={() => onOpenThread(thread)}
                tooltip={thread.preview || thread.channelName}
                type="button"
              >
                <MessageSquare className="h-4 w-4 shrink-0" />
                <span
                  className="min-w-0 flex-1 truncate"
                  data-sidebar-row-label
                >
                  <span className="font-medium">#{thread.channelName}</span>
                  {thread.preview ? (
                    <span className="text-sidebar-foreground/60">
                      {" — "}
                      {thread.preview}
                    </span>
                  ) : null}
                </span>
              </SidebarMenuButton>
              <RemoveThreadButton onRemove={() => onRemoveThread(thread)} />
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function RemoveThreadButton({ onRemove }: { onRemove: () => void }) {
  return (
    <button
      aria-label="Remove from active threads"
      className={cn(
        "absolute right-1 top-1/2 z-10 flex size-6 -translate-y-1/2 items-center justify-center p-1 text-sidebar-foreground/45 transition-colors hover:text-sidebar-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:hidden [&>svg]:size-4 [&>svg]:shrink-0",
        ROW_ACTION_VISIBILITY_CLASS,
      )}
      onClick={(event) => {
        event.stopPropagation();
        onRemove();
      }}
      type="button"
    >
      <X />
    </button>
  );
}
