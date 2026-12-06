import { ROLES } from "@vera/shared";
import { AlertCircle, BellOff, CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMarkAllRead, useNotifications } from "@/features/notifications/api";
import { NotificationList } from "@/features/notifications/NotificationList";
import { useMe } from "@/hooks/useMe";

const LIMIT = 50;

/**
 * All notifications of the signed-in user (PRD FR-NOTIF-01, simplified). Used for applicants, HR/admin and (decision
 * 59) client accounts, whose notices are about job vacancies.
 */
export default function Notifications() {
  const { data: me } = useMe();
  const about = me?.role === ROLES.CLIENT ? "your job vacancies" : "your applications";
  const notifications = useNotifications(LIMIT);
  const markAllRead = useMarkAllRead();
  const unread = notifications.data?.meta.unreadCount ?? 0;

  function markAll() {
    markAllRead.mutate(undefined, {
      onSuccess: () => toast.success("All notifications marked as read"),
      onError: (error) => toast.error(error.message),
    });
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        description={`Updates about ${about}.`}
        actions={
          unread > 0 && (
            <Button variant="secondary" onClick={markAll} disabled={markAllRead.isPending}>
              {markAllRead.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
              Mark all as read
            </Button>
          )
        }
      />

      {notifications.isPending ? (
        <div className="flex flex-col gap-3 rounded-xl bg-card px-4 py-4 shadow-card ring-1 ring-border/80 sm:px-6" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : notifications.isError ? (
        <EmptyState
          icon={AlertCircle}
          title="Notifications could not be loaded"
          description={notifications.error.message}
          action={<Button onClick={() => notifications.refetch()}>Try again</Button>}
        />
      ) : notifications.data.data.length === 0 ? (
        <EmptyState icon={BellOff} title="No notifications yet" description={`Updates about ${about} appear here.`} />
      ) : (
        <section className="rounded-xl bg-card px-4 py-4 shadow-card ring-1 ring-border/80 sm:px-6" aria-label="Notifications">
          <NotificationList items={notifications.data.data} />
        </section>
      )}
    </>
  );
}
