// Écrit public/_headers (en-têtes des fichiers servis directement par Cloudflare) à partir de src/server/headers.ts.
import fs from 'node:fs';
import { SECURITY_HEADERS } from '../src/server/headers';

export function headersFile(): string {
  const lines = ['# Fichier généré par scripts/headers-file.ts depuis src/server/headers.ts : ne pas modifier à la main.', '/*'];
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) lines.push(`  ${k}: ${v}`);
  lines.push('', '/fonts/*', '  Cache-Control: public, max-age=31536000, immutable', '',
    '# Modèle de quiz téléchargeable : il contient son propre script.', '/quizellige-modele.html', '  ! Content-Security-Policy', '');
  return lines.join('\n');
}
if (process.argv[1]?.endsWith('headers-file.ts')) fs.writeFileSync('public/_headers', headersFile());
