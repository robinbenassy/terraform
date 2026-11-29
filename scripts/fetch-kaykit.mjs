// Télécharge depuis GitHub les bâtiments KayKit utilisés par le jeu, vers public/models/medieval/.
// KayKit Medieval Hexagon Pack, par Kay Lousberg (www.kaylousberg.com), licence CC0.
// Usage : node scripts/fetch-kaykit.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const REPO = 'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0/main';
const ASSETS = `${REPO}/addons/kaykit_medieval_hexagon_pack/Assets/gltf/buildings`;

export const COLORS = ['red', 'blue', 'green', 'yellow'];
// Ni moulin ni scierie : leurs pales et leur roue à aubes descendent sous le sol.
export const BUILDINGS = ['home_A', 'home_B', 'tavern', 'blacksmith', 'church', 'market'];

async function get(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} : ${res.status}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

const dir = path.join(root, 'public', 'models', 'medieval');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
await get(`${REPO}/LICENSE.txt`, path.join(dir, 'License.txt'));
// Une seule texture-palette, commune à toutes les couleurs.
await get(`${ASSETS}/blue/hexagons_medieval.png`, path.join(dir, 'hexagons_medieval.png'));
for (const color of COLORS) {
  for (const b of BUILDINGS) {
    const name = `building_${b}_${color}`;
    for (const ext of ['gltf', 'bin']) await get(`${ASSETS}/${color}/${name}.${ext}`, path.join(dir, `${name}.${ext}`));
  }
}
const size = fs.readdirSync(dir).reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0);
console.log(`medieval : ${COLORS.length * BUILDINGS.length} modèles, ${(size / 1e6).toFixed(1)} Mo`);
