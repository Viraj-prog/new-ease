import type { usePassengerFlow } from '@/hooks/usePassengerFlow';
import { useCallback, useState } from 'react';

type Options = {
  driverMode: boolean;
  passenger: ReturnType<typeof usePassengerFlow>;
};

// Rider: whether the list of drivers is showing, and which one is picked. It only opens when the
// rider asks for it, with "Find driver" or from Scheduled Trips; a driver cancelling does not.
export function usePassengerResults({ driverMode, passenger }: Options) {
  // The driver tapped in the "Available drivers" list.
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // Opened from Scheduled Trips.
  const [reopened, setReopened] = useState(false);
  // The driver a request was just sent to: the waiting screen shows in place of the list.
  const [waitingId, setWaitingId] = useState<string | null>(null);

  // The list of matching drivers replaces everything else.
  const showResults = !driverMode && listOpen && (passenger.results.length > 0 || reopened);

  const reset = useCallback(() => {
    setReopened(false);
    setListOpen(false);
    setChosenId(null);
    setWaitingId(null);
  }, []);

  // "Find driver" was pressed.
  function startFinding() {
    setChosenId(null);
    setWaitingId(null);
    setListOpen(true);
  }

  // Scheduled Trips sent a search back to be carried on. With a driver, it opens on the waiting
  // screen for the request sent to them (the Home banner does this).
  function openFromHistory(waitingRideId: string | null = null) {
    setChosenId(waitingRideId);
    setWaitingId(waitingRideId);
    setListOpen(true);
    setReopened(true);
  }

  // Once sent, the waiting screen shows. The rider can go back to the list to ask more drivers.
  async function confirmChosen() {
    const r = passenger.results.find((x) => x.rideId === chosenId);
    if (r && await passenger.request(r)) setWaitingId(r.rideId);
  }

  return {
    chosenId, setChosenId, setListOpen, reopened, showResults, waitingId, setWaitingId,
    reset, startFinding, openFromHistory, confirmChosen,
  };
}
