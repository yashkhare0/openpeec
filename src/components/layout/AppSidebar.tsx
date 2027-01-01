import { startTransition } from "react";
import {
  Activity,
  Building2,
  FileStack,
  FileText,
  Globe2,
  Link2,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  ChartNoAxesCombined,
} from "lucide-react";

import { ModeToggle } from "@/components/ModeToggle";
import { OpenPeecMark } from "@/components/layout/OpenPeecMark";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";

type PageKey =
  | "overview"
  | "entities"
  | "prompts"
  | "providers"
  | "runs"
  | "responses"
  | "sources";

type PageItem = { key: PageKey; label: string; icon: typeof Activity };

const pageItems: PageItem[] = [
  { key: "overview", label: "Overview", icon: Activity },
  { key: "entities", label: "Entities", icon: Building2 },
  { key: "prompts", label: "Prompts", icon: FileText },
  { key: "providers", label: "Providers", icon: Globe2 },
  { key: "runs", label: "Runs", icon: FileStack },
  { key: "responses", label: "Responses", icon: MessageSquareText },
  { key: "sources", label: "Sources", icon: Link2 },
];

const navButtonClassName =
  "h-9 justify-start gap-2.5 rounded-lg px-3 text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-primary/10 data-[active=true]:text-sidebar-primary data-[active=true]:font-semibold group-data-[collapsible=icon]:size-9! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0! group-data-[collapsible=icon]:[&>span]:hidden";

function SidebarCollapseButton() {
  const { state, toggleSidebar, isMobile } = useSidebar();

  if (isMobile) {
    return null;
  }

  const isExpanded = state === "expanded";
  const Icon = isExpanded ? PanelLeftClose : PanelLeftOpen;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={isExpanded ? "Collapse sidebar" : "Expand sidebar"}
      title={isExpanded ? "Collapse sidebar" : "Expand sidebar"}
      className="text-sidebar-foreground/62 hover:bg-sidebar-accent hover:text-sidebar-primary group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:rounded-lg"
      onClick={toggleSidebar}
    >
      <Icon />
    </Button>
  );
}

export function AppSidebar({
  page,
  onPage,
  ...props
}: {
  page: PageKey;
  onPage: (page: PageKey) => void;
} & React.ComponentProps<typeof Sidebar>) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader className="px-3 group-data-[collapsible=icon]:px-1.5">
        <div className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center">
          <SidebarMenu className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                tooltip="Overview"
                aria-label="OpenPeec overview"
                className="hover:bg-sidebar-accent h-10 px-2"
                onClick={() => startTransition(() => onPage("overview"))}
              >
                <OpenPeecMark className="text-sidebar-primary size-7!" />
                <span className="text-base font-semibold tracking-tight">
                  OpenPeec
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <SidebarCollapseButton />
        </div>
      </SidebarHeader>

      <SidebarSeparator className="mx-3" />

      <SidebarContent
        className="px-3 py-2 group-data-[collapsible=icon]:px-1.5"
        data-tour="sidebar-nav"
      >
        <SidebarMenu className="gap-1">
          {import.meta.env.DEV && (
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip="Growth"
                className={navButtonClassName}
              >
                <a href="?page=growth">
                  <ChartNoAxesCombined />
                  <span>Growth</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          {pageItems.map((item) => (
            <SidebarMenuItem key={item.key}>
              <SidebarMenuButton
                isActive={page === item.key}
                onClick={() => startTransition(() => onPage(item.key))}
                tooltip={item.label}
                className={navButtonClassName}
              >
                <item.icon />
                <span>{item.label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarContent>

      <SidebarSeparator className="mx-3" />

      <SidebarFooter className="gap-2 px-3 pt-2 pb-3 group-data-[collapsible=icon]:px-1.5">
        <ModeToggle className={navButtonClassName} />
      </SidebarFooter>
    </Sidebar>
  );
}
