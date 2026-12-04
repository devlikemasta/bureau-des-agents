// En bas de l'écran, comme dans un jeu de rôle : Max te parle (son texte s'écrit lettre par lettre),
// et tu lui réponds : au clavier ou à la voix. C'est le seul endroit où taper : une demande, et l'équipe s'y met.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ROLES } from '../../shared/activity.ts';
import { MODE_OPTIONS, type Mode } from '../../shared/protocol.ts';
import { sfx } from '../audio/sfx.ts';
import { world } from '../engine/instance.ts';
import { robotSprite } from '../engine/robots.ts';
import { useOffice } from '../state/store.ts';
import { tidy } from './tidy.ts';
import { dictationHelp, useDictation } from './voice.ts';

export const EXAMPLES: { label: string; prompt: string }[] = [
  {
    label: '🔎 Analyse mes concurrents',
    prompt: 'Analyse mes 5 principaux concurrents : pour chacun, son offre, ses prix et ce que ses clients en disent. Lance un chercheur par concurrent, puis rends-moi un tableau comparatif et 3 idées concrètes pour me démarquer.',
  },
  {
    label: '📰 Ma veille IA',
    prompt: 'Fais ma veille IA de la semaine : les 5 nouveautés qui comptent pour un entrepreneur (outils, annonces, usages), avec pour chacune une phrase sur ce que ça change pour moi et le lien de la source.',
  },
  {
    label: '🌐 Ma page de vente',
    prompt: 'Crée la page de vente de mon offre : une page web moderne en un seul fichier, avec un titre fort, les bénéfices, une section témoignages à compléter et un bouton d’appel à l’action. Fais-la relire par un rédacteur.',
  },
  {
    label: '✍️ 3 posts LinkedIn',
    prompt: 'Écris-moi 3 posts LinkedIn sur mon activité, chacun avec une accroche différente, et prépare un visuel de citation en HTML pour le meilleur des trois.',
  },
];

const stripMd = (s: string) =>
  tidy(s).replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '').replace(/^\s*[-•]\s+/gm, '• ').replace(/\n{2,}/g, '\n').trim();

/** Le texte de Max, qui s'écrit lettre par lettre, avec un petit « bip » (comme dans les vieux jeux). */
function useTypewriter(text: string, cps = 55) {
  const [n, setN] = useState(0);
  const shown = useRef('');
  useEffect(() => {
    // si le nouveau texte prolonge celui qui s'affiche, on continue ; sinon on recommence
    if (!text.startsWith(shown.current)) setN(0);
  }, [text]);
  useEffect(() => {
    if (n >= text.length) return;
    const t = setTimeout(() => {
      const step = text.length - n > 260 ? 8 : 2;
      setN((x) => Math.min(text.length, x + step));
      if (n % 6 === 0) sfx('blip', 0.85 + Math.random() * 0.3);
    }, (1000 / cps) * 2);
    return () => clearTimeout(t);
  }, [n, text, cps]);
  const out = text.slice(0, Math.min(n, text.length));
  shown.current = out;
  return { out, done: n >= text.length };
}

/** Le visage de Max, en grand, qui cligne des yeux (et sourit quand c'est fini). */
function Portrait({ happy }: { happy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current!.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    let blink = 0;
    const draw = () => {
      const chef = world.chef;
      const eyes = happy ? 'happy' : blink > 0 ? 'blink' : chef.eyes === 'blink' ? 'open' : chef.eyes === 'happy' ? 'happy' : chef.eyes;
      g.clearRect(0, 0, 64, 64);
      g.drawImage(robotSprite('chef', 'stand', 'down', 0, eyes), 2, 0, 16, 16, 0, 0, 64, 64);
      if (blink > 0) blink--;
      else if (Math.random() < 0.02) blink = 2;
    };
    draw();
    const t = setInterval(draw, 120);
    return () => clearInterval(t);
  }, [happy]);
  return <canvas ref={ref} width={64} height={64} className="portrait" />;
}

export function Dialog() {
  const connection = useOffice((s) => s.connection);
  const claude = useOffice((s) => s.claude);
  const mission = useOffice((s) => s.mission);
  const busy = useOffice((s) => s.busySince !== null);
  const replaying = useOffice((s) => s.replaying);
  const chef = useOffice((s) => s.chef);
  const final = useOffice((s) => s.final);
  const tour = useOffice((s) => s.tour);

  let text: string;
  if (tour) text = tour.text;
  else if (connection === 'offline') text = 'Je ne suis pas relié à Claude Code. Lance « npm start » dans le dossier du bureau, et on se met au travail.';
  else if (claude && !claude.found) text = 'Je ne trouve pas Claude Code sur cet ordinateur. Installe-le (claude.com/claude-code), connecte-toi, puis relance le bureau.';
  else if (!mission) text = 'Salut ! Moi, c’est Max, le chef du bureau. Dis-moi ce dont tu as besoin : je monte l’équipe, et on s’y met sous tes yeux.';
  else if (chef.typing) text = stripMd(chef.typing);
  else if (final && !busy) text = stripMd(final.text) || (final.ok ? 'C’est prêt !' : 'Mission arrêtée.');
  else if (chef.say) text = stripMd(chef.say);
  else text = busy ? 'Je lis ta demande…' : '';

  const { out } = useTypewriter(text);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [out]);

  return (
    <footer className="dialog">
      <div className="dialog-box">
        <div className="dialog-face"><Portrait happy={!!final?.ok && !busy} /></div>
        <div className="dialog-main">
          <div className="dialog-name">Max <span>chef de projet</span>{replaying && <em className="pill replay">Rediffusion</em>}</div>
          <div className="dialog-text" ref={box}>{out}<span className="caret" /></div>
        </div>
      </div>
      <Composer />
    </footer>
  );
}

export function AskBar() {
  const asks = useOffice(useShallow((s) => Object.values(s.asks)));
  const agents = useOffice((s) => s.agents);
  const send = useOffice((s) => s.send);
  const a = asks[0];
  if (!a) return null;
  const who = a.who === 'chef' ? 'Max' : agents[a.who]?.name ?? 'Un agent';
  const role = a.who === 'chef' ? 'chef' : agents[a.who]?.role ?? 'renfort';
  const answer = (allow: boolean) => { sfx(allow ? 'yes' : 'no'); send({ t: 'answer', requestId: a.requestId, allow }); };
  return (
    <div className="askbar">
      <div className="askbar-head">🙋 <b style={{ color: ROLES[role].color }}>{who}</b> te demande la permission{asks.length > 1 ? ` (et ${asks.length - 1} autre${asks.length > 2 ? 's' : ''})` : ''}</div>
      <div className="askbar-label">{a.label}</div>
      {!a.full && a.detail && <pre className="askbar-detail">{a.detail}</pre>}
      <div className="askbar-actions">
        <button className="btn primary" onClick={() => answer(true)}>Autoriser</button>
        <button className="btn" onClick={() => answer(false)}>Refuser</button>
      </div>
    </div>
  );
}

/** Max demande le moteur quand les deux sont installés et que tu n'as pas coché « Retenir mon choix ». */
function EngineChoice({ onChoisi, onDone }: { onChoisi: () => void; onDone: () => void }) {
  const send = useOffice((s) => s.send);
  const [remember, setRemember] = useState(false);
  const choose = (engine: 'claude' | 'vibe') => {
    sfx('click');
    send({ t: 'settings', settings: { engine, engineRemembered: remember } });
    onChoisi();
  };
  return (
    <div className="engine-choice" role="group" aria-label="Choix du moteur">
      <div className="engine-choice-say">🎩 <b>Max</b> : avec quel moteur on lance la mission ?</div>
      <div className="engine-choice-buttons">
        <button className="btn primary" onClick={() => choose('claude')}>
          Claude Code
        </button>
        <button className="btn primary" onClick={() => choose('vibe')}>
          Mistral Vibe
        </button>
        <button className="btn ghost" onClick={onDone}>Annuler</button>
      </div>
      <label className="engine-choice-remember">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Retenir mon choix (tu pourras le changer dans les réglages)
      </label>
    </div>
  );
}

/** Max demande, la première fois, le mode des permissions. */
function ModeChoice({ prompt, onDone }: { prompt: string; onDone: () => void }) {
  const send = useOffice((s) => s.send);
  const choisir = (mode: Mode) => {
    sfx('click');
    send({ t: 'settings', settings: { mode, modeAsked: true } });
    send({ t: 'start', prompt });
    onDone();
  };
  return (
    <div className="engine-choice" role="group" aria-label="Mode des permissions">
      <div className="engine-choice-say">🎩 <b>Max</b> : je travaille comment, dans le dossier des missions ?</div>
      <div className="engine-choice-buttons">
        {MODE_OPTIONS.map((m) => (
          <button key={m.mode} className="btn primary" title={m.texte} onClick={() => choisir(m.mode)}>{m.nom}</button>
        ))}
        <button className="btn ghost" onClick={onDone}>Annuler</button>
      </div>
      <p className="small muted">{MODE_OPTIONS.map((m) => `${m.nom} : ${m.texte}`).join(' · ')}</p>
    </div>
  );
}

/** À l'ouverture du bureau, Max pose la question du mode une seule fois : on le garde, ou on le demande à chaque projet. */
function ModeOuverture() {
  const send = useOffice((s) => s.send);
  const choisir = (mode: Mode | null) => {
    sfx('click');
    send({ t: 'settings', settings: { mode, modeAsked: true } });
  };
  return (
    <div className="engine-choice" role="group" aria-label="Mode des permissions">
      <div className="engine-choice-say">🎩 <b>Max</b> : avant de commencer, comment je travaille dans le dossier des missions ? Tu pourras le changer dans les réglages.</div>
      <div className="engine-choice-buttons">
        {MODE_OPTIONS.map((m) => (
          <button key={m.mode} className="btn primary" title={m.texte} onClick={() => choisir(m.mode)}>{m.nom}</button>
        ))}
        <button className="btn ghost" title="Max te demandera le mode au début de chaque projet" onClick={() => choisir(null)}>Demander à chaque projet</button>
      </div>
      <p className="small muted">{MODE_OPTIONS.map((m) => `${m.nom} : ${m.texte}`).join(' · ')}</p>
    </div>
  );
}

/** Une icône par mode : un trait simple, en couleur du texte. */
function icone(d: string): ReactNode {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICONES: Record<Mode | 'question', ReactNode> = {
  manuel: icone('M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z'),
  accepter: icone('M4 20h4L19 9l-4-4L4 16zM14 6l4 4'),
  automatique: icone('M13 2L4 14h7l-1 8 9-12h-7z'),
  ignorer: icone('M5 5l7 7-7 7M13 5l7 7-7 7'),
  question: icone('M9 9a3 3 0 1 1 3 3v2M12 17h.01'),
};

/** Le mode des permissions : un petit bouton à logo, qui ouvre la liste avec ce que fait chaque mode. */
function ModePicker() {
  const send = useOffice((s) => s.send);
  const mode = useOffice((s) => s.settings.mode);
  const [ouvert, setOuvert] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: MouseEvent) => { if (!boite.current?.contains(e.target as Node)) setOuvert(false); };
    document.addEventListener('mousedown', fermer);
    return () => document.removeEventListener('mousedown', fermer);
  }, [ouvert]);
  const choisir = (m: Mode | null) => {
    setOuvert(false);
    send({ t: 'settings', settings: { mode: m, modeAsked: true } });
  };
  const actuel = MODE_OPTIONS.find((o) => o.mode === mode);
  const choix: { mode: Mode | null; nom: string; texte: string; icone: ReactNode }[] = [
    ...MODE_OPTIONS.map((o) => ({ mode: o.mode, nom: o.nom, texte: o.texte, icone: ICONES[o.mode] })),
    { mode: null, nom: 'Demander à chaque projet', texte: 'Max demande le mode au début de chaque mission', icone: ICONES.question },
  ];
  return (
    <div className="mode-menu" ref={boite}>
      <button
        type="button"
        className="mode-btn"
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        title={actuel ? `Permissions : ${actuel.nom}` : 'Permissions : demandées à chaque projet'}
        onClick={() => setOuvert(!ouvert)}
      >
        {actuel ? ICONES[actuel.mode] : ICONES.question}
      </button>
      {ouvert && (
        <div className="mode-list" role="listbox" aria-label="Mode des permissions">
          {choix.map((c) => (
            <button key={c.nom} type="button" role="option" aria-selected={c.mode === mode} className={`mode-item ${c.mode === mode ? 'on' : ''}`} onClick={() => choisir(c.mode)}>
              <span className="mode-ico">{c.icone}</span>
              <span><b>{c.nom}</b><small>{c.texte}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Composer() {
  const mission = useOffice((s) => s.mission);
  const claude = useOffice((s) => s.claude);
  const vibe = useOffice((s) => s.vibe);
  const engineRemembered = useOffice((s) => s.settings.engineRemembered);
  const modeChoisi = useOffice((s) => s.settings.mode);
  const modeAsked = useOffice((s) => s.settings.modeAsked);
  const modeDecided = modeChoisi !== null;
  const [pending, setPending] = useState<{ prompt: string; etape: 'moteur' | 'mode' } | null>(null);
  const busy = useOffice((s) => s.busySince !== null);
  const replaying = useOffice((s) => s.replaying);
  const send = useOffice((s) => s.send);
  const draft = useOffice((s) => s.draft);
  const demo = useOffice((s) => s.connection === 'demo');
  const [text, setText] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef(text);
  textRef.current = text;

  // un exemple choisi ailleurs (ou « demander une retouche ») remplit la zone de texte
  useEffect(() => {
    if (!draft) return;
    setText(draft === ' ' ? '' : draft);
    useOffice.setState({ draft: '' });
    setTimeout(() => area.current?.focus(), 30);
  }, [draft]);

  const getBase = useCallback(() => textRef.current, []);
  const dict = useDictation(getBase, setText);

  const mode: 'new' | 'steer' | 'retouch' = !mission ? 'new' : busy ? 'steer' : 'retouch';
  const placeholder = mode === 'new'
    ? 'Dis à Max ce que tu veux… (par exemple : analyse mes 5 concurrents)'
    : mode === 'steer' ? 'Une précision pour Max ? Il la lira entre deux étapes.' : 'Demande une retouche à Max… ou lance une nouvelle mission.';

  const submit = () => {
    const t = text.trim();
    if (!t || replaying) return;
    if (dict.listening) dict.stop();
    sfx('send');
    if (mode === 'new') {
      // d'abord le moteur (si les deux sont là), puis le mode des permissions (la première fois), puis on part
      if (claude?.found && vibe?.found && !engineRemembered) { setPending({ prompt: t, etape: 'moteur' }); setText(''); return; }
      if (!modeDecided) { setPending({ prompt: t, etape: 'mode' }); setText(''); return; }
      send({ t: 'start', prompt: t });
    } else send({ t: 'say', text: t });
    setText('');
  };

  // après le choix du moteur : le mode, si Max ne le connaît pas encore, sinon on part
  const apresMoteur = (prompt: string) => {
    if (modeDecided) { send({ t: 'start', prompt }); setPending(null); }
    else setPending({ prompt, etape: 'mode' });
  };

  return (
    <div className="composer">
      {!modeAsked && <ModeOuverture />}
      {pending?.etape === 'moteur' && <EngineChoice onChoisi={() => apresMoteur(pending.prompt)} onDone={() => setPending(null)} />}
      {pending?.etape === 'mode' && <ModeChoice prompt={pending.prompt} onDone={() => setPending(null)} />}
      <div className={`composer-row ${dict.listening ? 'listening' : ''}`}>
        <ModePicker />
        <textarea
          ref={area}
          value={text}
          rows={2}
          placeholder={demo ? 'C’est une démo : la vraie version tourne sur ton ordinateur, avec Claude Code.' : replaying ? 'Rediffusion en cours…' : placeholder}
          disabled={replaying}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }}
        />
        <button
          className={`mic ${dict.listening ? 'on' : ''}`}
          title={dict.listening ? 'Arrêter la dictée' : 'Dicter (en français)'}
          aria-label="Dicter"
          disabled={replaying}
          onClick={() => (dict.listening ? dict.stop() : dict.start())}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" /></svg>
        </button>
        {busy && !replaying ? (
          <>
            {text.trim() && <button className="btn primary send" onClick={submit}>Envoyer</button>}
            <button className="btn stop" onClick={() => { sfx('click'); send({ t: 'stop' }); }}>■ Arrêter</button>
          </>
        ) : (
          <button className="btn primary send" disabled={!text.trim() || replaying} onClick={submit}>
            {mode === 'new' ? 'C’est parti' : 'Envoyer'} <span aria-hidden="true">➜</span>
          </button>
        )}
        {mode === 'retouch' && !replaying && (
          <button className="btn ghost" title="Range cette mission et repars de zéro" onClick={() => { sfx('click'); send({ t: 'new' }); }}>＋ Nouvelle mission</button>
        )}
      </div>
      {dict.problem && (
        <div className="hint" onClick={dict.clearProblem}>🎙️ {dictationHelp(dict.problem)}</div>
      )}
    </div>
  );
}
