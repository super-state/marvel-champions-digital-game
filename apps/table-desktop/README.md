# The 3D table as a Windows app

Adam, 2026-11-29: a Windows app, to play the table on a ROG Xbox Ally.

It is the test site in a full-screen window of its own (Tauri, WebView2), not a copy of the game: it opens
https://champions-table.pages.dev/battle/, so it is always on the version last shipped with `pnpm table:ship`. Saving,
unlocks, What's new and Report a bug work as in a browser. **One build serves every later version:** rebuild only when
this folder changes.

- **First launch:** the site's "Invite only" page becomes a box for the player's own link (`/p/<token>`, from the
  players page, "Copy link"). Paste with Ctrl+V or Win+V. The Paste button can't read the clipboard in WebView2 and
  says so. The cookie stays in the app's own WebView2 profile (`%LOCALAPPDATA%\com.extraliferecords.championstable`),
  so later launches go straight to the table. Don't use a `/join/` link: it makes a second player.
- **Nothing secret is built in** (the repo is public): no invite key, no token, no card art. The page gets no access to
  the app (`capabilities/default.json` is empty). An address off the site opens in the default browser.
- **Keys and pads:** the page has the keyboard straight after launch. WebView2 has the browser's own Gamepad API, so
  pads behave as in Edge. On a ROG Ally, if the sticks move a mouse pointer, switch its control mode to gamepad.
- **Quit:** Alt+F4, or the handheld's own close.

## Build

```sh
pnpm table:app
```

That builds the x64 NSIS installer (per user, no admin) at
`apps/table-desktop/src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`. It works from an ARM64 PC too, with
the `x86_64-pc-windows-msvc` Rust target and the MSVC x64 tools; the x64 app runs here under emulation. The target
folder is about 1 GB: clear it after uploading. The installer goes on the version's GitHub release
(`gh release upload table-v<version> <installer> -R super-state/marvel-champions-digital-game`). It is unsigned, so
SmartScreen warns once ("More info", "Run anyway").

Testing it here: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--mute-audio` before the exe keeps it silent.
