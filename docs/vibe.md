# Le moteur Mistral Vibe

**Il suffit d'un seul moteur.** Tu peux utiliser le bureau avec Claude Code seul, avec Mistral Vibe seul, ou
avec les deux. Si le moteur choisi dans les réglages n'est pas installé, le bureau utilise automatiquement celui
qui l'est. Les réglages ne proposent que les moteurs installés.

Le Bureau des agents peut travailler avec deux moteurs : **Claude Code** (par défaut) et **Mistral Vibe**.
Le choix se fait dans les réglages du bureau, section « Le moteur ». Le moteur Vibe utilise ton compte
Mistral (connexion par `vibe --setup`), pas une clé API : toute `MISTRAL_API_KEY` est retirée de
l'environnement du processus, comme le moteur Claude retire ses clés API.

## Installation

```bash
curl -LsSf https://mistral.ai/vibe/install.sh | bash   # ou : pip install mistral-vibe
vibe --setup                                           # connexion à ton compte Mistral
```

Le bureau cherche la commande `vibe-acp` (sur le PATH, dans `~/.local/bin`, `/opt/homebrew/bin`,
`/usr/local/bin`, ou dans la variable `VIBE_ACP_BIN`). Au démarrage, la console indique si elle est trouvée.

## Ce qui change par rapport à Claude Code

Le pont `server/vibe.ts` parle **ACP** (Agent Client Protocol, JSON-RPC 2.0 sur stdio) avec `vibe-acp`.
Il produit les mêmes événements que `server/claude.ts`, donc l'interface ne voit pas le moteur.

| Sujet | Claude Code | Mistral Vibe |
|---|---|---|
| Lancement | `claude -p --input-format stream-json …` | `vibe-acp`, puis `initialize`, `session/new` |
| Consignes du chef | `--append-system-prompt` | fichier `AGENTS.md` dans le dossier de la mission |
| Membres de l'équipe | `--agents` (sous-agents nommés, outils par métier) | outil `agents.spawn` (agent « generic ») ; l'étiquette `[code]`, `[recherche]`… en début de consigne désigne le métier |
| Permissions | `control_request` / `control_response` | `session/request_permission` avec les options `allow_once` / `reject_once` |
| Interruption | `control_request` `interrupt` | notification `session/cancel` |
| Reprise | `--resume <session_id>` | `session/load` avec l'identifiant de session |
| Modèle | `--model` | `session/set_config_option` (`model`) |
| Mode | `--permission-mode` | `session/set_mode` : `ask` (demande avant chaque action à risque) ou `accept-edits` |

## Limites connues

- **Pas de profils d'agents par métier.** Les fichiers `.vibe/agents/*.toml` ne sont pas chargés dans une
  session ACP (vérifié avec `vibe-acp` 3.1.0 : la session ne voit pas les agents du projet, même dans un
  dossier de confiance). Les métiers sont donc décrits dans `AGENTS.md`, et chaque délégation commence par
  une étiquette de métier. Si le chef oublie l'étiquette, le membre est affiché comme « Renfort ».
- **Pas d'outils par membre.** Chaque membre a les outils de Vibe, pas seulement ceux de son métier.
- **Pas de modèle par membre.** Le réglage « modèle Vibe » s'applique au chef.
- **Délégation asynchrone.** `agents.spawn` rend la main tout de suite ; le bureau considère qu'un membre a fini
  quand le chef termine son attente (`self.wait`) ou quand le tour se termine.
- **Pas de rapport structuré par membre.** Le texte final du chef fait office de rapport. Les tokens et le coût
  par membre ne sont pas remontés (affichés à 0).
- **Pas de jauge de quota.** Vibe ne remonte pas les limites d'abonnement 5 h ; la jauge reste celle de Claude.
- **Pas de deltas de texte token par token.** L'effet de frappe est reconstruit à partir des morceaux reçus.
- **Confiance du dossier.** Vibe ne charge `AGENTS.md` qu'après accord sur le dossier. Au premier lancement
  d'une mission, le bureau donne cet accord dans un processus éphémère (`trustFolder`), puis démarre la
  vraie séance. La décision est enregistrée dans `~/.vibe/trusted_folders.toml` par Vibe lui-même.
- **Journal de diagnostic.** `BUREAU_VIBE_TRACE=/chemin/fichier.jsonl` enregistre tous les messages JSON-RPC
  (entrants et sortants) pour comprendre un blocage. Ne pas laisser activé en usage courant.

## Tests réalisés

Sur un `vibe-acp` 3.1.0 installé localement, avec un compte Mistral connecté :

1. Un tour simple renvoie son texte et `end_turn`.
2. Écriture de fichier en mode `accept-edits` : l'outil `Write` est annoncé, le fichier est créé.
3. Permission en mode `ask` : la demande arrive avec le nom et le détail de la commande ; « oui » lance la
   commande, « non » la refuse et l'agent continue.
4. Délégation : `agents.spawn` puis `self.wait` ; le fichier est créé par le membre ; le chef confirme.
5. Reprise : une seconde session, ouverte avec l'identifiant de la première, retrouve l'information donnée
   au premier tour.
6. Interruption pendant un tour : `session/cancel` ; le bridge renvoie `ok: false`, `cancelled`.
7. Démarrage du serveur du bureau : la console affiche Claude Code et Mistral Vibe détectés.

Non testé : une mission complète dans l'interface (clic, bulles, reprise après redémarrage du serveur),
le réglage du modèle Vibe, et la non-régression d'une mission Claude Code complète (les modifications
côté Claude se limitent au branchement de l'interface d'exécution et ont été vérifiées par la compilation).

## Fichiers

- `server/vibe.ts` : le pont ACP, la sonde de confiance, la traduction en événements du bureau.
- `server/team_vibe.ts` : écrit `AGENTS.md` (le chef, puis les métiers).
- `server/engine.ts` : l'interface commune aux deux moteurs.
- `server/bureau.ts` : choix du moteur au lancement d'une séance.
