#!/bin/bash
# Builds the GrabThat download, for Apple silicon and Intel: scripts/release.sh
# The disk image goes to dist/. Needs: rustup target add x86_64-apple-darwin
#
# SIGN picks the signing certificate ("-" for none of your own). Use the same one each time:
# macOS ties the Screen Recording permission to it.
set -euo pipefail
cd "$(dirname "$0")/.."

SIGN="${SIGN:-Snapmark Local Signing}"
VERSION=$(node -p 'require("./src-tauri/tauri.conf.json").version')
TARGET="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}"
export CARGO_TARGET_DIR="$TARGET"
APP="$TARGET/universal-apple-darwin/release/bundle/macos/GrabThat.app"
DMG="dist/GrabThat-$VERSION.dmg"
mkdir -p dist

node scripts/notices.mjs dist/THIRD-PARTY-LICENSES.txt

# Without this, the app contains the folder paths of the Mac that built it.
export RUSTFLAGS="--remap-path-prefix=$PWD=/grabthat --remap-path-prefix=$HOME=/build"

APPLE_SIGNING_IDENTITY="$SIGN" npx tauri build --bundles app --target universal-apple-darwin --config '{
  "bundle": {
    "copyright": "Copyright © 2026 QuesadillaZilla. GPL-3.0.",
    "macOS": { "minimumSystemVersion": "14.5" },
    "resources": { "../LICENSE": "LICENSE.txt", "../dist/THIRD-PARTY-LICENSES.txt": "THIRD-PARTY-LICENSES.txt" }
  }
}'

# See vite.config.js: rewritten light-dark() colors don't show.
if grep -rq -- "--lightningcss-" build; then echo "The build rewrote light-dark() colors"; exit 1; fi
codesign --verify --deep --strict "$APP"
[ "$(lipo -archs "$APP/Contents/MacOS/GrabThat" | wc -w)" -eq 2 ] || { echo "Not built for both kinds of Mac"; exit 1; }
if grep -rqaF "$HOME" "$APP"; then echo "The app contains $HOME"; exit 1; fi

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/GrabThat.app"
ln -s /Applications "$STAGE/Applications"
hdiutil create -quiet -ov -format UDZO -fs HFS+ -volname GrabThat -srcfolder "$STAGE" "$DMG"
(cd dist && shasum -a 256 "$(basename "$DMG")")
