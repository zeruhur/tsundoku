import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { CSP, netlifyHeadersFile, SECURITY_HEADERS, serviceWorkerSource } from './src/sw-source';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** Emits sw.js with every built file, and adds the CSP to index.html. */
function offline(): Plugin {
  return {
    name: 'tsundoku-offline',
    apply: 'build',
    transformIndexHtml() {
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }];
    },
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => f !== 'sw.js' && !f.endsWith('.map'));
      const publicFiles = ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
      const all = [...new Set([...files, ...publicFiles])].sort().map((f) => `./${f}`);
      const hash = createHash('sha256').update(all.join('\n'));
      for (const c of Object.values(bundle)) hash.update('code' in c ? c.code : typeof c.source === 'string' ? c.source : Buffer.from(c.source));
      const version = hash.digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource(version, all) });
      // Netlify reads this from the publish directory; Vercel reads headers from vercel.json instead (checked against SECURITY_HEADERS by a test).
      this.emitFile({ type: 'asset', fileName: '_headers', source: netlifyHeadersFile(SECURITY_HEADERS) });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [offline()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022', sourcemap: false },
  server: { fs: { allow: ['../..'] } },
});
