// Le moteur Mistral Vibe : le pont vers `vibe-acp`, le serveur ACP (Agent Client Protocol) de Vibe.
// C'est l'équivalent de claude.ts pour le moteur Mistral. Même contrat : le bureau reçoit les mêmes
// événements, qu'il s'agisse de Claude Code ou de Vibe.
//
// Le protocole est du JSON-RPC 2.0, un message par ligne, sur l'entrée/sortie standard de `vibe-acp` :
//   - on envoie des requêtes (initialize, session/new, session/prompt…) et on attend leur réponse ;
//   - Vibe envoie des notifications `session/update` (texte, outils, plan…) ;
//   - pour chaque action à risque, Vibe envoie une requête `session/request_permission` et attend notre réponse.
// Il tourne avec le compte Mistral connecté à Vibe : on retire les clés API de son environnement pour qu'il
// ne bascule jamais en facturation à l'usage.
import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { describeAct, permissionText, roleOfType, ROLES, cut } from '../shared/activity.ts';
import type { OfficeEvent, PlanItem, Role, VibeModel } from '../shared/protocol.ts';
import type { EngineNorm, EngineProc, TurnResult } from './engine.ts';

const PROTOCOL_VERSION = 1;
const CLIENT_NAME = 'bureau-des-agents';

export interface VibeBinary { path: string; version: string }

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 15000 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

/** Trouve l'exécutable `vibe-acp` (le serveur ACP installé avec Mistral Vibe). */
export async function findVibe(): Promise<VibeBinary | null> {
  const home = os.homedir();
  const fromPath = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, 'vibe-acp'));
  const candidates = [process.env.VIBE_ACP_BIN, ...fromPath, path.join(home, '.local/bin/vibe-acp'), '/opt/homebrew/bin/vibe-acp', '/usr/local/bin/vibe-acp'];
  for (const c of new Set(candidates.filter((x): x is string => !!x))) {
    if (!existsSync(c)) continue;
    try {
      const out = await run(c, ['--version']);
      return { path: c, version: out.trim().split(/\s+/).pop() ?? out.trim() };
    } catch { /* on essaie le suivant */ }
  }
  return null;
}

/**
 * Les modèles que Vibe propose : session/new les déclare dans configOptions. Une session jetable, dans un dossier
 * temporaire, lancée puis arrêtée. Liste vide si Vibe ne répond pas dans les 30 secondes.
 */
export function listVibeModels(bin: string): Promise<VibeModel[]> {
  return new Promise((resolve) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'bureau-vibe-'));
    const p = spawn(bin, [], { cwd: dir, stdio: ['pipe', 'pipe', 'ignore'] });
    const attente = new Map<number, (m: Json) => void>();
    let buf = '';
    let id = 0;
    const fin = (liste: VibeModel[]) => {
      clearTimeout(minuteur);
      p.kill();
      rmSync(dir, { recursive: true, force: true });
      resolve(liste);
    };
    const minuteur = setTimeout(() => fin([]), 30_000);
    p.on('error', () => fin([]));
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const ligne = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const m = JSON.parse(ligne) as Json;
          const f = m.id !== undefined ? attente.get(m.id) : undefined;
          if (f) { attente.delete(m.id); f(m); }
        } catch { /* une ligne qui n'est pas du JSON : on l'ignore */ }
      }
    });
    const req = (method: string, params: Json) => new Promise<Json>((ok) => {
      const n = ++id;
      attente.set(n, ok);
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
    });
    (async () => {
      await req('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: CLIENT_NAME, version: '0.1.0' } });
      const s = await req('session/new', { cwd: dir, mcpServers: [] });
      const opt = ((s.result?.configOptions ?? []) as Json[]).find((c) => c.id === 'model');
      fin(((opt?.options ?? []) as Json[]).map((o) => ({ value: String(o.value), name: String(o.name ?? o.value) })));
    })().catch(() => fin([]));
  });
}

/** Les modes d'approbation de Vibe : « ask » demande avant chaque action à risque. */
export type VibeMode = 'ask' | 'accept-edits';

export interface VibeOptions {
  bin: string;
  cwd: string;
  mode: VibeMode;
  model?: string;
  resume?: string;
}

/** Correspondance entre les noms d'outils Vibe et ceux que comprend le bureau (shared/activity.ts). */
const TOOL_NAMES: Record<string, string> = {
  read_file: 'Read', write_file: 'Write', edit: 'Edit', bash: 'Bash', grep: 'Grep',
  web_search: 'WebSearch', web_fetch: 'WebFetch', todo: 'TodoWrite', skill: 'Skill', task: 'Agent',
};

type Json = Record<string, any>;

/**
 * La mémoire d'un tour de Vibe : ce qu'il a fait, qui est au travail, ce qui attend une réponse.
 * Elle a la même forme que le Normalizer de Claude Code (voir server/engine.ts).
 */
class VibeNorm implements EngineNorm {
  started = false;
  sessionId = '';
  readonly present = new Set<string>();
  readonly writers = new Map<string, string>();
  private pendingPerms = new Map<string, { rpcId: number | string; options: Json[]; input: unknown }>();
  private names: Set<string>;
  private chefText = '';
  private lastSay = '';
  private thinking = false;
  private typingSentAt = 0;
  private subStart = new Map<string, number>();
  private toolWho = new Map<string, string>();
  private subIds = new Set<string>();
  /** les appels d'outils déjà annoncés : une demande d'autorisation renvoie vers l'un d'eux */
  private calls = new Map<string, { name: string; input: Record<string, unknown> }>();

  private emit: (ev: OfficeEvent) => void;
  private folder: string;
  private respond: (rpcId: number | string, result: unknown) => void;

  constructor(emit: (ev: OfficeEvent) => void, folder: string, names: Set<string>, respond: (rpcId: number | string, result: unknown) => void) {
    this.emit = emit;
    this.folder = folder;
    this.names = names;
    this.respond = respond;
  }

  handle(): string | null { return null; } // Vibe n'envoie pas de demandes au format Claude : tout passe par request_permission

  inputOf(requestId: string) { return this.pendingPerms.get(requestId)?.input; }
  hasRequest(requestId: string) { return this.pendingPerms.has(requestId); }
  pendingRequests() { return [...this.pendingPerms.keys()]; }
  forgetRequest(requestId: string) {
    const p = this.pendingPerms.get(requestId);
    if (!p) return;
    this.pendingPerms.delete(requestId);
    this.respond(p.rpcId, { outcome: { outcome: 'cancelled' } });
  }

  private pickName(role: Role) {
    const name = ROLES[role].label + ' ' + (this.names.size + 1);
    this.names.add(name);
    return name;
  }

  /** Une nouvelle session (ou reprise) : on annonce le modèle. */
  begin(sessionId: string, model: string) {
    this.started = true;
    this.sessionId = sessionId;
    this.emit({ k: 'init', model, auth: 'account' });
  }

  /** Les morceaux de texte du chef : on affiche la frappe, puis le texte complet quand un outil démarre. */
  chefChunk(text: string) {
    this.chefText += text;
    const now = Date.now();
    if (now - this.typingSentAt > 120) {
      this.typingSentAt = now;
      this.emit({ k: 'typing', who: 'chef', text: this.chefText });
    }
  }

  thought() {
    if (this.thinking) return;
    this.thinking = true;
    this.emit({ k: 'think', who: 'chef' });
  }

  /** Vide le texte du chef en cours (avant un outil, ou à la fin du tour). */
  flushChef() {
    this.thinking = false;
    const text = this.chefText.trim();
    this.chefText = '';
    if (text) { this.lastSay = text; this.emit({ k: 'say', who: 'chef', text }); }
  }

  /** Le texte final du tour (le dernier message du chef). */
  finalText() { return this.lastSay; }

  toolStarted(u: Json) {
    const id = String(u.toolCallId ?? '');
    const meta = (u._meta ?? {}) as Json;
    // l'outil de recherche d'outils de Vibe n'intéresse pas le bureau
    if (meta.tool_name === 'search_tool_functions') return;
    if (meta.effect_kind === 'subagent') {
      this.flushChef();
      const task = String(meta.task ?? '');
      const role = roleFromTag(task);
      const type = ROLES[role].type || 'generic';
      this.present.add(id);
      this.subIds.add(id);
      this.subStart.set(id, Date.now());
      this.emit({ k: 'hire', id, role, type, name: this.pickName(role), task: cut(stripTag(task) || ROLES[role].label, 48), prompt: cut(stripTag(task), 2000) });
      return;
    }
    // attendre les membres de l'équipe : quand l'attente se termine, ils ont rendu leur travail
    if (meta.tool_name === 'self.wait') this.flushChef();
    this.flushChef();
    const name = TOOL_NAMES[String(meta.tool_name ?? '')] ?? String(meta.tool_name ?? u.title ?? 'outil');
    const input = toolInput(name, u.rawInput);
    const who = 'chef';
    this.toolWho.set(id, who);
    this.calls.set(id, { name, input });
    const { kind, label, detail } = describeAct(name, input);
    if ((name === 'Write' || name === 'Edit') && typeof input.file_path === 'string') this.writers.set(input.file_path, who);
    this.emit({ k: 'act', who, id, kind, tool: name, label, detail });
  }

  toolUpdated(u: Json) {
    const id = String(u.toolCallId ?? '');
    if (u.status !== 'completed' && u.status !== 'failed') return;
    const ok = u.status === 'completed';
    // le lancement d'un membre (agents.spawn) finit tout de suite : il travaille encore, on ne le fait pas partir
    if (this.subIds.has(id)) { this.subIds.delete(id); return; }
    const meta = (u._meta ?? {}) as Json;
    if (meta.tool_name === 'self.wait' && ok) this.leaveAll(true);
    if (this.toolWho.has(id)) this.emit({ k: 'act_done', who: 'chef', id, ok });
  }

  /** Les membres encore au travail quittent le bureau (fin d'attente, fin de tour). */
  leaveAll(ok: boolean) {
    for (const id of [...this.present]) {
      this.present.delete(id);
      this.emit({ k: 'leave', who: id, ok, tokens: 0, tools: 0, ms: Date.now() - (this.subStart.get(id) ?? Date.now()) });
    }
  }

  plan(entries: Json[]) {
    const items: PlanItem[] = entries.map((e) => ({
      text: cut(e.content ?? '', 90),
      status: e.status === 'completed' ? 'completed' : e.status === 'in_progress' ? 'in_progress' : 'pending',
    }));
    this.emit({ k: 'plan', items });
  }

  /** Une demande d'autorisation venue de Vibe : on la montre au bureau, la réponse viendra plus tard. */
  permission(rpcId: number | string, params: Json) {
    const call = (params.toolCall ?? {}) as Json;
    const requestId = `perm-${String(rpcId)}`;
    const known = this.calls.get(String(call.toolCallId ?? ''));
    const meta = (call._meta ?? {}) as Json;
    const name = known?.name ?? TOOL_NAMES[String(meta.tool_name ?? '')] ?? String(meta.tool_name ?? call.title ?? 'outil');
    const input = known?.input ?? toolInput(name, call.rawInput);
    const options = Array.isArray(params.options) ? params.options : [];
    this.pendingPerms.set(requestId, { rpcId, options, input });
    const { label, detail, full } = permissionText(name, input, this.folder);
    this.emit({ k: 'ask', who: 'chef', requestId, tool: name, label, detail, full });
  }

  /** La réponse du bureau : on choisit l'option « une fois » qui correspond. */
  answer(requestId: string, allow: boolean) {
    const p = this.pendingPerms.get(requestId);
    if (!p) return;
    this.pendingPerms.delete(requestId);
    const kind = allow ? 'allow_once' : 'reject_once';
    const option = p.options.find((o) => o.kind === kind) ?? p.options[0];
    if (!option) { this.respond(p.rpcId, { outcome: { outcome: 'cancelled' } }); return; }
    this.respond(p.rpcId, { outcome: { outcome: 'selected', optionId: option.optionId } });
  }

  reset() { this.chefText = ''; this.thinking = false; this.lastSay = ''; this.typingSentAt = 0; this.calls.clear(); }
}

/** Le rôle d'un membre, lu dans l'étiquette « [recherche] », « [code]… » que le chef met au début de la consigne. */
const ROLE_TAGS: Record<string, Role> = { recherche: 'recherche', chercheur: 'recherche', code: 'code', developpeur: 'code', design: 'design', designer: 'design', redaction: 'redaction', redacteur: 'redaction', analyse: 'analyse', analyste: 'analyse' };
export function roleFromTag(task: string): Role {
  const m = /^\s*\[([a-zéèàç]+)\]/i.exec(task);
  return (m && ROLE_TAGS[m[1].toLowerCase()]) || 'renfort';
}
function stripTag(task: string): string {
  return task.replace(/^\s*\[[^\]]+\]\s*/, '');
}

/** Les arguments des outils, rendus dans la forme que comprend le bureau (chemins, commandes…). */
function toolInput(name: string, raw: unknown): Record<string, unknown> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Json;
  const out: Record<string, unknown> = { ...r };
  if (r.path && !r.file_path) out.file_path = r.path;
  if (r.file_path === undefined && typeof r.filePath === 'string') out.file_path = r.filePath;
  if (name === 'Bash' && r.command === undefined && typeof r.cmd === 'string') out.command = r.cmd;
  if (name === 'Grep' && r.pattern === undefined && typeof r.query === 'string') out.pattern = r.query;
  if (name === 'WebSearch' && r.query === undefined && typeof r.pattern === 'string') out.query = r.pattern;
  if (name === 'TodoWrite' && Array.isArray(r.todos)) out.todos = r.todos;
  return out;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c: Json) => (c?.content?.type === 'text' ? String(c.content.text ?? '') : c?.type === 'text' ? String(c.text ?? '') : '')).join('\n');
  }
  return '';
}

/**
 * Donne la confiance au dossier de la mission (si elle manque), dans un processus éphémère.
 * Vibe ne tient compte de la confiance qu'au démarrage d'un processus : d'où le second lancement.
 */
export function trustFolder(bin: string, cwd: string, env: () => NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, [], { cwd, env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
    const waiting = new Map<number, (v: Json) => void>();
    let nextId = 1;
    const send = (method: string, params: Json) => new Promise<Json>((res) => {
      const id = nextId++;
      waiting.set(id, res);
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
    const finish = (err?: Error) => { p.kill('SIGTERM'); err ? reject(err) : resolve(); };
    p.on('error', (e) => finish(e));
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      let m: Json;
      try { m = JSON.parse(line); } catch { return; }
      if (m.id !== undefined && m.method === undefined) waiting.get(Number(m.id))?.(m.result ?? {});
    });
    (async () => {
      await send('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: CLIENT_NAME, version: '0.1.0' } });
      const res = await send('session/new', { cwd, mcpServers: [] });
      const trust = res._meta?.workspace_trust ?? res.field_meta?.workspace_trust;
      if (trust?.status === 'untrusted') await send('_trust/decision', { sessionId: res.sessionId, cwd, decision: 'trust_cwd' });
      finish();
    })().catch((e) => finish(e instanceof Error ? e : new Error(String(e))));
  });
}

/** Le processus Vibe d'une mission : un `vibe-acp` qui parle JSON-RPC sur stdio. */
export class VibeProcess implements EngineProc {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private stderr = '';
  private exited = false;
  private nextId = 1;
  private waiting = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  private sessionId = '';
  private queue: Promise<void> = Promise.resolve();
  private ready: Promise<void> = Promise.resolve();
  private turnStarted = 0;
  private opts: VibeOptions;
  private onResult: (r: TurnResult) => void;
  private onExit: (code: number | null, signal: string | null, stderr: string) => void;
  /** l'état du tour, lu par bureau.ts comme le Normalizer de Claude Code */
  readonly norm: VibeNorm;

  constructor(
    opts: VibeOptions,
    handlers: { emit: (ev: OfficeEvent) => void; onResult: (r: TurnResult) => void; onExit: (code: number | null, signal: string | null, stderr: string) => void },
    names: Set<string>,
  ) {
    this.opts = opts;
    this.onResult = handlers.onResult;
    this.onExit = handlers.onExit;
    this.norm = new VibeNorm(handlers.emit, opts.cwd, names, (id, result) => this.reply(id, result));
  }

  get alive() { return !!this.proc && !this.exited; }

  start() {
    // Vibe ne lit les consignes du projet (AGENTS.md) qu'après accord sur le dossier : on le donne d'abord
    // dans un processus éphémère, puis on démarre la vraie séance, qui voit le dossier comme confiance.
    this.ready = trustFolder(this.opts.bin, this.opts.cwd, () => this.env())
      .then(() => this.launch())
      .then(() => this.boot())
      .catch((e) => {
        this.stderr += String(e instanceof Error ? e.message : e);
        this.stop();
        throw e;
      });
    this.ready.catch(() => { /* l'erreur est déjà remontée par onExit */ });
  }

  private env(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, BUREAU_DES_AGENTS: '1' };
    // le compte Mistral connecté à Vibe, pas une clé API : on les retire toutes
    for (const k of ['MISTRAL_API_KEY', 'VIBE_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']) delete env[k];
    return env;
  }

  /** Lance le processus vibe-acp de la séance et branche ses flux. */
  private launch() {
    const p = spawn(this.opts.bin, [], { cwd: this.opts.cwd, env: this.env(), stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = p;
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      if (!line.trim()) return;
      let m: Json;
      try { m = JSON.parse(line); } catch { return; }
      this.dispatch(m);
    });
    p.stderr.on('data', (b: Buffer) => { this.stderr = (this.stderr + b.toString()).slice(-4000); });
    const done = (code: number | null, signal: string | null) => {
      if (this.exited) return;
      this.exited = true;
      for (const w of this.waiting.values()) w.reject(new Error('vibe-acp s’est arrêté'));
      this.waiting.clear();
      this.onExit(code, signal, this.stderr);
    };
    p.on('close', (code, signal) => done(code, signal));
    p.on('error', (e) => { this.stderr += String(e); done(1, null); });
    p.stdin.on('error', () => { /* processus déjà parti : « close » s'en charge */ });
  }

  /** Le démarrage : initialize, puis une session neuve (ou reprise), le mode et le modèle. */
  private async boot() {
    const o = this.opts;
    await this.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: CLIENT_NAME, version: '0.1.0' } });
    let res: Json;
    if (o.resume) {
      res = await this.request('session/load', { cwd: o.cwd, sessionId: o.resume, mcpServers: [] });
      this.sessionId = o.resume;
    } else {
      res = await this.request('session/new', { cwd: o.cwd, mcpServers: [] });
      this.sessionId = String(res.sessionId ?? '');
    }
    // La confiance du dossier : Vibe ne charge les agents du projet (.vibe/) qu'après accord.
    const trust = res._meta?.workspace_trust ?? res.field_meta?.workspace_trust;
    if (trust && trust.status === 'untrusted') {
      await this.request('_trust/decision', { sessionId: this.sessionId, cwd: o.cwd, decision: 'trust_cwd' }).catch(() => undefined);
    }
    await this.request('session/set_mode', { sessionId: this.sessionId, modeId: o.mode }).catch(() => undefined);
    if (o.model) await this.request('session/set_config_option', { sessionId: this.sessionId, configId: 'model', value: o.model }).catch(() => undefined);
    const model = String((res.configOptions ?? []).find((c: Json) => c.id === 'model')?.currentValue ?? o.model ?? '');
    this.norm.begin(this.sessionId, model);
  }

  /** Un message de l'utilisateur : une requête session/prompt, qui attend la fin du tour. */
  send(text: string) {
    // le processus n'existe pas encore pendant le contrôle de confiance : on met le message en file
    if (this.exited) return false;
    this.queue = this.queue.then(() => this.ready).then(() => this.prompt(text)).catch((e) => { this.stderr += String(e instanceof Error ? e.message : e); this.stop(); });
    return true;
  }

  private async prompt(text: string) {
    this.norm.reset();
    this.turnStarted = Date.now();
    const res = await this.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text }] });
    this.norm.flushChef();
    const stop = String(res.stopReason ?? '');
    // le tour est fini : les membres lancés qui n'ont pas été attendus quittent le bureau
    this.norm.leaveAll(stop === 'end_turn');
    this.onResult({ ok: stop === 'end_turn', text: this.norm.finalText(), ms: Date.now() - this.turnStarted, subtype: stop });
  }

  answerPermission(requestId: string, allow: boolean, _input: unknown) {
    this.norm.answer(requestId, allow);
  }

  /** Une demande qu'on ne traite pas : on la refuse pour ne pas bloquer Vibe. */
  refuseControl(requestId: string) {
    this.norm.forgetRequest(requestId);
  }

  interrupt() {
    if (!this.alive || !this.sessionId) return;
    this.notify('session/cancel', { sessionId: this.sessionId });
  }

  stop() {
    if (!this.alive) return;
    this.proc!.stdin.end();
    const p = this.proc!;
    setTimeout(() => { if (!this.exited) p.kill('SIGTERM'); }, 5000);
  }

  /** Arrêt immédiat (quand le pont s'arrête). */
  kill() {
    if (this.alive) this.proc!.kill('SIGTERM');
  }

  // ── JSON-RPC ──

  private write(o: Json) {
    if (!this.alive) return false;
    if (process.env.BUREAU_VIBE_TRACE) appendFileSync(process.env.BUREAU_VIBE_TRACE, '>> ' + JSON.stringify(o) + '\n');
    this.proc!.stdin.write(JSON.stringify(o) + '\n');
    return true;
  }

  private request(method: string, params: Json): Promise<Json> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      if (!this.write({ jsonrpc: '2.0', id, method, params })) reject(new Error('vibe-acp n’est pas lancé'));
    });
  }

  private notify(method: string, params: Json) {
    this.write({ jsonrpc: '2.0', method, params });
  }

  private reply(id: number | string, result: unknown) {
    this.write({ jsonrpc: '2.0', id, result });
  }

  private dispatch(m: Json) {
    // trace brute des messages (diagnostic) : BUREAU_VIBE_TRACE=/chemin/fichier.jsonl
    if (process.env.BUREAU_VIBE_TRACE) appendFileSync(process.env.BUREAU_VIBE_TRACE, JSON.stringify(m) + '\n');
    // réponse à une de nos requêtes
    if (m.id !== undefined && m.method === undefined) {
      const w = this.waiting.get(Number(m.id));
      if (!w) return;
      this.waiting.delete(Number(m.id));
      if (m.error) w.reject(new Error(String(m.error.message ?? 'erreur ACP')));
      else w.resolve((m.result ?? {}) as Json);
      return;
    }
    // Vibe demande quelque chose : une autorisation
    if (m.id !== undefined && m.method === 'session/request_permission') {
      this.norm.permission(m.id, (m.params ?? {}) as Json);
      return;
    }
    if (m.id !== undefined) { this.reply(m.id, {}); return; }
    // notifications : le fil du tour
    if (m.method === 'session/update') this.update(((m.params ?? {}) as Json).update as Json);
  }

  private update(u: Json) {
    switch (u?.sessionUpdate) {
      case 'agent_message_chunk': {
        const text = String(u.content?.text ?? '');
        if (text) this.norm.chefChunk(text);
        break;
      }
      case 'agent_thought_chunk': this.norm.thought(); break;
      case 'tool_call': this.norm.toolStarted(u); break;
      case 'tool_call_update': this.norm.toolUpdated(u); break;
      case 'plan': this.norm.plan(Array.isArray(u.entries) ? u.entries : []); break;
    }
  }
}
