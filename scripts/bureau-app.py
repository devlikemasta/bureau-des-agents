#!/usr/bin/env python3
"""Le Bureau des agents dans sa propre fenêtre.

Ouvre « Bureau des agents.app » : le serveur du Bureau démarre en arrière-plan, la page
s'affiche dans une fenêtre dédiée, avec deux boutons « Vérifier » et « Mettre à jour ».
Fermer la fenêtre arrête le serveur qu'elle a lancé : rien ne reste en arrière-plan.

Dépendance : pywebview (fenêtre native macOS). Le code est court pour pouvoir être relu.
"""
import importlib.util
import os
import signal
import subprocess
import sys

import webview

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 4848
JOURNAL = os.path.join(os.path.expanduser("~/Library/Logs"), "BureauDesAgents.log")


def _charger_mise_a_jour():
    """Réutilise les fonctions de scripts/mise-a-jour.py (vérifier, mettre à jour)."""
    chemin = os.path.join(RACINE, "scripts", "mise-a-jour.py")
    spec = importlib.util.spec_from_file_location("mise_a_jour", chemin)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


MAJ = _charger_mise_a_jour()


def port_occupe():
    code, _ = MAJ.lancer(["lsof", "-nP", f"-iTCP:{PORT}", "-sTCP:LISTEN"])
    return code == 0


def trouver_node_et_npm():
    """Demande à un shell interactif où sont node et npm (installés par nvm, Homebrew, etc.)."""
    proc = subprocess.run(["/bin/zsh", "-ilc", "command -v npm"], capture_output=True, text=True, timeout=60)
    chemins = [ligne for ligne in proc.stdout.splitlines() if ligne.strip()]
    if not chemins:
        raise RuntimeError("npm introuvable : installe Node.js (https://nodejs.org).")
    npm = chemins[-1].strip()
    return os.path.join(os.path.dirname(npm), "node"), npm


class Serveur:
    """Le serveur du Bureau, lancé par ce programme et arrêté avec lui."""

    def __init__(self):
        self.processus = None

    def demarrer(self):
        node, npm = trouver_node_et_npm()
        env = dict(os.environ)
        env["PATH"] = os.path.dirname(npm) + os.pathsep + env.get("PATH", "")
        os.makedirs(os.path.dirname(JOURNAL), exist_ok=True)
        with open(JOURNAL, "a", encoding="utf-8") as journal:
            # Construit l'interface (comme npm run build), puis lance le serveur SANS ouvrir le navigateur
            subprocess.run([npm, "run", "build"], cwd=RACINE, env=env, stdout=journal, stderr=subprocess.STDOUT, check=True)
            self.processus = subprocess.Popen(
                [node, "server/index.ts"],
                cwd=RACINE,
                env=env,
                stdout=journal,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )

    def arreter(self):
        if self.processus and self.processus.poll() is None:
            os.killpg(self.processus.pid, signal.SIGTERM)
            try:
                self.processus.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(self.processus.pid, signal.SIGKILL)
        self.processus = None


class Api:
    """Ce que la page peut demander à l'application (boutons de la barre)."""

    def verifier(self):
        return MAJ.verifier()

    def mettre_a_jour(self):
        return MAJ.mettre_a_jour()


def main():
    serveur = Serveur()
    lance_par_nous = not port_occupe()  # un Bureau déjà lancé ailleurs n'est pas arrêté à la fermeture

    def demarrer_si_besoin():
        if not lance_par_nous:
            return
        try:
            serveur.demarrer()
        except (RuntimeError, subprocess.CalledProcessError) as erreur:
            with open(JOURNAL, "a", encoding="utf-8") as journal:
                journal.write(f"Démarrage impossible : {erreur}\n")

    page = os.path.join(RACINE, "scripts", "bureau-app.html")
    webview.create_window("Le Bureau des agents", url=page, js_api=Api(), width=1280, height=840, min_size=(900, 600))
    try:
        # La fenêtre s'affiche tout de suite ; le serveur démarre en arrière-plan pendant ce temps
        webview.start(demarrer_si_besoin)
    finally:
        if lance_par_nous:
            serveur.arreter()
    return 0


if __name__ == "__main__":
    sys.exit(main())
