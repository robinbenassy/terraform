import { defineConfig } from 'vite';
import { savesPlugin } from './saves-plugin.js';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // Chemins relatifs : le site compilé fonctionne aussi dans un sous-dossier (GitHub Pages).
  base: './',
  plugins: [savesPlugin({ dir: 'saves' })],
  // Numéro de version affiché discrètement en bas du panneau (voir CHANGELOG.md).
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Port fixe : l'ancien stockage navigateur (localStorage, migré vers saves/) dépend de l'origine.
  server: { port: 5179, strictPort: true, watch: { ignored: ['**/saves/**'] } },
  preview: { port: 5179, strictPort: true },
});
