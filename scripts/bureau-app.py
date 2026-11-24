#!/usr/bin/env python3
"""Fenêtre de pilotage du Bureau des agents : lancer, arrêter, vérifier et mettre à jour.

C'est l'application qui s'ouvre au double-clic sur « Bureau des agents.app ».
Elle ne fait que lancer les commandes du dépôt (npm start, git) : rien d'autre.
Le code est court et lisible pour pouvoir être relu.
"""
import importlib.util
import os
import signal
import subprocess
import threading
import time
import tkinter as tk
import webbrowser
from tkinter import scrolledtext

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 4848
URL = f"http://localhost:{PORT}"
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


class Serveur:
    """Le serveur du Bureau, lancé comme le fait « npm start » dans un Terminal."""

    def __init__(self):
        self.processus = None

    def en_marche(self):
        return self.processus is not None and self.processus.poll() is None

    def lancer(self):
        os.makedirs(os.path.dirname(JOURNAL), exist_ok=True)
        journal = open(JOURNAL, "a", encoding="utf-8")
        # zsh -l charge le PATH de l'utilisateur (Node installé par nvm ou Homebrew)
        self.processus = subprocess.Popen(
            ["/bin/zsh", "-lc", "npm start"],
            cwd=RACINE,
            stdout=journal,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )

    def arreter(self):
        if self.en_marche():
            os.killpg(self.processus.pid, signal.SIGTERM)
            self.processus.wait(timeout=10)
        self.processus = None


SERVEUR = Serveur()


def interface():
    fenetre = tk.Tk()
    fenetre.title("Le Bureau des agents")
    fenetre.geometry("560x420")

    etat = tk.Label(fenetre, text="", font=("Helvetica", 13, "bold"))
    etat.pack(pady=(14, 6))

    zone = scrolledtext.ScrolledText(fenetre, height=12, wrap="word")
    zone.pack(fill="both", expand=True, padx=12, pady=6)

    def afficher(texte):
        zone.configure(state="normal")
        zone.delete("1.0", "end")
        zone.insert("end", texte)
        zone.configure(state="disabled")

    def rafraichir_etat():
        if SERVEUR.en_marche() or port_occupe():
            etat.configure(text="Le Bureau tourne")
        else:
            etat.configure(text="Le Bureau est arrêté")
        fenetre.after(3000, rafraichir_etat)

    def lancer_bureau():
        if port_occupe():
            afficher(f"Le Bureau tourne déjà sur {URL}.")
            webbrowser.open(URL)
            return
        afficher("Démarrage du Bureau…")
        SERVEUR.lancer()

        def attendre():
            for _ in range(60):
                if port_occupe():
                    fenetre.after(0, lambda: (afficher(f"Le Bureau est prêt : {URL}"), webbrowser.open(URL)))
                    return
                time.sleep(1)
            fenetre.after(0, lambda: afficher(f"Le Bureau ne répond pas. Consulte le journal :\n{JOURNAL}"))

        threading.Thread(target=attendre, daemon=True).start()

    def arreter_bureau():
        SERVEUR.arreter()
        afficher("Le Bureau est arrêté.")

    def en_fond(fonction):
        for b in boutons:
            b.configure(state="disabled")
        afficher("En cours…")

        def travail():
            texte = fonction()
            fenetre.after(0, lambda: (afficher(texte), [b.configure(state="normal") for b in boutons]))

        threading.Thread(target=travail, daemon=True).start()

    cadre = tk.Frame(fenetre)
    cadre.pack(pady=(0, 6))
    boutons = [
        tk.Button(cadre, text="Lancer", width=12, command=lancer_bureau),
        tk.Button(cadre, text="Arrêter", width=12, command=arreter_bureau),
        tk.Button(cadre, text="Vérifier", width=12, command=lambda: en_fond(MAJ.verifier)),
        tk.Button(cadre, text="Mettre à jour", width=14, command=lambda: en_fond(MAJ.mettre_a_jour)),
    ]
    for b in boutons:
        b.pack(side="left", padx=4)

    fenetre.protocol("WM_DELETE_WINDOW", lambda: (SERVEUR.arreter() if SERVEUR.en_marche() else None, fenetre.destroy()))
    afficher("Lancer : démarre le Bureau et l'ouvre dans ton navigateur.\nVérifier / Mettre à jour : compare et récupère les nouveautés du dépôt.")
    rafraichir_etat()
    fenetre.mainloop()


if __name__ == "__main__":
    interface()
