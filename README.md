# @ease

Trips and deliveries at your convenience.

Ease is an Android rideshare app built with Expo and Supabase for CMPT 496. Drivers post rides
with a price per km; riders search, request a seat, and are picked up in an order planned for
every passenger on the trip. A Delivery tab lets users browse stores and items.

## Running it

The app uses native modules (MapLibre), so it runs as a development build, not in Expo Go.

```bash
npm install
npm run android     # build and install the development build on a device or emulator
npx expo start      # start the dev server for an installed build
```

The Supabase URL and anon key go in `.env.local` (`EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_ANON_KEY`), which is not committed. Database changes are the scripts in
`supabase/migrations/`, run in order in the Supabase SQL editor.

## Docs

- `AGENTS.md`: how to work in this repo, and how the app works today.
- `SPEC.md`: the original product spec and phase plan.
- `docs/trip-flow-plan.md`: the trip-flow fixes, their decisions and the test record.
- `docs/deferred-tests.md`: device tests still to run.
