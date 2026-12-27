import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part } from './util.js';
import { profile } from './models.js';

/**
 * Maisons construites en code pour les biomes sans kit : tropical et méditerranéen.
 * Emprise d'environ 1 × 1 ; le jeu les met à l'échelle de la parcelle. Le bas du modèle s'enfonce
 * dans le sol selon la pente : le niveau du sol est à y = G, et ce qui est dessous sert de fondation.
 */

const G = 0.18;
const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });

/** Boîte posée à la hauteur y. */
const box = (w, h, d, hex, x = 0, y = G, z = 0) => part(new THREE.BoxGeometry(w, h, d), hex, { x, y: y + h / 2, z });
const post = (r, h, hex, x, y, z, sides = 6) => part(new THREE.CylinderGeometry(r, r, h, sides), hex, { x, y: y + h / 2, z });
/** Toit à quatre pans ; `top` : taille du sommet par rapport à la base (0 = pointu). */
const hip = (w, h, d, hex, y, { top = 0, x = 0, z = 0 } = {}) =>
  part(new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), hex, { x, y: y + h / 2, z, sx: w, sy: h, sz: d });
/** Toit à deux pans, faîtage selon x. */
const gable = (w, h, d, hex, y, { x = 0, z = 0 } = {}) =>
  part(profile([[-d / 2, 0], [d / 2, 0], [0, h]], w).rotateY(Math.PI / 2), hex, { x, y, z });
const corners = (w, d, make) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => make((i * w) / 2, (j * d) / 2));

/** Muret d'acrotère autour d'un toit-terrasse, et sol de la terrasse. */
function terrace(w, d, y, wall, floor, x = 0, z = 0) {
  const t = 0.04;
  return [
    box(w - t, 0.012, d - t, floor, x, y, z),
    box(w, 0.07, t, wall, x, y, z + (d - t) / 2),
    box(w, 0.07, t, wall, x, y, z - (d - t) / 2),
    box(t, 0.07, d, wall, x + (w - t) / 2, y, z),
    box(t, 0.07, d, wall, x - (w - t) / 2, y, z),
  ];
}

const DARK = 0x2f3a42;

/** Fenêtre à volets sur une façade avant ou arrière (`side` = ±1 selon z). */
const shutters = (x, y, z, side, hex) => [
  box(0.09, 0.13, 0.012, DARK, x, y, z + side * 0.004),
  box(0.045, 0.14, 0.02, hex, x - 0.07, y - 0.005, z + side * 0.006),
  box(0.045, 0.14, 0.02, hex, x + 0.07, y - 0.005, z + side * 0.006),
];
/** Même fenêtre sur un pignon (selon x). */
const sideWindow = (x, y, z, side, hex) => [
  box(0.012, 0.13, 0.09, DARK, x + side * 0.004, y, z),
  box(0.02, 0.14, 0.045, hex, x + side * 0.006, y - 0.005, z - 0.07),
  box(0.02, 0.14, 0.045, hex, x + side * 0.006, y - 0.005, z + 0.07),
];

// --- Méditerranée ---

const TILE = 0xc0643c;
const TILE_DARK = 0xa9532f;
const STONE = 0xb7a88c;
const FLOOR = 0xd9c7a4;
const WOOD = 0x7d5a3a;
const VINE = 0x5f7d3a;

/** Maison basse à toit-terrasse, escalier extérieur. */
const terraceHouse = (wall, trim) => [
  box(0.96, G + 0.03, 0.8, STONE, 0, 0),
  box(0.92, 0.46, 0.76, wall),
  ...terrace(0.96, 0.8, G + 0.46, wall, FLOOR),
  box(0.13, 0.24, 0.02, trim, -0.05, G, 0.385),
  ...shutters(-0.3, G + 0.17, 0.38, 1, trim),
  ...shutters(0.26, G + 0.17, 0.38, 1, trim),
  ...shutters(-0.2, G + 0.17, -0.38, -1, trim),
  ...shutters(0.2, G + 0.17, -0.38, -1, trim),
  ...sideWindow(-0.46, G + 0.17, 0, -1, trim),
  ...[0, 1, 2, 3, 4].map((k) => box(0.13, 0.09 * (k + 1), 0.13, wall, 0.525, G, 0.3 - k * 0.13)),
];

/** Deux volumes empilés : étage en retrait et terrasse sous pergola. */
const steppedHouse = (wall, trim) => [
  box(1, G + 0.03, 0.9, STONE, 0, 0),
  box(0.96, 0.42, 0.86, wall),
  ...terrace(1, 0.9, G + 0.42, wall, FLOOR),
  box(0.5, 0.4, 0.82, wall, -0.23, G + 0.42),
  ...terrace(0.54, 0.86, G + 0.82, wall, TILE, -0.23),
  box(0.14, 0.25, 0.02, trim, 0.1, G, 0.435),
  ...shutters(-0.25, G + 0.15, 0.43, 1, trim),
  ...shutters(0.34, G + 0.15, 0.43, 1, trim),
  ...shutters(-0.23, G + 0.57, 0.41, 1, trim),
  ...shutters(-0.23, G + 0.57, -0.41, -1, trim),
  ...shutters(0.1, G + 0.15, -0.43, -1, trim),
  ...sideWindow(-0.48, G + 0.57, 0, -1, trim),
  ...sideWindow(0.48, G + 0.15, 0, 1, trim),
  // Pergola et vigne sur la terrasse.
  ...[-0.3, 0.3].map((z) => post(0.012, 0.28, WOOD, 0.4, G + 0.42, z)),
  ...[0.08, 0.19, 0.3, 0.41].map((x) => box(0.02, 0.02, 0.7, WOOD, x, G + 0.7)),
  box(0.24, 0.03, 0.42, VINE, 0.27, G + 0.715, -0.08),
];

/** Mas en pierre : toit de tuiles à deux pans, appentis et cheminée. */
const farmhouse = (wall, trim) => [
  box(1, G + 0.03, 0.6, STONE, 0, 0, -0.08),
  box(0.96, 0.44, 0.56, wall, 0, G, -0.08),
  // Pignons (murs), puis tuiles posées dessus.
  gable(0.95, 0.17, 0.56, wall, G + 0.44, { z: -0.08 }),
  gable(1.06, 0.2, 0.68, TILE, G + 0.435, { z: -0.08 }),
  box(1.06, 0.022, 0.05, TILE_DARK, 0, G + 0.625, -0.08),
  box(0.09, 0.26, 0.09, wall, 0.3, G + 0.5, -0.2),
  box(0.12, 0.03, 0.12, TILE_DARK, 0.3, G + 0.76, -0.2),
  // Appentis côté jardin.
  box(0.44, G + 0.24, 0.26, wall, -0.24, 0, 0.32),
  part(profile([[-0.16, 0.12], [0.18, 0], [0.18, 0.03], [-0.16, 0.15]], 0.5).rotateY(-Math.PI / 2), TILE, { x: -0.24, y: G + 0.235, z: 0.32 }),
  box(0.13, 0.25, 0.02, trim, 0.13, G, 0.205),
  ...shutters(0.34, G + 0.16, 0.2, 1, trim),
  ...shutters(-0.24, G + 0.07, 0.45, 1, trim),
  ...shutters(-0.25, G + 0.16, -0.36, -1, trim),
  ...shutters(0.1, G + 0.16, -0.36, -1, trim),
  ...sideWindow(0.48, G + 0.16, -0.08, 1, trim),
];

/** Chapelle blanche à coupole et clocher-mur. */
const chapel = (wall, trim) => [
  box(0.9, G + 0.04, 0.7, STONE, 0, 0),
  box(0.86, 0.42, 0.64, wall),
  box(0.9, 0.03, 0.68, wall, 0, G + 0.42),
  part(new THREE.CylinderGeometry(0.24, 0.24, 0.12, 14), wall, { x: 0.1, y: G + 0.51 }),
  part(new THREE.SphereGeometry(0.245, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), trim, { x: 0.1, y: G + 0.57 }),
  box(0.012, 0.1, 0.012, 0xf4f1ea, 0.1, G + 0.81),
  box(0.05, 0.012, 0.012, 0xf4f1ea, 0.1, G + 0.86),
  // Clocher : deux piles, un linteau, une cloche.
  box(0.08, 0.28, 0.09, wall, -0.38, G + 0.45, -0.1),
  box(0.08, 0.28, 0.09, wall, -0.38, G + 0.45, 0.1),
  gable(0.08, 0.1, 0.3, wall, G + 0.73, { x: -0.38 }),
  part(new THREE.CylinderGeometry(0.02, 0.045, 0.08, 8), 0xb08d3c, { x: -0.38, y: G + 0.63 }),
  box(0.02, 0.26, 0.15, trim, -0.435, G),
  ...[-0.15, 0.2].flatMap((x) => [box(0.07, 0.16, 0.012, DARK, x, G + 0.15, 0.322), box(0.07, 0.16, 0.012, DARK, x, G + 0.15, -0.322)]),
];

// --- Tropiques ---

const THATCH = 0xb08a4a;
const THATCH_LIGHT = 0xc29c58;
const THATCH_DARK = 0x8f6d36;
const BAMBOO = 0xcfae74;
const TIMBER = 0x6d4a2c;
const DECK = 0x9a7347;

/** Case ronde : murs de torchis, toit conique en deux couches. */
const roundHut = (wall, trim) => [
  part(new THREE.CylinderGeometry(0.4, 0.42, G + 0.04, 14), STONE, { y: (G + 0.04) / 2 }),
  part(new THREE.CylinderGeometry(0.36, 0.37, 0.36, 14), wall, { y: G + 0.18 }),
  part(new THREE.CylinderGeometry(0.373, 0.373, 0.05, 14), trim, { y: G + 0.3 }),
  part(new THREE.CylinderGeometry(0.2, 0.52, 0.27, 14), THATCH, { y: G + 0.46 }),
  part(new THREE.ConeGeometry(0.27, 0.32, 14), THATCH_LIGHT, { y: G + 0.71 }),
  part(new THREE.CylinderGeometry(0.03, 0.045, 0.07, 8), THATCH_DARK, { y: G + 0.86 }),
  box(0.16, 0.27, 0.04, TIMBER, 0, G, 0.355),
  box(0.11, 0.24, 0.045, DARK, 0, G, 0.358),
  ...[-1, 1].map((s) => box(0.03, 0.1, 0.1, DARK, s * 0.357, G + 0.14)),
];

/** Maison sur pilotis : terrasse couverte, échelle, toit de palme à quatre pans. */
const stiltHouse = (wall, trim) => {
  const F = G + 0.2; // plancher
  return [
    ...corners(0.8, 0.8, (x, z) => post(0.028, F, TIMBER, x, 0, z)),
    ...[-0.4, 0.4].map((x) => post(0.028, F, TIMBER, x, 0, 0)),
    box(0.94, 0.035, 0.94, DECK, 0, F),
    box(0.78, 0.32, 0.52, wall, 0, F + 0.035, -0.17),
    ...[-0.39, -0.13, 0.13, 0.39].flatMap((x) => [0.095, -0.435].map((z) => box(0.025, 0.32, 0.02, TIMBER, x, F + 0.035, z))),
    ...[-0.42, 0.42].map((x) => post(0.018, 0.33, TIMBER, x, F + 0.035, 0.42)),
    // Garde-corps, ouvert devant l'échelle.
    box(0.56, 0.018, 0.018, TIMBER, -0.14, F + 0.15, 0.43),
    ...[-0.42, 0.42].map((x) => box(0.018, 0.018, 0.34, TIMBER, x, F + 0.15, 0.27)),
    ...[-0.3, -0.16, -0.02, 0.13].map((x) => box(0.015, 0.12, 0.015, TIMBER, x, F + 0.035, 0.43)),
    // Échelle.
    ...[0, 1, 2].map((k) => box(0.2, 0.025, 0.06, DECK, 0.27, G - 0.01 + k * 0.07, 0.62 - k * 0.055)),
    box(0.14, 0.25, 0.02, trim, 0.0, F + 0.035, 0.095),
    box(0.13, 0.11, 0.02, DARK, -0.26, F + 0.15, 0.095),
    box(0.13, 0.11, 0.02, DARK, 0.26, F + 0.15, 0.095),
    ...[-1, 1].map((s) => box(0.02, 0.11, 0.15, DARK, s * 0.387, F + 0.15, -0.17)),
    hip(1.14, 0.2, 1.12, THATCH, F + 0.35, { top: 0.62 }),
    hip(0.78, 0.22, 0.76, THATCH_LIGHT, F + 0.52, { top: 0.12 }),
    box(0.16, 0.03, 0.05, THATCH_DARK, 0, F + 0.73),
  ];
};

/** Grande case : long toit de palme pentu à deux pans, pignons tressés. */
const longhouse = (wall, trim) => [
  box(1.1, G + 0.05, 0.62, TIMBER, 0, 0),
  box(1.02, 0.27, 0.54, wall, 0, G + 0.05),
  gable(1.0, 0.42, 0.56, BAMBOO, G + 0.3),
  // Deux pans épais qui débordent.
  ...[-1, 1].map((s) => part(profile([[s * 0.42, -0.1], [0, 0.46], [0, 0.53], [s * 0.47, -0.09]], 1.2).rotateY(Math.PI / 2), s > 0 ? THATCH : THATCH_LIGHT, { y: G + 0.29 })),
  box(1.24, 0.045, 0.07, THATCH_DARK, 0, G + 0.79),
  box(0.02, 0.24, 0.14, trim, 0.515, G + 0.05),
  box(0.02, 0.24, 0.14, trim, -0.515, G + 0.05),
  ...[-0.34, 0, 0.34].flatMap((x) => [0.272, -0.272].map((z) => box(0.13, 0.1, 0.012, DARK, x, G + 0.12, z))),
  ...[-0.51, -0.17, 0.17, 0.51].flatMap((x) => [0.275, -0.275].map((z) => box(0.028, 0.27, 0.02, TIMBER, x, G + 0.05, z))),
];

/** Bungalow en bois peint : toit de tôle et véranda. */
const bungalow = (wall, trim) => [
  ...corners(0.86, 0.8, (x, z) => post(0.035, G + 0.06, STONE, x, 0, z)),
  box(0.96, 0.04, 0.9, DECK, 0, G + 0.05),
  box(0.86, 0.34, 0.58, wall, 0, G + 0.09, -0.13),
  // Lames horizontales.
  ...[0.08, 0.16, 0.24].map((y) => box(0.868, 0.008, 0.588, 0xffffff, 0, G + 0.09 + y, -0.13)),
  ...[-0.43, -0.15, 0.15, 0.43].map((x) => box(0.022, 0.32, 0.022, 0xf6f4ee, x, G + 0.09, 0.42)),
  ...[-0.29, 0.29].map((x) => box(0.28, 0.016, 0.016, 0xf6f4ee, x, G + 0.21, 0.42)),
  box(0.13, 0.25, 0.02, 0xf6f4ee, 0, G + 0.09, 0.165),
  ...shutters(-0.27, G + 0.2, 0.16, 1, 0xf6f4ee),
  ...shutters(0.27, G + 0.2, 0.16, 1, 0xf6f4ee),
  ...shutters(-0.2, G + 0.2, -0.42, -1, 0xf6f4ee),
  ...shutters(0.2, G + 0.2, -0.42, -1, 0xf6f4ee),
  ...sideWindow(-0.43, G + 0.2, -0.13, -1, 0xf6f4ee),
  ...sideWindow(0.43, G + 0.2, -0.13, 1, 0xf6f4ee),
  hip(1.08, 0.24, 1.04, trim, G + 0.42, { top: 0.3 }),
  box(0.2, 0.05, 0.02, DECK, 0, G, 0.47),
];

// --- Kits ---

const model = (make, wall, trim, roof, weight) => {
  const geometry = mergeGeometries(make(wall, trim));
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  geometry.translate(-(min.x + max.x) / 2, 0, -(min.z + max.z) / 2);
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  // Hauteur du bloc vu de loin : sans les fondations enterrées ni ce qui dépasse (cheminée, faîtage).
  size.y = (size.y - G) * 0.8;
  return { name: make.name, geometry, material, size, wall: new THREE.Color(wall), roof: new THREE.Color(roof), weight };
};

const WHITE = 0xf5f2ea;
const CREAM = 0xecdfc6;
const OCHRE = 0xe0b684;
const BLUE = 0x2f6fae;
const GREEN = 0x4f7d5a;

/** Même format que les kits chargés (voir assets.js) : { famille: { models } }. */
export function houseKits() {
  const med = (make, roof, weight, looks) => looks.map(([w, t]) => model(make, w, t, roof ?? t, weight / looks.length));
  const trop = (make, weight, looks) => looks.map(([w, t]) => model(make, w, t, make === bungalow ? t : THATCH, weight / looks.length));
  return {
    mediterranean: {
      models: [
        ...med(terraceHouse, FLOOR, 4, [[WHITE, BLUE], [CREAM, GREEN], [OCHRE, WOOD]]),
        ...med(steppedHouse, FLOOR, 3, [[WHITE, BLUE], [CREAM, WOOD]]),
        ...med(farmhouse, TILE, 4, [[CREAM, GREEN], [OCHRE, BLUE]]),
        ...med(chapel, null, 0.3, [[WHITE, BLUE]]),
      ],
    },
    tropical: {
      models: [
        ...trop(roundHut, 3, [[0xd9c39a, 0xa8553a], [0xe4d2ab, 0x3f7f8c]]),
        ...trop(stiltHouse, 4, [[BAMBOO, 0x3f7f8c], [0xb98d58, 0xa8553a]]),
        ...trop(longhouse, 1.5, [[0xcbb48a, 0xa8553a]]),
        ...trop(bungalow, 2, [[0x5fb3a8, 0xb5483a], [0xf0c05a, 0x8a9299], [0xe98a72, 0x8a9299]]),
      ],
    },
  };
}
