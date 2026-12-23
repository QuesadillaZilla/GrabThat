#!/bin/bash
# Packs the app into the disk image people download: scripts/dmg.sh <GrabThat.app> <out.dmg>
# The window's look is in design/dmg: background.tiff (drawn by background.html, at 1x and 2x)
# and DS_Store (icon places and window size, written by layout.py).
set -euo pipefail
APP="$1"; OUT="$2"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

WORK=$(mktemp -d)
MOUNT="$WORK/mount"
trap 'hdiutil detach -quiet "$MOUNT" 2>/dev/null || true; rm -rf "$WORK"' EXIT
mkdir -p "$WORK/stage/.background" "$MOUNT"
ditto "$APP" "$WORK/stage/GrabThat.app"
ln -s /Applications "$WORK/stage/Applications"
cp "$ROOT/design/dmg/background.tiff" "$WORK/stage/.background/"
cp "$ROOT/design/dmg/DS_Store" "$WORK/stage/.DS_Store"
cp "$ROOT/src-tauri/icons/icon.icns" "$WORK/stage/.VolumeIcon.icns"

# Writable first: the disk's own icon needs a flag set on the mounted disk.
hdiutil create -quiet -format UDRW -fs HFS+ -volname GrabThat -srcfolder "$WORK/stage" "$WORK/rw.dmg"
hdiutil attach -quiet -nobrowse -mountpoint "$MOUNT" "$WORK/rw.dmg"
SetFile -a C "$MOUNT"
codesign --verify --deep --strict "$MOUNT/GrabThat.app"
hdiutil detach -quiet "$MOUNT"
hdiutil convert -quiet -ov -format UDZO "$WORK/rw.dmg" -o "$OUT"
