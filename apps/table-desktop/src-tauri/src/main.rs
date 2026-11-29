//! The Marvel Champions 3D table as a Windows app (Adam, 2026-11-29: to play it on a ROG Xbox Ally).
//!
//! It is the test site in a full-screen window of its own, not a copy of the game: it opens
//! https://champions-table.pages.dev/battle/, so it is always on the version last shipped (`pnpm table:ship`), and
//! saving, unlocks and bug reports work exactly as in a browser. Nothing secret is built in (the repo is public): the
//! first time, the site's "Invite only" page becomes a box for the player's own link (`/p/<token>`, from /admin), and
//! the cookie it leaves is kept in this app's own WebView2 profile, so later launches go straight to the table.
//!
//! The page gets no access to the app (capabilities/default.json is empty). Any address off the site opens in the
//! player's own browser instead. Alt+F4 (or the handheld's own close) quits.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const SITE_HOST: &str = "champions-table.pages.dev";
const START: &str = "https://champions-table.pages.dev/battle/";

/// Runs at the start of every page in the window (the site's own pages included). Only the invite page is touched:
/// it becomes the place to paste a personal link, so a lost cookie is never a dead end in a window with no address bar.
const INIT: &str = r#"
(() => {
  if (window.top !== window || location.host !== "champions-table.pages.dev") return;
  const build = () => {
    if (document.title !== "Invite only" || document.getElementById("table-app-link")) return;
    document.documentElement.style.overflow = "hidden";
    document.body.innerHTML = `
      <form id="table-app-link" style="display:grid;gap:14px;width:min(560px,100%);text-align:left">
        <h1 style="margin:0;font:800 italic 30px system-ui,sans-serif">Marvel Champions</h1>
        <p style="margin:0;line-height:1.5">Paste your personal link once and this app remembers you. It is the
        link that starts <b>https://champions-table.pages.dev/p/</b> (Adam can send it from the players page).</p>
        <input id="table-app-url" autocomplete="off" spellcheck="false" placeholder="https://champions-table.pages.dev/p/…"
          style="font:16px system-ui,sans-serif;padding:12px 14px;border-radius:10px;border:1px solid #3a4a5c;background:#0f1822;color:#eef3f8">
        <div style="display:flex;gap:10px">
          <button type="button" id="table-app-paste" style="font:600 16px system-ui,sans-serif;padding:12px 18px;border-radius:10px;border:1px solid #3a4a5c;background:#16212d;color:#eef3f8">Paste</button>
          <button type="submit" style="flex:1;font:700 16px system-ui,sans-serif;padding:12px 18px;border-radius:10px;border:0;background:#f0b93b;color:#14100a">Play</button>
        </div>
        <p id="table-app-error" role="alert" style="margin:0;min-height:1.4em;color:#ff9a8a"></p>
      </form>`;
    const field = document.getElementById("table-app-url");
    const error = document.getElementById("table-app-error");
    // WebView2 may never answer a clipboard read (no prompt shows in an app): give up after a moment and say how.
    document.getElementById("table-app-paste").addEventListener("click", async () => {
      field.focus();
      const read = navigator.clipboard?.readText?.() ?? Promise.reject();
      const late = new Promise((_, fail) => setTimeout(fail, 1200));
      try {
        field.value = String(await Promise.race([read, late])).trim();
        error.textContent = "";
      } catch {
        error.textContent = "Click the box, then press Ctrl+V (or Win+V on the touch keyboard) to paste.";
      }
    });
    document.getElementById("table-app-link").addEventListener("submit", (event) => {
      event.preventDefault();
      let link;
      try {
        link = new URL(field.value.trim());
      } catch {
        link = null;
      }
      if (!link || link.host !== location.host || !/^\/(p|join)\/[^/]+/.test(link.pathname)) {
        error.textContent = "That isn't a link to the table. It should start https://champions-table.pages.dev/p/";
        return;
      }
      location.href = link.href;
    });
    field.focus();
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", build);
  else build();
})();
"#;

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_opener::init())
    .setup(|app| {
      let handle = app.handle().clone();
      WebviewWindowBuilder::new(app, "main", WebviewUrl::External(START.parse().expect("start address")))
        .title("Marvel Champions")
        .inner_size(1280.0, 800.0)
        .fullscreen(true)
        .focused(true)
        .initialization_script(INIT)
        .on_navigation(move |url| {
          if url.host_str() == Some(SITE_HOST) || url.scheme() == "about" {
            return true;
          }
          // Anything else (a link the table shows) opens in the player's own browser, never in this window.
          if matches!(url.scheme(), "http" | "https" | "mailto") {
            let _ = handle.opener().open_url(url.as_str(), None::<&str>);
          }
          false
        })
        .build()?;
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("the table app failed to start");
}
