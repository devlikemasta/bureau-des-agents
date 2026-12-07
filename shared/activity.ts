// Les métiers du bureau, et la traduction en français de ce que fait vraiment chaque agent :
// chaque outil de Claude Code devient une action (une icône, une animation, une bulle).
import type { ActKind, MissionStats, OfficeEvent, Role } from './protocol.ts';

export interface RoleInfo {
  /** le nom du métier, tel qu'il s'affiche dans le bureau */
  label: string;
  icon: string;
  color: string;
  /** l'agent Claude Code (subagent_type) qui fait ce métier */
  type: string;
  what: string;
}

export const ROLES: Record<Role, RoleInfo> = {
  // 로컬 수정: 이름(label)과 설명(what)을 한국어로
  chef: { label: '팀장', icon: '⭐', color: '#FF8A3D', type: '', what: '요청을 받아 계획을 세우고, 직원들에게 일을 나눠 주고, 결과물을 하나로 합친다.' },
  recherche: { label: '조사', icon: '🔎', color: '#4FB3FF', type: 'chercheur', what: '인터넷 조사: 경쟁 서비스, 가격, 후기, 소식, 공식 문서.' },
  code: { label: '개발', icon: '💻', color: '#3DDC97', type: 'developpeur', what: '코드, 웹사이트, 스크립트, 자동화. 로그인·DB가 있는 사이트도 만든다 (Spring Boot·MySQL).' },
  design: { label: '디자인', icon: '🎨', color: '#FF6FA8', type: 'designer', what: '보기 좋은 웹페이지, 화면 시안, 그림, 결과물 꾸미기.' },
  redaction: { label: '글쓰기', icon: '✍️', color: '#A98BFF', type: 'redacteur', what: 'SNS 글, 이메일, 블로그 글, 영상 대본, 문서.' },
  analyse: { label: '분석', icon: '📊', color: '#FFC93D', type: 'analyste', what: '숫자, 비교표, 계산, 데이터 파일.' },
  // 로컬 수정: 새 직원 두 명. 자리는 조사 구역 아랫줄 (layout.ts)
  qualite: { label: '기획·검수', icon: '✅', color: '#7FE0D4', type: 'controleur', what: '요구사항 정리(꼭 할 것, 안 할 것, 화면 목록), 완성본이 요구사항대로인지 확인, 테스트 실행, 보안 점검(라이브러리 CVE 스캔 포함).' },
  ops: { label: '운영', icon: '🛠️', color: '#C9A27E', type: 'operateur', what: '배포 준비 파일, 서버·도메인 설정 안내, 모니터링·로그 확인, 백업, 장애 대응 안내서.' },
  // 로컬 수정: 홍보 담당. 자리는 분석 구역 오른쪽 (layout.ts)
  marketing: { label: '홍보', icon: '📣', color: '#B5E655', type: 'marketeur', what: '인스타·스레드·X에서 반응 좋은 홍보 글 레퍼런스 찾기, 무엇이 먹혔는지 분석, 그걸 바탕으로 "직접 만든 사람" 말투의 홍보 글 초안, 첫 유저 모으기.' },
  renfort: { label: '지원', icon: '🤖', color: '#9AA3B5', type: '', what: '따로 떨어진 일을 잠깐 도와준다.' },
};

/**
 * 역할별 모델 (팀 모델 설정이 'auto'일 때 쓴다).
 * 판단이 중요한 일(계획, 검수)은 Opus, 매일 하는 일은 Sonnet, 많이 돌리는 단순 조사는 Haiku.
 */
export const ROLE_MODELS: Record<Role, string> = {
  chef: 'opus',
  recherche: 'haiku',
  code: 'sonnet',
  design: 'sonnet',
  redaction: 'sonnet',
  analyse: 'sonnet',
  qualite: 'opus',
  ops: 'sonnet',
  marketing: 'sonnet',
  renfort: 'sonnet',
};

/** 화면에 보여 줄 역할의 모델 이름 */
export function roleModel(role: Role, teamModel: string, chefModel: string): string {
  if (role === 'chef') return chefModel || 'par défaut';
  if (!teamModel || teamModel === 'auto') return ROLE_MODELS[role];
  if (teamModel === 'inherit') return 'comme Max';
  return teamModel;
}

/** Les outils Claude Code de chaque métier (le chef a tous ceux de la séance). */
export const ROLE_TOOLS: Record<Role, string[]> = {
  chef: ['Agent', 'TodoWrite', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Bash'],
  recherche: ['WebSearch', 'WebFetch', 'Read', 'Glob', 'Grep'],
  // 로컬 수정: 개발 담당에 WebSearch 추가 (Spring Boot·DB 공식 문서를 찾아보게)
  code: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'WebSearch', 'WebFetch'],
  design: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebFetch'],
  redaction: ['Read', 'Write', 'Edit', 'Glob', 'Grep'],
  analyse: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash'],
  // 검수 담당은 테스트·빌드·취약점 스캔을 돌려 봐야 해서 Bash가 있다. 코드를 고치지 말라는 건 지시문(team.ts)으로 막는다.
  // 로컬 수정: 라이브러리 CVE(알려진 보안 구멍)와 고친 버전을 찾아보게 WebSearch·WebFetch 추가
  qualite: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'WebSearch', 'WebFetch'],
  ops: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'WebSearch', 'WebFetch'],
  // 홍보 담당은 인스타·스레드·X 레퍼런스를 에고라이트 브라우저(ego-browser 명령)로 찾아봐서 Bash가 있다.
  // Bash는 ego-browser에만 쓰라는 건 지시문(team.ts)으로 막고, 명령마다 사장의 허락을 받는다.
  marketing: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Bash'],
  renfort: [],
};

/** Ce que veut dire chaque outil, en français (pour la fiche des métiers). */
export const TOOL_INFO: Record<string, string> = {
  Agent: 'appelle un membre de l’équipe', TodoWrite: 'écrit et coche le plan', Read: 'lit un fichier', Write: 'crée un fichier',
  Edit: 'retouche un fichier', Glob: 'cherche des fichiers', Grep: 'cherche dans les fichiers', WebSearch: 'cherche sur internet',
  WebFetch: 'lit une page web', Bash: 'lance une commande',
};

/** Le métier d'un agent, d'après le type d'agent que le chef a appelé. */
export function roleOfType(type: string): Role {
  for (const [role, info] of Object.entries(ROLES) as [Role, RoleInfo][]) if (info.type && info.type === type) return role;
  return 'renfort';
}

/** Les prénoms des robots, par métier (jamais deux fois le même dans une mission). */
export const NAMES: Record<Role, string[]> = {
  chef: ['Max'],
  recherche: ['Iris', 'Hugo', 'Léa', 'Malo', 'Zoé', 'Noé', 'Inès', 'Tom', 'Jade', 'Sacha', 'Lou', 'Nils'],
  code: ['Ada', 'Linus', 'Grace', 'Alan', 'Margaret', 'Dennis'],
  design: ['Frida', 'Coco', 'Henri', 'Sonia', 'Saul'],
  redaction: ['Colette', 'Victor', 'Simone', 'Jules', 'George'],
  analyse: ['Marie', 'Blaise', 'Émilie', 'Gaspard', 'Ada'],
  qualite: ['Deming', 'Kaoru', 'Juran', 'Walter'],
  ops: ['Radia', 'Ken', 'Vint', 'Barbara'],
  marketing: ['Seth', 'Mary', 'David', 'Edward'],
  renfort: ['Bob', 'Lulu', 'Gaston', 'Nina', 'Momo', 'Kiki'],
};

const base = (p: unknown) => (typeof p === 'string' ? p.split(/[\\/]/).filter(Boolean).pop() ?? p : '');
export const cut = (s: unknown, n = 60) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
export const host = (u: unknown) => {
  try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return cut(u, 40); }
};

const MCP_NAMES: Record<string, string> = {
  gmail: 'Gmail', google_drive: 'Google Drive', notion: 'Notion', google_calendar: 'Google Agenda', calendar: 'Google Agenda',
  slack: 'Slack', github: 'GitHub', stripe: 'Stripe', hubspot: 'HubSpot', airtable: 'Airtable',
};

/** Le nom lisible d'un connecteur MCP : mcp__claude_ai_Gmail__search_threads → Gmail */
export function mcpName(tool: string): { server: string; action: string } {
  const parts = tool.split('__');
  const raw = (parts[1] ?? '').replace(/^claude_ai_/, '').replace(/^plugin_[^_]+_/, '');
  const server = MCP_NAMES[raw.toLowerCase()] ?? raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return { server, action: (parts[2] ?? '').replace(/[_-]+/g, ' ') };
}

/** L'action, sa phrase (courte, pour la bulle) et le détail complet (pour le panneau). */
export function describeAct(tool: string, input: Record<string, unknown> | undefined): { kind: ActKind; label: string; detail: string } {
  const i = input ?? {};
  switch (tool) {
    case 'WebSearch': return { kind: 'search', label: `Je cherche « ${cut(i.query, 44)} »`, detail: String(i.query ?? '') };
    case 'WebFetch': return { kind: 'web', label: `Je lis ${host(i.url)}`, detail: String(i.url ?? '') };
    case 'Read': return { kind: 'read', label: `Je lis ${cut(base(i.file_path), 36)}`, detail: String(i.file_path ?? '') };
    case 'Glob': return { kind: 'read', label: 'Je fouille le dossier', detail: String(i.pattern ?? '') };
    case 'Grep': return { kind: 'read', label: `Je cherche « ${cut(i.pattern, 30)} »`, detail: `${i.pattern ?? ''}${i.path ? ' dans ' + i.path : ''}` };
    case 'LS': return { kind: 'read', label: 'Je regarde le dossier', detail: String(i.path ?? '') };
    case 'Write': return { kind: 'write', label: `J’écris ${cut(base(i.file_path), 36)}`, detail: String(i.file_path ?? '') };
    case 'Edit':
    case 'MultiEdit': return { kind: 'edit', label: `Je retouche ${cut(base(i.file_path), 34)}`, detail: String(i.file_path ?? '') };
    case 'NotebookEdit': return { kind: 'edit', label: `Je retouche ${cut(base(i.notebook_path), 34)}`, detail: String(i.notebook_path ?? '') };
    case 'Bash': {
      const c = String(i.command ?? '').replace(/\s+/g, ' ').trim();
      return { kind: 'bash', label: `Je lance ${c.length <= 34 ? `« ${c} »` : cut(i.description || c, 40)}`, detail: String(i.command ?? '') };
    }
    case 'TodoWrite': return { kind: 'plan', label: 'Je mets le plan à jour', detail: '' };
    case 'Skill': return { kind: 'skill', label: `J’applique la méthode ${cut(i.skill ?? i.name, 24)}`, detail: String(i.args ?? '') };
    case 'ToolSearch': return { kind: 'other', label: 'Je cherche le bon outil', detail: String(i.query ?? '') };
  }
  if (tool.startsWith('mcp__')) {
    const { server, action } = mcpName(tool);
    return { kind: 'mcp', label: `Je passe par ${server}`, detail: action };
  }
  return { kind: 'other', label: `J’utilise ${tool}`, detail: '' };
}

export const emptyStats = (): MissionStats => ({ agents: 0, searches: 0, pages: 0, reads: 0, writes: 0, commands: 0 });

/** Les compteurs de la mission (recherches, pages lues…), mis à jour événement par événement. */
export function countStats(s: MissionStats, ev: OfficeEvent) {
  if (ev.k === 'hire') s.agents++;
  if (ev.k !== 'act') return;
  if (ev.kind === 'search') s.searches++;
  else if (ev.kind === 'web') s.pages++;
  else if (ev.kind === 'read') s.reads++;
  else if (ev.kind === 'write' || ev.kind === 'edit') s.writes++;
  else if (ev.kind === 'bash') s.commands++;
}

/** Remplace le chemin du dossier de la mission par « . » partout où il apparaît en entier. */
export function relToFolder(text: string, folder: string): string {
  if (!folder) return text;
  const esc = folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(esc + '(?=$|[/"\'\\s])', 'g'), '.').replace(/(^|[\s"'])\.\//g, '$1');
}

/** La commande telle qu'elle sera lancée, juste rendue lisible (le dossier de la mission devient « . »). Rien n'est caché. */
export function readableCommand(cmd: unknown, folder: string): string {
  return relToFolder(String(cmd ?? ''), folder).trim().replace(/^cd\s+(?:"\."|'\.'|\.)\s*&&\s*/, '');
}

const FULL_MAX = 72;

/**
 * La demande de permission : la phrase de la bulle, le détail complet, et `full`
 * (vrai seulement si la bulle montre toute l'action : on peut alors répondre directement dans la bulle).
 */
export function permissionText(tool: string, input: Record<string, unknown> | undefined, folder: string): { label: string; detail: string; full: boolean } {
  const i = input ?? {};
  if (tool === 'Bash') {
    const c = readableCommand(i.command, folder);
    const full = c.length > 0 && c.length <= FULL_MAX && !c.includes('\n');
    return { label: `Je peux lancer « ${full ? c : cut(c, 48)} » ?`, detail: c, full };
  }
  if (tool === 'Write' || tool === 'Edit' || tool === 'MultiEdit' || tool === 'NotebookEdit') {
    const raw = String(i.file_path ?? i.notebook_path ?? '');
    const rel = relToFolder(raw, folder);
    const inside = !!folder && raw.startsWith(folder + '/') && !rel.includes('..');
    return { label: `Je peux ${tool === 'Write' ? 'écrire' : 'modifier'} ${inside ? rel : raw} ?`, detail: raw, full: inside && rel.length <= FULL_MAX };
  }
  if (tool === 'WebFetch') return { label: `Je peux lire ${host(i.url)} ?`, detail: String(i.url ?? ''), full: false };
  const detail = relToFolder(JSON.stringify(i, null, 2), folder);
  const clipped = detail.length > 1500 ? detail.slice(0, 1499) + '…' : detail;
  if (tool.startsWith('mcp__')) {
    const { server, action } = mcpName(tool);
    return { label: `Je peux passer par ${server} (${action}) ?`, detail: clipped, full: false };
  }
  return { label: `Je peux utiliser ${tool} ?`, detail: clipped, full: false };
}
