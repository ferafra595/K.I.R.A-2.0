# Finestra del dmg per dmgbuild (https://github.com/dmgbuild/dmgbuild, MIT).
# La lancia app/scripts/dmg.ts con -D app=... -D fondo=... -D icona=...
# dmgbuild scrive da solo il .DS_Store: niente Finder, niente permessi da chiedere.

app = defines["app"]  # noqa: F821 (defines lo passa dmgbuild)
nome_app = app.rstrip("/").split("/")[-1]

format = "UDZO"
filesystem = "HFS+"
files = [app]
symlinks = {"Applications": "/Applications"}
icon = defines["icona"]  # noqa: F821
background = defines["fondo"]  # noqa: F821
hide_extension = [nome_app]

show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
default_view = "icon-view"
window_rect = ((240, 160), (660, 400))
arrange_by = None
icon_size = 128
text_size = 13
label_pos = "bottom"

# le icone ai lati della freccia disegnata in fondo.html; i file nascosti fuori
# dalla finestra, per chi nel Finder vede anche quelli
icon_locations = {
    nome_app: (180, 180),
    "Applications": (480, 180),
    ".background.tiff": (900, 120),
    ".VolumeIcon.icns": (900, 280),
    ".fseventsd": (1100, 120),
}
