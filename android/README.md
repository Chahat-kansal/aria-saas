# Aria for Android

A small app around Aria's phone home screen (`/owner/<shop>/phone`). The screens are the web pages, so a change to Aria reaches phones without an app update.

What it adds to the web page: lists and opens the phone's real apps, can be chosen as the home screen, opens the camera, and checks for new decisions about every 15 minutes (never 9 pm to 7 am).

- Build: `gradle assembleDebug` (JDK 17+, Android SDK 35). Output: `app/build/outputs/apk/debug/app-debug.apk`.
- Point it at a preview: add `-PariaUrl=https://<preview>.vercel.app`.
- Checks: `gradle lintDebug`.
- Signing keys never go in this repo (it is public).

The structure follows [Bridge Launcher](https://github.com/bridgelauncher/launcher) (MIT, © 2023 Tored). No code was copied.

Known limits: Google sign-in does not work inside the app (Google blocks it there), so sign in with email and password. Links to other sites open in the browser and do not come back by themselves.
