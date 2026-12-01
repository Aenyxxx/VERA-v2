import { useRef, useState } from "react";

/**
 * Decision 49: every submit asks first. Wire it like this:
 *
 *   const confirm = useConfirmedSubmit((values) => mutation.mutate(values));
 *   <form onSubmit={handleSubmit(confirm.ask)}>…</form>          // validation runs first, then the confirm opens
 *   <ConfirmDialog {...confirm.confirmProps} title=… confirmLabel=… />   // or <DeclarationDialog …/>
 *
 * Confirm closes the dialog and calls `onConfirmed(values)` exactly once; Cancel, Go back or Escape sends nothing
 * and leaves the form as it was. `values` holds what is being confirmed, for the dialog's text.
 */
export function useConfirmedSubmit(onConfirmed) {
  const [request, setRequest] = useState(null); // { values } while the confirm is open
  const sent = useRef(true); // guards a fast double click on Confirm

  return {
    ask: (values) => {
      sent.current = false;
      setRequest({ values });
    },
    values: request?.values,
    confirmProps: {
      open: request !== null,
      onOpenChange: (open) => {
        if (!open) setRequest(null);
      },
      onConfirm: () => {
        if (sent.current || !request) return;
        sent.current = true;
        setRequest(null);
        onConfirmed(request.values);
      },
    },
  };
}
