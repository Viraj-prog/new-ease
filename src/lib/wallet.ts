import type { PreviousTrip } from '@/lib/previousTrips';

// The Wallet: what the user has earned and spent on rides and deliveries, from the fares of completed
// trips. Nothing is charged yet; payments are a later phase.

export type WalletEntry = {
  key: string;
  role: 'driver' | 'rider';
  delivery: boolean;
  destination: string;
  otherName: string | null;
  departAt: string | null;
  amount: number;
  // Worked out from the trip's rate because no fare was saved (older trips).
  estimated: boolean;
};

export type WalletSummary = {
  earned: number;
  spent: number;
  earnedThisWeek: number;
  spentThisWeek: number;
  entries: WalletEntry[];
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Only completed trips with a fare count; cancelled trips and trips without a price are left out.
export function walletSummary(trips: readonly PreviousTrip[], now = Date.now()): WalletSummary {
  const entries: WalletEntry[] = trips
    .filter((t) => t.statusLabel === 'Completed' && t.price !== null && t.price > 0)
    .map((t) => ({
      key: t.key,
      role: t.role,
      delivery: t.delivery,
      destination: t.destination,
      otherName: t.otherName,
      departAt: t.departAt,
      amount: t.price!,
      estimated: t.estimated,
    }))
    .sort((a, b) => (b.departAt ?? '').localeCompare(a.departAt ?? ''));

  const recent = (e: WalletEntry) => !!e.departAt && now - Date.parse(e.departAt) <= WEEK_MS;
  const sum = (list: WalletEntry[]) => Math.round(list.reduce((total, e) => total + e.amount, 0) * 100) / 100;
  const earnedList = entries.filter((e) => e.role === 'driver');
  const spentList = entries.filter((e) => e.role === 'rider');

  return {
    earned: sum(earnedList),
    spent: sum(spentList),
    earnedThisWeek: sum(earnedList.filter(recent)),
    spentThisWeek: sum(spentList.filter(recent)),
    entries,
  };
}

// "+$6.18" for money earned, "−$3.83" for money spent, with "~" when the fare is an estimate.
export function formatWalletAmount(entry: Pick<WalletEntry, 'role' | 'amount' | 'estimated'>) {
  const sign = entry.role === 'driver' ? '+' : '−';
  return `${sign}${entry.estimated ? '~' : ''}$${entry.amount.toFixed(2)}`;
}

export const formatMoney = (amount: number) => `$${amount.toFixed(2)}`;

// Who the money was with: "Drove Sam", "Rode with Alex", "Delivered for Sam", "Order from Alex".
export function walletLine(e: Pick<WalletEntry, 'role' | 'delivery' | 'otherName'>) {
  if (e.role === 'driver') return `${e.delivery ? 'Delivered for' : 'Drove'} ${e.otherName ?? (e.delivery ? 'a customer' : 'a passenger')}`;
  return `${e.delivery ? 'Order from' : 'Rode with'} ${e.otherName ?? 'a driver'}`;
}
