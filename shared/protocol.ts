// Le contrat entre le bureau (navigateur) et le pont (serveur Node qui pilote Claude Code).
// Tout passe par une seule connexion WebSocket, en JSON. Syntaxe « effaçable » uniquement :
// ce fichier est lu tel quel par Node (sans compilation) et par Vite.

/** Les métiers du bureau. « chef » = l'agent principal, celui à qui tu parles. */
export type Role = 'chef' | 'recherche' | 'code' | 'design' | 'redaction' | 'analyse' | 'renfort';

/** Ce que fait un agent à un instant : sert à l'animation, à l'icône et à la bulle. */
export type ActKind = 'search' | 'web' | 'read' | 'write' | 'edit' | 'bash' | 'plan' | 'skill' | 'mcp' | 'other';

export interface PlanItem { text: string; status: 'pending' | 'in_progress' | 'completed' }

/** Un fichier produit par l'équipe, dans le dossier de la mission. */
export interface FileInfo { path: string; name: string; ext: string; size: number; at: number; by: string }

export interface MissionStats { agents: number; searches: number; pages: number; reads: number; writes: number; commands: number }

export type MissionStatus = 'working' | 'done' | 'stopped' | 'error';

export interface MissionInfo {
  id: string;
  title: string;
  prompt: string;
  /** le dossier de la mission, sur ton ordinateur */
  folder: string;
  createdAt: number;
  endedAt?: number;
  /** temps de travail cumulé (toutes les reprises comprises) */
  workMs: number;
  status: MissionStatus;
  sessionId?: string;
  model?: string;
  stats: MissionStats;
  files: FileInfo[];
  /** le dernier message du chef, une fois la mission rendue */
  final?: string;
}

/**
 * Ce qui se passe dans le bureau. `who` vaut « chef » ou l'identifiant d'un agent de l'équipe
 * (l'identifiant de l'appel Agent qui l'a fait venir).
 */
export type OfficeEvent =
  | { k: 'start'; text: string }
  | { k: 'init'; model: string; auth: string }
  | { k: 'think'; who: string }
  | { k: 'typing'; who: string; text: string }
  | { k: 'say'; who: string; text: string }
  | { k: 'plan'; items: PlanItem[] }
  | { k: 'hire'; id: string; role: Role; type: string; name: string; task: string; prompt: string }
  | { k: 'act'; who: string; id: string; kind: ActKind; tool: string; label: string; detail: string }
  | { k: 'act_done'; who: string; id: string; ok: boolean }
  /** le rapport qu'un agent rend au chef */
  | { k: 'report'; who: string; text: string }
  /** un agent a fini son travail et quitte son poste */
  | { k: 'leave'; who: string; ok: boolean; tokens: number; tools: number; ms: number }
  | { k: 'file'; file: FileInfo; isNew: boolean }
  /** full = la bulle montre l'action en entier (sinon, on répond dans le panneau, où tout est affiché) */
  | { k: 'ask'; who: string; requestId: string; tool: string; label: string; detail: string; full: boolean }
  | { k: 'ask_done'; requestId: string; allow: boolean; cancelled?: boolean }
  | { k: 'end'; ok: boolean; text: string; ms: number; stopped?: boolean }
  | { k: 'error'; message: string };

/** Un événement daté, tel qu'il est enregistré. */
export interface Logged { at: number; ev: OfficeEvent }

export interface ClaudeInfo { found: boolean; version?: string; path?: string }

/** Un modèle que Mistral Vibe propose : value est l'identifiant à donner, name le nom affiché. */
export interface VibeModel { value: string; name: string }

/** Mistral Vibe (le serveur ACP vibe-acp) : même forme que ClaudeInfo, plus la liste de ses modèles. */
export type VibeInfo = ClaudeInfo & { models?: VibeModel[] };

/** Une version enregistrée d'un fichier rendu (à chaque modification par l'équipe). */
export interface VersionInfo { id: string; at: number; size: number; by: string }

/** Un passage d'un agent au bureau (pour l'historique de l'équipe). */
export interface TeamEntry {
  missionId: string;
  missionTitle: string;
  at: number;
  id: string;
  name: string;
  role: Role;
  task: string;
  status: 'working' | 'done' | 'failed';
  tools: number;
  tokens: number;
  ms: number;
  report: string;
}

export interface Settings {
  /** le cerveau du chef : '' = le modèle par défaut de Claude Code */
  chefModel: string;
  /** le cerveau de l'équipe : sonnet, haiku, opus, fable ou inherit (le même que le chef) */
  teamModel: string;
  /** le mode des permissions ; null = « demander à chaque projet » (Max le demande au lancement) */
  mode: Mode | null;
  /** vrai quand la question du mode a été posée à l'ouverture du bureau (une seule fois) */
  modeAsked: boolean;
  /** le moteur d'agents : Claude Code (abonnement Claude) ou Mistral Vibe (compte Mistral) */
  engine: 'claude' | 'vibe';
  /** le modèle de Vibe pour le chef et l'équipe : '' = le modèle par défaut de Vibe */
  vibeModel: string;
  /** vrai quand l'utilisateur a coché « Retenir mon choix » : Max ne demande plus le moteur */
  engineRemembered: boolean;
}

/**
 * Les modes des permissions, comme dans Claude Code.
 * manuel : elle demande pour chaque action · accepter : elle écrit les fichiers seule, demande pour les commandes ·
 * automatique : elle décide seule dans le dossier de la mission · ignorer : elle fait tout, sans rien demander.
 */
export type Mode = 'manuel' | 'accepter' | 'automatique' | 'ignorer';

/** Les modes, avec le nom et la phrase affichés dans le bureau. */
export const MODE_OPTIONS: { mode: Mode; nom: string; texte: string }[] = [
  { mode: 'manuel', nom: 'Manuel', texte: 'elle demande pour chaque action' },
  { mode: 'accepter', nom: 'Accepter les modifications', texte: 'elle écrit les fichiers seule, demande pour les commandes' },
  { mode: 'automatique', nom: 'Automatique', texte: 'elle décide seule dans le dossier de la mission' },
  { mode: 'ignorer', nom: 'Ignorer les permissions', texte: 'elle fait tout sans rien demander (missions de confiance)' },
];

export interface Quota { fiveHour: number; resetsAt: number | null }

// ── Navigateur → serveur ──
export type ClientMsg =
  | { t: 'start'; prompt: string }
  | { t: 'say'; text: string }
  | { t: 'stop' }
  | { t: 'answer'; requestId: string; allow: boolean }
  | { t: 'new' }
  | { t: 'open'; missionId: string; file?: string }
  /** ouvre le dossier du bureau (ou son règlement) */
  | { t: 'open_root'; rules?: boolean }
  | { t: 'read'; missionId: string; file: string; version?: string }
  | { t: 'versions'; missionId: string; file: string }
  | { t: 'team_history' }
  | { t: 'replay'; missionId: string }
  | { t: 'settings'; settings: Partial<Settings> };

// ── Serveur → navigateur ──
export type ServerMsg =
  | { t: 'hello'; claude: ClaudeInfo; vibe: VibeInfo; dir: string; settings: Settings; quota: Quota | null; missions: MissionInfo[]; current: { mission: MissionInfo; log: Logged[] } | null; build?: string }
  | { t: 'mission'; mission: MissionInfo }
  | { t: 'ev'; missionId: string; at: number; ev: OfficeEvent }
  | { t: 'closed'; missionId: string }
  | { t: 'replay'; mission: MissionInfo; log: Logged[] }
  | { t: 'file_text'; missionId: string; file: string; text: string; truncated: boolean; version?: string }
  | { t: 'versions'; missionId: string; file: string; list: VersionInfo[] }
  | { t: 'team_history'; entries: TeamEntry[] }
  | { t: 'quota'; quota: Quota }
  | { t: 'settings'; settings: Settings }
  | { t: 'vibe_models'; models: VibeModel[] }
  | { t: 'toast'; kind: 'info' | 'error'; text: string };
