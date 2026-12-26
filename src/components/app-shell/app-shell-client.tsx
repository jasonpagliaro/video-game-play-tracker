"use client";

import { BoardLink } from "@/components/dashboard/play-filters";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  ChartNoAxesColumn,
  CheckCircle2,
  CircleSlash,
  Gamepad2,
  House,
  ListOrdered,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ParkingCircle,
  RotateCw,
  Settings,
  TableProperties,
  Upload,
} from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/server/actions/auth-actions";

const SIDEBAR_STATE_KEY = "steam-backlog-sidebar-collapsed";
const SIDEBAR_STATE_EVENT = "steam-backlog-sidebar-state";

const navItems = [
  { href: "/", label: "Home", icon: House },
  { href: "/queue", label: "Queue", icon: ListOrdered },
  { href: "/backlog", label: "Library", icon: TableProperties },
  { href: "/rotation", label: "Rotation", icon: RotateCw },
  { href: "/ongoing", label: "Ongoing & parked", icon: ParkingCircle },
  { href: "/completed", label: "Completed", icon: CheckCircle2 },
  { href: "/dnf", label: "Dropped", icon: CircleSlash },
  { href: "/stats", label: "Stats", icon: ChartNoAxesColumn },
  { href: "/import", label: "Import & sync", icon: Upload },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShellClient({
  children,
  databaseConfigured,
  showSignOut,
  userEmail,
}: {
  children: React.ReactNode;
  databaseConfigured: boolean;
  showSignOut: boolean;
  userEmail: string | null;
}) {
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(subscribeSidebarState, readSidebarState, getSidebarServerState) === "true";

  function toggleCollapsed() {
    window.localStorage.setItem(SIDEBAR_STATE_KEY, String(!collapsed));
    window.dispatchEvent(new Event(SIDEBAR_STATE_EVENT));
  }

  return (
    <TooltipProvider>
      <div className="flex min-h-screen bg-background text-foreground">
        <aside
          className={cn(
            "hidden shrink-0 border-r border-border/70 bg-card/50 transition-[width] duration-200 lg:block",
            collapsed ? "w-16" : "w-56",
          )}
        >
          <div className="sticky top-0 flex h-dvh flex-col overflow-y-auto">
            <div className={cn("flex items-center gap-2 px-4 py-7", collapsed ? "justify-center" : "justify-between")}>
              <BoardLink
                href="/"
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-lg text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  collapsed && "justify-center",
                )}
                aria-label="Steam Backlog dashboard"
              >
                <Gamepad2 className="size-7 shrink-0 text-primary" />
                {!collapsed && <span className="text-lg tracking-tight">Backlog</span>}
              </BoardLink>
              {!collapsed ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0"
                  onClick={toggleCollapsed}
                  aria-label="Collapse sidebar"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            {collapsed ? (
              <div className="px-2 pb-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="w-full"
                      onClick={toggleCollapsed}
                      aria-label="Expand sidebar"
                    >
                      <PanelLeftOpen className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="right">Expand sidebar</TooltipContent>
                </Tooltip>
              </div>
            ) : null}
            <nav className={cn("grid gap-1 px-3", collapsed && "justify-items-center")}>
              {navItems.map((item) => (
                <SidebarNavItem
                  key={item.href}
                  item={item}
                  active={isActiveRoute(pathname, item.href)}
                  collapsed={collapsed}
                />
              ))}
            </nav>
            <div className="mt-auto p-3">
              <Separator className="mb-3" />
              {!collapsed ? (
                <div className="mb-3 truncate text-xs text-muted-foreground">{userEmail ?? "Signed in"}</div>
              ) : null}
              {showSignOut ? (
                <form action={signOutAction}>
                  <Button type="submit" variant="outline" size={collapsed ? "icon-sm" : "sm"} className="w-full">
                    {collapsed ? <span className="text-xs">Out</span> : "Sign out"}
                  </Button>
                </form>
              ) : null}
            </div>
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <MobileTopBar pathname={pathname} showSignOut={showSignOut} userEmail={userEmail} />
          {!databaseConfigured ? (
            <div className="border-b border-amber-500/30 bg-amber-500/10 px-6 py-3 text-sm text-amber-100">
              Database is not configured. Add Supabase values and `DATABASE_URL` to `.env.local`, then run the migration.
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </TooltipProvider>
  );
}

function SidebarNavItem({
  item,
  active,
  collapsed,
}: {
  item: (typeof navItems)[number];
  active: boolean;
  collapsed: boolean;
}) {
  const content = (
    <Button
      asChild
      variant={active ? "secondary" : "ghost"}
      size={collapsed ? "icon" : "default"}
      className={cn("h-10 w-full", collapsed ? "px-0" : "justify-start gap-3 px-3",
        active ? "bg-primary/10 text-primary hover:bg-primary/15" : "text-muted-foreground",
        (item.href === "/ongoing" || item.href === "/stats") && "mt-5")}
    >
      <BoardLink href={item.href} aria-current={active ? "page" : undefined}>
        <item.icon className="h-4 w-4" />
        {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
      </BoardLink>
    </Button>
  );

  if (!collapsed) return content;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{content}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

function MobileTopBar({
  pathname,
  showSignOut,
  userEmail,
}: {
  pathname: string;
  showSignOut: boolean;
  userEmail: string | null;
}) {
  return (
    <div className="border-b border-border/70 bg-card/40 px-3 py-2 lg:hidden">
      <div className="flex items-center justify-between gap-3">
        <Sheet>
          <SheetTrigger asChild>
            <Button type="button" variant="outline" size="icon-sm" aria-label="Open navigation">
              <Menu className="h-4 w-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 gap-0 overflow-y-auto p-0" showCloseButton>
            <SheetHeader className="border-b border-border/70">
              <SheetTitle className="flex items-center gap-2">
                <Gamepad2 className="h-5 w-5 text-primary" />
                Steam Backlog
              </SheetTitle>
              <SheetDescription className="sr-only">Library navigation</SheetDescription>
            </SheetHeader>
            <nav className="grid gap-1 p-2">
              {navItems.map((item) => {
                const active = isActiveRoute(pathname, item.href);
                return (
                  <SheetClose asChild key={item.href}>
                    <BoardLink
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        buttonVariants({ variant: active ? "secondary" : "ghost" }),
                        "h-10 justify-start gap-3",
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </BoardLink>
                  </SheetClose>
                );
              })}
            </nav>
            <div className="mt-auto border-t border-border/70 p-3">
              <div className="mb-3 truncate text-xs text-muted-foreground">{userEmail ?? "Signed in"}</div>
              {showSignOut ? (
                <form action={signOutAction}>
                  <Button type="submit" variant="outline" size="sm" className="w-full">
                    Sign out
                  </Button>
                </form>
              ) : null}
            </div>
          </SheetContent>
        </Sheet>
        <BoardLink href="/" className="min-w-0 truncate font-semibold">
          Backlog
        </BoardLink>
        <Button asChild variant="outline" size="sm">
          <BoardLink href={pathname === "/queue" ? "/" : "/queue"}>{pathname === "/queue" ? "Home" : "Queue"}</BoardLink>
        </Button>
      </div>
    </div>
  );
}

function isActiveRoute(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function subscribeSidebarState(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(SIDEBAR_STATE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(SIDEBAR_STATE_EVENT, onChange);
  };
}

function readSidebarState() {
  return window.localStorage.getItem(SIDEBAR_STATE_KEY) === "true" ? "true" : "false";
}

function getSidebarServerState() {
  return "false";
}
