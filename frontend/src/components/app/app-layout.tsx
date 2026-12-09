import * as React from "react"
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowLeftIcon,
  BuildingsIcon,
  ChartBarIcon,
  ClockCounterClockwiseIcon,
  ChartLineUpIcon,
  ClipboardTextIcon,
  FileTextIcon,
  FolderIcon,
  HouseIcon,
  ListChecksIcon,
  MoonIcon,
  PencilLineIcon,
  QuestionIcon,
  SignOutIcon,
  SunIcon,
  UploadSimpleIcon,
  UserGearIcon,
  UserListIcon,
  UsersIcon,
} from "@phosphor-icons/react"

import { Loading } from "@/components/app/shared"
import { Button } from "@/components/ui/button"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { useSidebar } from "@/components/ui/sidebar-context"
import { useTheme } from "@/components/theme-context"
import { useAuth } from "@/context/useAuth"
import { useCan } from "@/hooks/use-can"
import { ROLES, type Permission } from "@/lib/roles"
import api from "@/services/api"

type NavItem = {
  to: string
  label: string
  icon: React.ComponentType
  /** Shows a count badge (e.g. tests waiting to be marked). */
  badge?: "pendingMarking"
  /** Hidden (and blocked) unless the user's role has this permission. */
  perm?: Permission
}

type NavGroup = { label: string; items: NavItem[] }

const navigation: NavGroup[] = [
  {
    label: "Overview",
    items: [{ to: "/admin", label: "Dashboard", icon: HouseIcon }],
  },
  {
    label: "Assessments",
    items: [
      { to: "/admin/tests", label: "Tests", icon: FileTextIcon },
      { to: "/admin/marking", label: "Marking", icon: PencilLineIcon, badge: "pendingMarking" },
      { to: "/admin/results", label: "Results", icon: ChartBarIcon },
      { to: "/admin/reports", label: "Reports", icon: ChartLineUpIcon },
    ],
  },
  {
    label: "Question bank",
    items: [
      { to: "/admin/questions", label: "Questions", icon: QuestionIcon },
      { to: "/admin/questions/bulk-upload", label: "Bulk upload", icon: UploadSimpleIcon, perm: "manage" },
      { to: "/admin/categories", label: "Categories", icon: FolderIcon },
      { to: "/admin/profiles", label: "Test profiles", icon: ListChecksIcon },
    ],
  },
  {
    label: "People",
    items: [
      { to: "/admin/candidates", label: "People", icon: UsersIcon },
      { to: "/admin/candidates/bulk-update", label: "Bulk add / update", icon: UserListIcon, perm: "manage" },
      { to: "/admin/settings/lists", label: "Departments & designations", icon: BuildingsIcon, perm: "manage" },
    ],
  },
  {
    label: "Admin",
    items: [
      { to: "/admin/users", label: "Users", icon: UserGearIcon, perm: "admin" },
      { to: "/admin/audit-log", label: "Audit log", icon: ClockCounterClockwiseIcon, perm: "admin" },
    ],
  },
]

const allItems = navigation.flatMap((group) => group.items)

function isActiveLink(item: NavItem, pathname: string): boolean {
  if (item.to === "/admin") return pathname === "/admin"
  if (pathname === item.to) return true
  // /admin/questions/bulk-upload is its own item, not part of /admin/questions
  return (
    pathname.startsWith(item.to + "/") &&
    !allItems.some((other) => other.to.startsWith(item.to + "/") && pathname.startsWith(other.to))
  )
}

function currentItem(pathname: string): NavItem | undefined {
  return allItems.find((item) => isActiveLink(item, pathname))
}

type DashboardStats = { pending_marking: number }

export default function AppLayout() {
  const { isAuthenticated } = useAuth()
  const location = useLocation()

  if (!isAuthenticated) {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />
  }

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <TopBar />
        <main className="min-w-0 flex-1 px-4 py-4 md:px-6 md:py-6">
          {/* Pages load on demand: keep the shell and show a spinner while one loads */}
          <RouteGuard />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}

/** Blocks opening a section the user's role can't use (the API refuses it anyway). */
function RouteGuard() {
  const location = useLocation()
  const can = useCan()
  const item = currentItem(location.pathname)
  const needs = item?.perm ?? requiredFor(location.pathname)

  if (needs && !can(needs)) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-lg font-semibold">No access</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your role doesn't include this. Ask an administrator if you need it.</p>
      </div>
    )
  }
  return (
    <React.Suspense fallback={<Loading />}>
      <Outlet />
    </React.Suspense>
  )
}

/** Pages that change data, which aren't sidebar items themselves. */
function requiredFor(pathname: string): Permission | undefined {
  if (/\/(new|edit)$/.test(pathname) || pathname.endsWith('/bulk-upload')) return "manage"
  if (/^\/admin\/marking\/\d+/.test(pathname)) return "mark"
  return undefined
}

function AppSidebar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()
  const location = useLocation()
  const can = useCan()
  const groups = navigation
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.perm || can(item.perm)) }))
    .filter((group) => group.items.length > 0)

  // Shares the dashboard's cache entry, so the badge and dashboard stay in step.
  const { data: stats } = useQuery({
    queryKey: ["dashboard-stats"],
    queryFn: async () => (await api.get<DashboardStats>("/dashboard/stats")).data,
    refetchInterval: 60_000,
  })

  const badgeValue = (item: NavItem) =>
    item.badge === "pendingMarking" && stats?.pending_marking ? stats.pending_marking : null

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        {/* Open: logo's left edge lines up with the menu icons (as in ifrs16). Collapsed: menu buttons
            become 32px boxes at the sidebar padding, so the logo becomes the same box to stay centred. */}
        <div className="flex items-center gap-2 px-2 py-1.5 group-data-[collapsible=icon]:px-0">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground group-data-[collapsible=icon]:size-8">
            <ClipboardTextIcon className="size-4" weight="bold" />
          </div>
          <div className="flex flex-col leading-tight group-data-[collapsible=icon]:hidden">
            <span className="text-sm font-semibold">Test Portal</span>
            <span className="text-[0.65rem] text-muted-foreground">Candidate assessments</span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const badge = badgeValue(item)
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        isActive={isActiveLink(item, location.pathname)}
                        tooltip={item.label}
                        render={<NavLink to={item.to} end onClick={() => setOpenMobile(false)} />}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                      {badge !== null && <SidebarMenuBadge>{badge}</SidebarMenuBadge>}
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <div className="min-w-0 px-2 py-1 group-data-[collapsible=icon]:hidden">
          <div className="truncate text-xs font-medium">{user?.name}</div>
          <div className="truncate text-[0.65rem] text-muted-foreground">{ROLES.find((r) => r.value === user?.role)?.label ?? "—"}</div>
          <div className="truncate text-[0.65rem] text-muted-foreground">{user?.email}</div>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Sign out"
              onClick={async () => {
                await logout()
                navigate("/admin/login")
              }}
            >
              <SignOutIcon />
              <span>Sign out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

function TopBar() {
  const { theme, setTheme } = useTheme()
  const location = useLocation()
  const section = currentItem(location.pathname)?.label

  // Browser tab: "Tests · Test Portal"
  React.useEffect(() => {
    document.title = section ? `${section} · Test Portal` : "Test Portal"
  }, [section])

  const isDark =
    theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)

  return (
    <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur">
      <SidebarTrigger />
      <span className="truncate text-sm font-semibold">{section ?? "Test Portal"}</span>
      <div className="flex-1" />
      <Button
        variant="ghost"
        size="icon"
        aria-label="Toggle theme"
        onClick={() => setTheme(isDark ? "light" : "dark")}
      >
        {isDark ? <SunIcon /> : <MoonIcon />}
      </Button>
    </header>
  )
}

/** Page title, description, actions and an optional back link (detail pages). */
export function PageHeader({
  title,
  description,
  back,
  children,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  back?: { to: string; label: string }
  children?: React.ReactNode
}) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link
            to={back.to}
            className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon className="size-3" /> {back.label}
          </Link>
        )}
        <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
