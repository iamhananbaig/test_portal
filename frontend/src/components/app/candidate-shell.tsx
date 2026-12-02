import * as React from "react"
import { MoonIcon, SunIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { useTheme } from "@/components/theme-context"
import { cn } from "@/lib/utils"

/** Light/dark switch shared by the admin top bar and the candidate screens. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme()
  const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <SunIcon /> : <MoonIcon />}
    </Button>
  )
}

/** Centered page used by the candidate sign-in, instructions and completion screens. */
export function CandidateShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="relative flex min-h-svh items-center justify-center bg-muted/30 p-4">
      <ThemeToggle className="absolute top-3 right-3" />
      <div className={cn("w-full max-w-sm", className)}>{children}</div>
    </div>
  )
}
