import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Writes `sw.js` next to the build output: an offline-first service worker that precaches
 * every emitted file plus everything in `public/`, so the installed app (Add to Home Screen)
 * starts without a network connection. The cache name is a hash of the precached content,
 * so each release replaces the previous cache. Runtime logic lives in `pwa/sw-template.js`.
 */
export function serviceWorker(): Plugin {
  const root = process.cwd();
  return {
    name: 'vcs-service-worker',
    apply: 'build',
    writeBundle(options, bundle) {
      const outDir = options.dir ?? path.join(root, 'dist');
      const hash = createHash('sha256');
      const files = new Set<string>();
      for (const [name, item] of Object.entries(bundle)) {
        if (name.endsWith('.map')) continue;
        files.add(name);
        hash.update(name);
        if (name === 'index.html') hash.update(item.type === 'asset' ? String(item.source) : '');
      }
      const pub = path.join(root, 'public');
      const walk = (dir: string) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) walk(full);
          else {
            const rel = path.relative(pub, full).split(path.sep).join('/');
            if (/(^|\/)(README\.md|LICENSE[^/]*)$/.test(rel)) continue;
            files.add(rel);
            hash.update(rel).update(fs.readFileSync(full));
          }
        }
      };
      if (fs.existsSync(pub)) walk(pub);
      files.delete('sw.js');
      const list = ['./', ...[...files].sort().map((f) => `./${f}`)];
      const version = hash.digest('hex').slice(0, 12);
      const template = fs.readFileSync(path.join(root, 'pwa', 'sw-template.js'), 'utf8');
      const source = template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(list, null, 0));
      fs.writeFileSync(path.join(outDir, 'sw.js'), source);
      this.info?.(`sw.js: ${list.length} files precached (cache vcs-${version})`);
    }
  };
}
