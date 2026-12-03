// L'équipe du bureau, pour le moteur Mistral Vibe.
//
// Vibe lit ses consignes de projet dans AGENTS.md (à la racine du dossier de la mission). Les agents
// personnalisés (.vibe/agents) ne sont pas chargés dans une session ACP : on n'en écrit donc pas. À la place :
//   - le chef reçoit ses consignes, qui décrivent l'équipe et la façon de la appeler ;
//   - chaque membre est lancé avec l'outil `agents.spawn` (agent « generic ») ; sa consigne commence par une
//     étiquette de métier, « [code] », « [recherche]… », et AGENTS.md décrit le rôle de chaque étiquette.
// Limite connue : pas de liste d'outils propre à chaque membre (tous ont les outils de Vibe).
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROLES } from '../shared/activity.ts';
import type { Mode, Settings } from '../shared/protocol.ts';
import { chefPrompt, COMMON, TEAM } from './team.ts';

/** Les étiquettes de métier que le chef met au début de chaque délégation. */
export const TEAM_TAGS: Record<string, string> = {
  recherche: 'chercheur (recherches sur internet, sources)',
  code: 'développeur (code, sites, scripts, ce qui se lance et se teste)',
  design: 'designer (pages web soignées, visuels HTML/CSS/SVG)',
  redaction: 'rédacteur (textes, posts, e-mails, rapports rédigés)',
  analyse: 'analyste (chiffres, tableaux, comparatifs, calculs)',
};

/** Les consignes du chef, adaptées à Vibe : il délègue avec agents.spawn et tient son plan avec todo. */
export function chefPromptVibe(rules: string, mode: Mode | null = null): string {
  return chefPrompt(rules, mode)
    .replace('(outil Agent, paramètre subagent_type)', '(outil agents.spawn, consigne commençant par l’étiquette du métier, par exemple « [code] »)')
    .replace('avec l\'outil Agent', 'avec l\'outil agents.spawn')
    .replace('plusieurs appels Agent', 'plusieurs appels agents.spawn')
    .replace(/TodoWrite/g, 'todo');
}

/** La section « équipe » d'AGENTS.md : chaque étiquette, et la consigne du métier. */
function teamSection(): string {
  const roles = TEAM.map((m) => {
    const tag = ROLES[m.role].type;
    return `### [${tag}] — ${TEAM_TAGS[tag] ?? m.description}\n${m.prompt}\n`;
  }).join('\n');
  return `## L’équipe\nQuand une consigne commence par une étiquette entre crochets, tu es ce membre : applique le rôle ci-dessous, et rends ton travail à ton chef (le texte de ta réponse finale).\n\n${roles}\n${COMMON}\n`;
}

/** Écrit les consignes de la mission (AGENTS.md) : le chef, puis l'équipe. Le mode ne règle que l'autonomie du chef. */
export function writeVibeTeam(missionFolder: string, settings: Settings, rules: string): void {
  const body = `${chefPromptVibe(rules, settings.mode).trim()}\n\n${teamSection()}`;
  writeFileSync(path.join(missionFolder, 'AGENTS.md'), body, 'utf-8');
}
