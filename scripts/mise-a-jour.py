#!/usr/bin/env python3
"""Mise à jour du Bureau des agents depuis son dépôt Git.

Une petite fenêtre avec deux boutons :
  - « Vérifier » : compare ta copie avec le dépôt distant (sans rien modifier) ;
  - « Mettre à jour » : récupère les nouveautés, seulement si ta copie est propre
    et si la mise à jour est un simple ajout (fast-forward). Aucun code n'est
    écrit de force : en cas de conflit, rien n'est modifié et le message l'indique.

Tout le code est dans ce fichier. Il n'appelle que la commande `git` et `npm`,
avec des arguments fixes (pas de shell, pas de téléchargement d'autre chose).
"""
import os
import subprocess
import sys
import threading

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def lancer(args, cwd=RACINE):
    """Exécute une commande (liste d'arguments, sans shell) et renvoie (code, sortie)."""
    proc = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    return proc.returncode, (proc.stdout + proc.stderr).strip()


def branche_courante():
    code, sortie = lancer(["git", "rev-parse", "--abbrev-ref", "HEAD"])
    return sortie if code == 0 else None


def copie_propre():
    """True si aucun fichier suivi n'est modifié (les fichiers non suivis sont ignorés)."""
    code, sortie = lancer(["git", "status", "--porcelain", "--untracked-files=no"])
    return code == 0 and sortie == ""


def verifier():
    """Retourne un texte décrivant l'état par rapport au dépôt distant. Ne modifie rien d'autre que les références distantes."""
    branche = branche_courante()
    if not branche:
        return "Ce dossier n'est pas un dépôt Git : impossible de vérifier."
    code, sortie = lancer(["git", "fetch", "origin"])
    if code != 0:
        return f"Impossible de joindre le dépôt distant (pas de connexion ?).\n{sortie}"
    distante = f"origin/{branche}"
    code, _ = lancer(["git", "rev-parse", "--verify", "--quiet", distante])
    if code != 0:
        return f"La branche « {branche} » n'existe pas sur le dépôt distant : rien à mettre à jour."
    _, retard = lancer(["git", "rev-list", "--count", f"HEAD..{distante}"])
    _, avance = lancer(["git", "rev-list", "--count", f"{distante}..HEAD"])
    lignes = [f"Branche : {branche}", f"Commits à récupérer : {retard}", f"Commits seulement chez toi : {avance}"]
    if retard == "0":
        lignes.append("Tu es à jour.")
    elif not copie_propre():
        lignes.append("Des nouveautés existent, mais tu as des modifications non enregistrées : enregistre-les avant de mettre à jour.")
    else:
        lignes.append("Des nouveautés sont disponibles : clique sur « Mettre à jour ».")
    return "\n".join(lignes)


def mettre_a_jour():
    """Fusion en avance rapide uniquement. Retourne un texte décrivant le résultat."""
    branche = branche_courante()
    if not branche:
        return "Ce dossier n'est pas un dépôt Git : mise à jour impossible."
    if not copie_propre():
        return "Mise à jour annulée : tu as des modifications non enregistrées dans le dossier. Rien n'a été changé."
    code, sortie = lancer(["git", "fetch", "origin"])
    if code != 0:
        return f"Impossible de joindre le dépôt distant (pas de connexion ?).\n{sortie}"
    code, _ = lancer(["git", "rev-parse", "--verify", "--quiet", f"origin/{branche}"])
    if code != 0:
        return f"La branche « {branche} » n'existe pas sur le dépôt distant : rien à mettre à jour. Rien n'a été modifié."
    code, sortie = lancer(["git", "pull", "--ff-only", "origin", branche])
    if code != 0:
        return f"Mise à jour refusée par Git (rien n'a été modifié de force) :\n{sortie}"
    texte = ["Mise à jour terminée.", sortie]
    # si les dépendances ont changé, on les réinstalle
    if os.path.exists(os.path.join(RACINE, "package-lock.json")):
        code, sortie = lancer(["npm", "install"])
        texte.append("Dépendances installées." if code == 0 else f"Échec de npm install :\n{sortie}")
    texte.append("Relance le Bureau pour appliquer la mise à jour.")
    return "\n".join(texte)


def interface():
    # tkinter est importé seulement ici : la mise à jour en ligne de commande n'en a pas besoin
    import tkinter as tk
    from tkinter import scrolledtext

    fenetre = tk.Tk()
    fenetre.title("Mise à jour du Bureau des agents")
    fenetre.geometry("560x380")

    zone = scrolledtext.ScrolledText(fenetre, height=14, wrap="word")
    zone.pack(fill="both", expand=True, padx=12, pady=(12, 6))

    def afficher(texte):
        zone.configure(state="normal")
        zone.delete("1.0", "end")
        zone.insert("end", texte)
        zone.configure(state="disabled")

    def lancer_en_fond(fonction):
        boutons_etat = "disabled"
        for b in (bouton_verifier, bouton_maj):
            b.configure(state=boutons_etat)
        afficher("En cours…")

        def travail():
            resultat = fonction()
            fenetre.after(0, lambda: (afficher(resultat), [b.configure(state="normal") for b in (bouton_verifier, bouton_maj)]))

        threading.Thread(target=travail, daemon=True).start()

    cadre = tk.Frame(fenetre)
    cadre.pack(pady=(0, 12))
    bouton_verifier = tk.Button(cadre, text="Vérifier", width=16, command=lambda: lancer_en_fond(verifier))
    bouton_verifier.pack(side="left", padx=6)
    bouton_maj = tk.Button(cadre, text="Mettre à jour", width=16, command=lambda: lancer_en_fond(mettre_a_jour))
    bouton_maj.pack(side="left", padx=6)

    afficher("Clique sur « Vérifier » pour comparer ta copie avec le dépôt.")
    fenetre.mainloop()


if __name__ == "__main__":
    if "--texte" in sys.argv:
        # mode sans fenêtre, pour les tests : python3 scripts/mise-a-jour.py --texte [verifier|maj]
        print(mettre_a_jour() if "maj" in sys.argv else verifier())
    else:
        interface()
