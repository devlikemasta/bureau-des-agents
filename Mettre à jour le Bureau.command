#!/bin/bash
# Double-clique sur ce fichier : ouvre la fenêtre de mise à jour du Bureau des agents.
cd "$(dirname "$0")" || exit 1
export PATH="/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"
python3 scripts/mise-a-jour.py
