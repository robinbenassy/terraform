// Extrait des zips Kenney (à la racine du projet) les modèles utilisés par le jeu, vers public/models/.
// Usage : node scripts/import-kenney.mjs   (nécessite la commande `unzip`)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'public', 'models');

export const KITS = {
  cars: {
    zip: /^kenney_car-kit.*\.zip$/,
    models: ['sedan', 'sedan-sports', 'hatchback-sports', 'suv', 'van', 'taxi', 'truck', 'delivery', 'police', 'ambulance', 'firetruck'],
  },
  boats: {
    zip: /^kenney_watercraft.*\.zip$/,
    models: ['boat-speed-a', 'boat-speed-d', 'boat-fishing-small', 'boat-sail-a', 'boat-tug-a', 'boat-tow-a', 'ship-cargo-a', 'ship-ocean-liner-small'],
  },
  suburban: {
    zip: /^kenney_city-kit-suburban.*\.zip$/,
    models: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'k', 'u'].map((l) => 'building-type-' + l),
    variations: ['variation-a', 'variation-b', 'variation-c'], // autres couleurs de toits et de murs
  },
  commercial: {
    zip: /^kenney_city-kit-commercial.*\.zip$/,
    models: [...'abcdefgh'].map((l) => 'building-' + l).concat([...'abcde'].map((l) => 'building-skyscraper-' + l)),
  },
  industrial: {
    zip: /^kenney_city-kit-industrial.*\.zip$/,
    models: [...'abcdefgh'].map((l) => 'building-' + l).concat(['chimney-large', 'detail-tank-large']),
  },
};

const zips = fs.readdirSync(root).filter((f) => f.endsWith('.zip'));
for (const [kit, { zip, models, variations = [] }] of Object.entries(KITS)) {
  const file = zips.find((f) => zip.test(f));
  if (!file) {
    console.warn(`${kit} : zip introuvable, ignoré`);
    continue;
  }
  const dir = path.join(out, kit);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'Textures'), { recursive: true });
  const unzip = (entry, dest) => fs.writeFileSync(dest, execFileSync('unzip', ['-p', path.join(root, file), entry], { maxBuffer: 1 << 26 }));
  unzip('Models/GLB format/Textures/colormap.png', path.join(dir, 'Textures', 'colormap.png'));
  unzip('License.txt', path.join(dir, 'License.txt'));
  for (const v of variations) unzip(`Models/Textures/${v}.png`, path.join(dir, 'Textures', v + '.png'));
  for (const m of models) unzip(`Models/GLB format/${m}.glb`, path.join(dir, m + '.glb'));
  const size = fs.readdirSync(dir).reduce((s, f) => s + (fs.statSync(path.join(dir, f)).isFile() ? fs.statSync(path.join(dir, f)).size : 0), 0);
  console.log(`${kit} : ${models.length} modèles, ${(size / 1e6).toFixed(1)} Mo (${file})`);
}
