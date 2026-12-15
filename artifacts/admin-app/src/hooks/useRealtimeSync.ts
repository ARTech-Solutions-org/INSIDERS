import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";
const POLL_FOR_UPDATES = import.meta.env.VITE_REALTIME_POLLING === "true";

export function useRealtimeSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const refreshEvents = () => {
      void queryClient.invalidateQueries({
        predicate: ({ queryKey: [key] }) =>
          typeof key === "string" && (key === "/api/events" || key.startsWith("/api/events/")),
      });
    };
    const refreshUshers = () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/ushers"] });
    };
    const refresh = () => {
      refreshEvents();
      refreshUshers();
    };

    const eventSource = new EventSource(`${BASE_URL}/api/sync`, { withCredentials: true });
    eventSource.onopen = refresh;
    eventSource.addEventListener("EVENT_UPDATED", refreshEvents);
    eventSource.addEventListener("ASSIGNMENT_CREATED", refreshEvents);
    eventSource.addEventListener("USHER_UPDATED", refreshUshers);

    const polling = POLL_FOR_UPDATES ? window.setInterval(refresh, 30000) : undefined;
    return () => {
      eventSource.close();
      window.clearInterval(polling);
    };
  }, [queryClient]);
}
