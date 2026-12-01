import { Link, useLocation } from "react-router-dom";

import { cn } from "@/lib/utils";

import { isNavItemActive } from "./navigation";

const tabClass =
  "relative flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-label-sm font-medium text-muted-foreground outline-none transition-colors duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/**
 * Phone bottom tab bar (decision 61, mockup p15): shown below md only, fixed to the bottom with the safe-area inset.
 * Each tab is at least 56px tall (44px target rule). The active tab is electric blue with a top indicator and
 * aria-current="page"; during Setup (`disabled`) the tabs are shown but cannot be used, like the sidebar.
 * The hamburger drawer still lists every destination.
 * @param {{ items: object[], disabled?: boolean }} props
 */
export function BottomNav({ items, disabled = false }) {
  const location = useLocation();
  if (!items?.length) return null;

  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-raised backdrop-blur md:hidden"
    >
      <ul className="grid auto-cols-fr grid-flow-col">
        {items.map((item) => {
          const { label, to, icon: Icon } = item;
          const active = !disabled && isNavItemActive(item, location, items);
          return (
            <li key={to}>
              {disabled ? (
                <span aria-disabled="true" title="Confirm your profile first" className={cn(tabClass, "cursor-not-allowed opacity-50")}>
                  <Icon className="size-5" aria-hidden="true" />
                  {label}
                </span>
              ) : (
                <Link
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={cn(tabClass, active ? "font-semibold text-primary" : "hover:text-heading")}
                >
                  {active && <span aria-hidden="true" className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-primary" />}
                  <Icon className="size-5" aria-hidden="true" />
                  {label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
