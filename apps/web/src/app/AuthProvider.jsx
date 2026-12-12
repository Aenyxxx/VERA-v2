import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AuthContext } from "@/hooks/authContext";
import { clearAllDrafts } from "@/lib/formDrafts";
import { supabase } from "@/lib/supabase";

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) queryClient.clear(); // never show the previous user's data
      // Item 72: the session ended outside VERA's own Log out (refresh rejected, another tab signed out). Only
      // SIGNED_OUT: a reload (INITIAL_SESSION) or a token refresh never wipes a draft.
      if (event === "SIGNED_OUT") clearAllDrafts();
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  const signOut = useCallback(async () => {
    clearAllDrafts(); // item 72: Log out and the refused account (RequireAuth) drop every form draft first
    await supabase.auth.signOut();
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo(() => ({ session, loading, signOut }), [session, loading, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
