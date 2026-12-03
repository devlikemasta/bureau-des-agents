#!/bin/bash
# Crée « Bureau des agents.app » à la racine du dépôt.
# L'application est une fenêtre macOS native (AppKit + WebKit) : aucun module à installer.
# Il faut seulement les outils de développement Apple (xcode-select --install), une seule fois.
# Relance ce script si tu déplaces le dépôt.
set -euo pipefail

RACINE="$(cd "$(dirname "$0")/.." && pwd)"
APP="$RACINE/Bureau des agents.app"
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
printf '%s' "$RACINE" > "$APP/Contents/Resources/racine.txt"
# Node.js de l'utilisateur (nvm, Homebrew…), trouvé dans un shell interactif
printf '%s' "$(zsh -ilc 'command -v node' | tail -n 1)" > "$APP/Contents/Resources/node.txt"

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
  <key>NSMicrophoneUsageDescription</key><string>Pour dicter tes demandes à Max, à la voix.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Pour transformer ta voix en texte, dans le Bureau des agents.</string>
</dict>
</plist>
PLIST

# 3. Compilation du programme natif (source lisible : scripts/bureau-app/main.swift)
xcrun swiftc -O -o "$APP/Contents/MacOS/bureau" \
  "$RACINE/scripts/bureau-app/main.swift" \
  -framework AppKit -framework WebKit

rm -rf "$TMP"
echo "Application créée : $APP"
