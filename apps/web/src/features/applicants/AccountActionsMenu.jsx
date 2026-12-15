import { History, MoreHorizontal, UserCheck, UserX } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Decision 74 (moved from Applicant Management): the applicant's account actions, on EVERY board card (locked ones too):
 * HR's reason while inactive, Deactivate / Activate account (decision 39-4's dialog) and Early reapply (decision 52).
 * Item 80: moved here from features/board/BoardCard.jsx (was CardMenu; same props, markup and behaviour) so the board
 * cards and User Management → Applicant accounts share it. `card` = any row with applicantName, accountStatus and
 * deactivationReason; `className` sizes the trigger (44 px on phones).
 */
export function AccountActionsMenu({ card, onAccount, onEarly, className }) {
  const inactive = card.accountStatus === "inactive";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" size="icon-sm" variant="ghost" className={className} />}
        aria-label={`Account actions for ${card.applicantName}`}
      >
        <MoreHorizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {inactive && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-body-sm break-words whitespace-normal">
                Inactive{card.deactivationReason ? `: ${card.deactivationReason}` : ""}
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={() => onAccount(card)}>
          {inactive ? <UserCheck aria-hidden="true" /> : <UserX aria-hidden="true" />}
          {inactive ? "Activate account" : "Deactivate account"}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onEarly(card)}>
          <History aria-hidden="true" />
          Early reapply
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
