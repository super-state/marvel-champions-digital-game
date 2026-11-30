#!/usr/bin/env bash
# `pnpm table:app`: builds the 3D table's Windows app (apps/table-desktop, README there): an x64 NSIS installer.
# The Tauri command-line tool is a dev dependency of the repo root (package.json), installed by `pnpm install`.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.cargo/bin:$PATH"
cli="$root/node_modules/@tauri-apps/cli/tauri.js"
[ -f "$cli" ] || cli="$(git -C "$root" worktree list --porcelain | sed -n '1s/^worktree //p')/node_modules/@tauri-apps/cli/tauri.js"
cd "$root/apps/table-desktop"
node "$cli" build --target x86_64-pc-windows-msvc --bundles nsis
ls -1 "$root"/apps/table-desktop/src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*.exe
