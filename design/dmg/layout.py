#!/usr/bin/env python3
"""Writes design/dmg/DS_Store: how Finder shows the disk image (window, icons, background).

Only needed when the layout changes; scripts/release.sh copies the finished file.
    pip install ds_store mac_alias
    python3 design/dmg/layout.py <folder of a mounted, writable GrabThat disk image>
The folder must already hold .background/background.tiff.
"""
import os, sys
from ds_store import DSStore
from mac_alias import Alias

vol = sys.argv[1]
picture = Alias.for_file(os.path.join(vol, ".background", "background.tiff"))
picture.volume.posix_path = b"/Volumes/GrabThat"  # not where it was mounted on this Mac
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "DS_Store")
if os.path.exists(out):
    os.remove(out)
with DSStore.open(out, "w+") as d:
    d["."]["vSrn"] = ("long", 1)
    d["."]["bwsp"] = {
        # 660 x 420 points, plus the title bar.
        "WindowBounds": "{{240, 240}, {660, 448}}",
        "ShowStatusBar": False, "ShowPathbar": False, "ShowToolbar": False,
        "ShowTabView": False, "ShowSidebar": False, "ContainerShowSidebar": False,
        "PreviewPaneVisibility": False, "SidebarWidth": 180,
    }
    d["."]["icvp"] = {
        "viewOptionsVersion": 1, "backgroundType": 2,
        "backgroundImageAlias": picture.to_bytes(),
        "backgroundColorRed": 1.0, "backgroundColorGreen": 1.0, "backgroundColorBlue": 1.0,
        "iconSize": 120.0, "textSize": 13.0, "gridSpacing": 100.0, "gridOffsetX": 0.0, "gridOffsetY": 0.0,
        "arrangeBy": "none", "labelOnBottom": True, "showItemInfo": False, "showIconPreview": True,
        "scrollPositionX": 0.0, "scrollPositionY": 0.0,
    }
    d["GrabThat.app"]["Iloc"] = (175, 232)
    d["Applications"]["Iloc"] = (485, 232)
    # For people who show hidden files: out of sight, below the window.
    d[".background"]["Iloc"] = (175, 700)
    d[".VolumeIcon.icns"]["Iloc"] = (485, 700)
    d[".fseventsd"]["Iloc"] = (330, 700)
