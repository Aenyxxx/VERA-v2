import { useState } from "react";
import { Outlet } from "react-router-dom";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { BottomNav } from "./BottomNav";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";

/**
 * VERA shell (docs/UI_REDESIGN.md §3): 256px midnight-navy sidebar (fixed at ≥1200px, a drawer below), 56px top bar,
 * main content with 24px padding at full width beside the sidebar on the workspace background (no 1440px cap since
 * decision 60, UI_REDESIGN §6), and a static footer of the same width. Decision 61: below md a bottom tab bar
 * (`bottomItems`) is fixed to the screen, and the content column gets the bar's height as bottom padding.
 * Item 75: `settingsItem` (staff only) is the gear beside Log out in the sidebar and the phone drawer; the header still
 * names its page.
 * Item 82: `avatarUrl` (the client layout only) is a picture for the header avatar; every other layout leaves it null.
 */
export function AppShell({ items, bottomItems = [], navDisabled = false, settingsItem = null, avatarUrl = null }) {
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-40 hidden desktop:block">
        <Sidebar items={items} settingsItem={settingsItem} disabled={navDisabled} />
      </aside>

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent side="left" showCloseButton={false} className="w-sidebar border-0 p-0 sm:max-w-none">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Sidebar items={items} settingsItem={settingsItem} disabled={navDisabled} onNavigate={() => setNavOpen(false)} />
        </SheetContent>
      </Sheet>

      <div
        className={cn(
          "flex min-h-screen flex-col desktop:pl-sidebar",
          bottomItems.length > 0 && "pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0",
        )}
      >
        <Header items={settingsItem ? [...items, settingsItem] : items} onMenuClick={() => setNavOpen(true)} avatarUrl={avatarUrl} />
        <main className="w-full flex-1 p-4 md:p-6">
          <Outlet />
        </main>
        <footer className="flex w-full flex-col gap-1 border-t border-border/70 px-4 py-4 text-caption text-muted-foreground sm:flex-row sm:items-center sm:justify-between md:px-6">
          <span className="font-heading font-semibold text-heading">Virtual Employment and Recruitment Assistant</span>
          <span>© 2026 Confiable Manpower Solutions Inc.</span>
        </footer>
      </div>

      <BottomNav items={bottomItems} disabled={navDisabled} />
    </div>
  );
}
