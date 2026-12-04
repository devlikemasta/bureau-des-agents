#!/bin/bash
# Double-clique sur ce fichier : le Bureau des agents se lance dans une fenêtre Terminal,
# sans Claude. Le navigateur s'ouvre tout seul sur http://localhost:4848.
# Pour arrêter : ferme la fenêtre, ou appuie sur Ctrl + C.

cd "$(dirname "$0")" || exit 1

# Charge Node.js même quand le fichier est lancé hors du terminal (nvm, Homebrew)
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

clear
echo "  🏢  Le Bureau des agents"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "  ❌ Node.js n'est pas installé. Installe-le sur https://nodejs.org (version 22.18 ou plus)."
  read -n 1 -s -r -p "  Appuie sur une touche pour fermer…"
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "  Première installation des dépendances…"
  npm install || { read -n 1 -s -r -p "  Échec de l'installation. Touche pour fermer…"; exit 1; }
fi

if lsof -nP -iTCP:4848 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "  ⚠  Le port 4848 est déjà utilisé : le bureau tourne peut-être déjà."
  echo "     Ouvre http://localhost:4848 ou ferme l'autre instance, puis relance."
  read -n 1 -s -r -p "  Appuie sur une touche pour fermer…"
  exit 1
fi

# Lance le bureau au premier plan : la fenêtre doit rester ouverte tant que le bureau tourne
npm start
