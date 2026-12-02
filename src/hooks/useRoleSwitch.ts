import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useState } from 'react';
import { useNotify } from '@/lib/notify';

// Driver / Rider switch used by the drawer and the plan view.
// Switching to Driver as a non-driver makes them a driver first.
export function useRoleSwitch() {
  const { isDriver, driverMode, setDriverMode, refreshProfile } = useAuth();
  const [switching, setSwitching] = useState(false);
  const notify = useNotify();

  // Make the user a driver if they are not one yet. Leaves the Driving | Riding choice alone, so
  // the delivery driving screen can use it without changing Home. False if it failed.
  async function ensureDriver() {
    if (isDriver) return true;
    setSwitching(true);
    const { error } = await supabase.rpc('become_driver');
    if (error) {
      setSwitching(false);
      notify({ kind: 'alert', title: 'Could not switch to driving', subtitle: error.message });
      return false;
    }
    await refreshProfile();
    setSwitching(false);
    return true;
  }

  async function choose(driver: boolean) {
    if (switching || driver === driverMode) return;
    if (driver && !(await ensureDriver())) return;
    setDriverMode(driver);
  }

  return { driverMode, isDriver, switching, choose, ensureDriver };
}
