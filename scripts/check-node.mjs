// Avant de lancer le bureau : la bonne version de Node, et Claude Code installé.
import { execFileSync } from 'node:child_process';
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 18)) {
  console.error(`\n  Le Bureau des agents demande Node.js 22.18 ou plus récent (tu as ${process.versions.node}).`);
  console.error('  Installe la dernière version sur https://nodejs.org, puis relance « npm start ».\n');
  process.exit(1);
}
// Il suffit d'un seul moteur : Claude Code (abonnement Claude) ou Mistral Vibe (compte Mistral)
const found = (cmd) => { try { execFileSync(cmd, ['--version'], { stdio: 'ignore', timeout: 15000 }); return true; } catch { return false; } };
if (!found('claude') && !found('vibe-acp')) {
  console.warn('\n  ⚠  Aucun moteur d’agents trouvé : le bureau s’ouvrira en démo.');
  console.warn('  Installe Claude Code (https://claude.com/claude-code, abonnement Claude)');
  console.warn('  ou Mistral Vibe (curl -LsSf https://mistral.ai/vibe/install.sh | bash, compte Mistral),');
  console.warn('  connecte-toi, puis relance « npm start ».\n');
}
