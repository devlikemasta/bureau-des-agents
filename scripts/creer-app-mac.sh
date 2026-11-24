#!/bin/bash
# Crée « Bureau des agents.app » à la racine du dépôt : une vraie application macOS
# (icône, double-clic, pas de Terminal). Relance ce script si tu déplaces le dépôt.
set -euo pipefail

RACINE="$(cd "$(dirname "$0")/.." && pwd)"
APP="$RACINE/Bureau des agents.app"
PYTHON="$(command -v python3)"
TMP="$(mktemp -d)"

# 1. Icône : favicon.svg -> PNG 1024 -> jeu d'icônes -> .icns
qlmanage -t -s 1024 -o "$TMP" "$RACINE/public/favicon.svg" >/dev/null 2>&1
PNG="$TMP/favicon.svg.png"
ICONSET="$TMP/AppIcon.iconset"
mkdir "$ICONSET"
for taille in 16 32 128 256 512; do
  sips -z $taille $taille "$PNG" --out "$ICONSET/icon_${taille}x${taille}.png" >/dev/null
  sips -z $((taille*2)) $((taille*2)) "$PNG" --out "$ICONSET/icon_${taille}x${taille}@2x.png" >/dev/null
done

# 2. Structure de l'application
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Bureau des agents</string>
  <key>CFBundleDisplayName</key><string>Bureau des agents</string>
  <key>CFBundleIdentifier</key><string>eu.europasoft.bureau-des-agents</string>
  <key>CFBundleVersion</key><string>0.1.0</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundleExecutable</key><string>bureau</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# Le lanceur ouvre la fenêtre Python du dépôt avec l'interpréteur trouvé à la création
cat > "$APP/Contents/MacOS/bureau" <<LAUNCHER
#!/bin/bash
exec "$PYTHON" "$RACINE/scripts/bureau-app.py"
LAUNCHER
chmod +x "$APP/Contents/MacOS/bureau"

rm -rf "$TMP"
echo "Application créée : $APP"
