import { supabase } from '@/lib/supabase';
import { useEffect, useRef } from 'react';

// How often screens still check on a timer, as a backup for a dropped live connection.
export const BACKUP_CHECK_MS = 30000;

// A table to listen to, optionally narrowed with a Realtime filter such as `rideId=eq.<id>`.
export type LiveTarget = {
  table: 'rides' | 'ride_requests' | 'ride_offers';
  filter?: string;
};

let channelCount = 0;

// Calls `refresh` within a moment of any change to the given tables (migration 016 sends them).
// Supabase only sends rows the signed-in user may read under row-level security. Several changes
// arriving together, such as an accept that updates a request and its offers, cause one refresh.
// Pass `key` as null to stop listening.
export function useLiveRefresh(key: string | null, targets: LiveTarget[], refresh: () => void) {
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  // Targets are compared by value, so a new array with the same tables does not resubscribe.
  const targetsKey = JSON.stringify(targets);

  useEffect(() => {
    if (!key) return;
    const list = JSON.parse(targetsKey) as LiveTarget[];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(() => refreshRef.current(), 300);
    };

    let channel = supabase.channel(`live-${key}-${++channelCount}`);
    for (const t of list) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: t.table, ...(t.filter ? { filter: t.filter } : {}) },
        onChange,
      );
    }
    channel.subscribe((status) => {
      // Catch up on anything missed while the connection was being set up or was down.
      if (status === 'SUBSCRIBED') onChange();
    });

    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [key, targetsKey]);
}
