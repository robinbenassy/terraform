import * as THREE from 'three';
import { loadKit, loadVariation } from './kenney.js';
import { houseKits } from './houses.js';

/**
 * Choix des modèles Kenney utilisés par le jeu, avec leur fréquence (`weight`).
 * Les échelles gardent les proportions réelles entre modèles (un camion est plus long qu'une
 * berline) tout en restant dans le style « grossi » du jeu (≈ x3).
 */

// Les modèles Kenney regardent vers +z ; le jeu attend l'avant vers +x.
const FORWARD = Math.PI / 2;

const CARS = [
  ['sedan', 10],
  ['sedan-sports', 4],
  ['hatchback-sports', 6],
  ['suv', 7],
  ['van', 5],
  ['taxi', 3],
  ['truck', 3],
  ['delivery', 3],
  ['police', 1],
  ['ambulance', 0.7],
  ['firetruck', 0.5],
];

// Longueur de la traversée (unités) : les gros navires font les longues liaisons.
// Pas de galion (ship-small) : trop voyant pour un trafic de tous les jours.
const BOATS = [
  ['boat-speed-a', 3, 0, 120],
  ['boat-speed-d', 2, 0, 120],
  ['boat-fishing-small', 4, 0, 160],
  ['boat-sail-a', 2, 0, 200],
  ['boat-tug-a', 2, 40, Infinity],
  ['boat-tow-a', 1.5, 60, Infinity],
  ['ship-cargo-a', 2, 140, Infinity],
  ['ship-ocean-liner-small', 0.7, 180, Infinity],
];

export async function loadVehicles() {
  const [cars, boats] = await Promise.allSettled([
    loadKit('cars', CARS.map(([n]) => n), { scale: 0.1, rotate: FORWARD }),
    loadKit('boats', BOATS.map(([n]) => n), { scale: 0.09, rotate: FORWARD }),
  ]);
  const out = {};
  if (cars.status === 'fulfilled') {
    out.material = cars.value.material;
    out.cars = CARS.filter(([n]) => cars.value.models[n]).map(([n, weight]) => ({ ...cars.value.models[n], weight }));
  }
  if (boats.status === 'fulfilled') {
    out.boatMaterial = boats.value.material;
    out.boats = BOATS.filter(([n]) => boats.value.models[n]).map(([n, weight, minRoute, maxRoute]) => {
      const m = boats.value.models[n];
      // La coque s'enfonce un peu dans l'eau.
      m.geometry.translate(0, -0.12 * m.size.y, 0);
      // De loin, une teinte discrète : la couleur dominante (souvent un pont ou une voile orange)
      // ramenée vers le blanc cassé des coques, pour ne pas faire de taches vives sur la mer.
      const farColor = m.color.clone().lerp(new THREE.Color(0xe8e4da), 0.65);
      return { ...m, weight, minRoute, maxRoute, farColor };
    });
  }
  return out;
}

const MEDIEVAL = ['home_A', 'home_B', 'tavern', 'blacksmith', 'church', 'market'];
const MEDIEVAL_COLORS = ['red', 'blue', 'green', 'yellow'];
// Fréquence relative des modèles (1 par défaut) : surtout des maisons, peu d'églises.
const WEIGHTS = { home_A: 5, home_B: 5, tavern: 1, blacksmith: 1, church: 0.4, market: 0.6 };

/** Variante de couleurs d'un modèle KayKit (« building_home_A_red » → « red »), pour le filtre des biomes. */
function medievalColor(name) {
  return name.slice(name.lastIndexOf('_') + 1);
}

const BUILDINGS = {
  suburban: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'k', 'u'].map((l) => 'building-type-' + l),
  commercial: [...'abcdefgh'].map((l) => 'building-' + l),
  skyscrapers: [...'abcde'].map((l) => 'building-skyscraper-' + l),
  industrial: [...'abcdefgh'].map((l) => 'building-' + l).concat(['chimney-large', 'detail-tank-large']),
  // KayKit (Kay Lousberg, CC0) : village médiéval en bois, une couleur de toit par fichier.
  medieval: MEDIEVAL_COLORS.flatMap((c) => MEDIEVAL.map((b) => `building_${b}_${c}`)),
};
const FOLDER = { suburban: 'suburban', commercial: 'commercial', skyscrapers: 'commercial', industrial: 'industrial', medieval: 'medieval' };
const EXT = { medieval: 'gltf' };

/**
 * Kits de bâtiments : { famille: { models: [{ geometry, size, wall, roof, material, texture }] } }
 * (familles indisponibles omises). Les maisons existent en plusieurs variantes de couleurs
 * (`texture` : texture de variation Kenney, ou couleur de toit KayKit), que chaque biome choisit
 * (`town.detailTextures`). `weight` : fréquence relative du modèle. S'y ajoutent les maisons
 * construites en code (houses.js) pour les biomes tropical et méditerranéen.
 */
export async function loadBuildings() {
  const entries = await Promise.all(
    Object.entries(BUILDINGS).map(async ([family, names]) => {
      try {
        const kit = await loadKit(FOLDER[family], names, { ext: EXT[family] });
        const variants = [{ texture: 'colormap', ...kit }];
        for (const t of VARIATIONS[family] ?? []) {
          try {
            variants.push({ texture: t, ...(await loadVariation(FOLDER[family], kit, t)) });
          } catch (err) {
            console.warn(`Variante ${t} indisponible`, err);
          }
        }
        const models = [];
        for (const v of variants) {
          v.material.side = THREE.DoubleSide; // certaines façades Kenney sont des plans simples
          for (const n of names) {
            if (!v.models[n]) continue;
            const kind = family === 'medieval' ? n.slice(9, n.lastIndexOf('_')) : n;
            const texture = family === 'medieval' ? medievalColor(n) : v.texture;
            models.push({ ...v.models[n], material: v.material, texture, weight: WEIGHTS[kind] ?? 1 });
          }
        }
        return [family, { models }];
      } catch (err) {
        console.warn(`Bâtiments « ${family} » indisponibles`, err);
        return [family, null];
      }
    }),
  );
  return { ...houseKits(), ...Object.fromEntries(entries.filter(([, v]) => v)) };
}

const VARIATIONS = { suburban: ['variation-a', 'variation-b', 'variation-c'] };
