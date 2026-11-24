// Ce que le bureau attend de n'importe quel moteur d'agents (Claude Code ou Mistral Vibe).
// bureau.ts ne parle qu'à ces interfaces : c'est ce qui permet de changer de moteur sans toucher à la suite.
import type { OfficeEvent } from '../shared/protocol.ts';

export interface TurnResult { ok: boolean; text: string; ms: number; subtype: string }

/** L'état d'une séance, vu par le bureau. */
export interface EngineNorm {
  started: boolean;
  sessionId: string;
  /** les membres de l'équipe présents (appelés, pas encore repartis) */
  readonly present: Set<string>;
  /** qui a écrit quel fichier en dernier */
  readonly writers: Map<string, string>;
  /** une demande de contrôle qu'on ne sait pas traiter : renvoie son identifiant, ou null */
  handle(m: unknown): string | null;
  inputOf(requestId: string): unknown;
  hasRequest(requestId: string): boolean;
  pendingRequests(): string[];
  forgetRequest(requestId: string): void;
}

/** Le processus d'une séance. */
export interface EngineProc {
  readonly alive: boolean;
  start(): void;
  send(text: string): unknown;
  answerPermission(requestId: string, allow: boolean, input: unknown): void;
  refuseControl(requestId: string): void;
  interrupt(): void;
  stop(): void;
  kill(): void;
}

export type { OfficeEvent };
