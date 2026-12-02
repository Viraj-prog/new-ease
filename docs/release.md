# Installing Ease and sending updates

Ease is shared as an installable Android app (an APK) built by EAS, not through the Play Store.
Changes to the app's JavaScript reach installed phones over the air through EAS Update; changes to
native code need a new APK.

## How it is set up

- `app.json`: `updates.url` points at this project's EAS Update service, and
  `runtimeVersion` uses the `fingerprint` policy. The fingerprint changes whenever native code
  changes (a new native package, a native setting in `app.json`, an SDK upgrade), so an over-the-air
  update only ever reaches builds it can run on.
- `eas.json` has three build profiles, each on its own update channel:
  - `development`: the development build (Expo dev client), channel `development`.
  - `preview`: the APK the two of us install, channel `preview`, using the EAS `preview`
    environment variables.
  - `production`: an app bundle for the Play Store, if we ever go there, channel `production`.
- The package name is `com.fortunen77.easecmpt496`. The local `android/` folder is ignored by git and
  still uses the older `com.anonymous.supabasetest`; EAS builds generate their own native project
  from `app.json`, so the APK installs as a separate app next to the development build.
- EAS creates and keeps the signing key on the first build. Every later APK is signed with the same
  key, so it installs over the old one and keeps the user signed in.

## One-time setup

1. Add the app's public keys to the EAS `preview` environment (the values are in `.env.local`).
   They are client keys that ship inside the app, so `plaintext` or `sensitive` visibility is fine:

   ```bash
   eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value "<value>" --visibility plaintext
   eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<value>" --visibility sensitive
   eas env:create --environment preview --name EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY --value "<value>" --visibility sensitive
   ```

2. Build the APK (about 15 to 20 minutes in the EAS cloud):

   ```bash
   eas build --platform android --profile preview
   ```

3. Open the link EAS prints on each phone, download the APK and install it (Android asks to allow
   installs from the browser the first time). Sign in once on each phone.

## Sending an update

JavaScript-only changes (screens, wording, logic):

```bash
eas update --channel preview --environment preview --platform android --message "What changed"
```

`--platform android` is needed: the app is Android only, and a web bundle cannot load Stripe.

Each phone downloads the update the next time the app opens and uses it from the launch after
that (close the app fully and reopen it).

Native changes (a package with native code, permissions or other native settings, an SDK upgrade)
change the fingerprint. Build a new APK with step 2 and install it over the old one; data and
sign-in are kept. An over-the-air update published after that only reaches the new build.

Database migrations and the `payments` Edge Function are deployed on their own and need no app
update.
