import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { piece, profile } from './models.js';

/**
 * Avions construits en code. Repère : x vers l'avant, y vers le haut, roues posées à y = 0.
 * Les pièces peintes (dérive, liseré, nacelles) prennent la couleur de la compagnie.
 */

const BODY = 0xf3f5f7;
const WING = 0xd5dade;
const GLASS = 0x26323d;
const METAL = 0x8f98a1;
const DARK = 0x2b2f33;

/** Fuselage de révolution : profil [x, rayon] de la queue vers le nez ; `lift` relève la queue. */
function fuselage(points, y, lift = 0) {
  const g = new THREE.LatheGeometry(points.map(([x, r]) => new THREE.Vector2(r, x)), 14).rotateZ(-Math.PI / 2);
  const pos = g.attributes.position;
  const tail = points[0][0];
  for (let k = 0; k < pos.count; k++) {
    const t = Math.max(0, (pos.getX(k) / tail - 0.4) / 0.6);
    pos.setY(k, pos.getY(k) + lift * t * t);
  }
  g.computeVertexNormals();
  return piece(g, BODY, { y });
}

/** Paire d'ailes : corde à l'emplanture [x0, x1], corde au saumon [x2, x3], demi-envergure, dièdre. */
function wings([x0, x1], [x2, x3], span, y, { thick = 0.014, dihedral = 0.06, hex = WING, paint = 0 } = {}) {
  return [-1, 1].map((side) => {
    const s = new THREE.Shape([[x0, 0], [x1, 0], [x3, side * span], [x2, side * span]].map(([x, z]) => new THREE.Vector2(x, z)));
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).rotateX(Math.PI / 2).rotateX(-side * dihedral);
    return piece(g, hex, { y: y + thick / 2 }, paint);
  });
}

const fin = (points, width = 0.014) => piece(profile(points, width), 0xffffff, {}, 1);
const box = (w, h, d, hex, x, y, z = 0, paint = 0) => piece(new THREE.BoxGeometry(w, h, d), hex, { x, y, z }, paint);
const tubeX = (r0, r1, length, hex, x, y, z, paint = 0) =>
  piece(new THREE.CylinderGeometry(r0, r1, length, 10).rotateZ(-Math.PI / 2), hex, { x, y, z }, paint);
const both = (z, make) => [make(z), make(-z)];

/** Hublots : petits carrés espacés de chaque côté du fuselage. */
function portholes(x0, x1, step, y, r) {
  const out = [];
  for (let x = x0; x <= x1 + 1e-6; x += step) out.push(...both(r, (z) => box(step * 0.45, 0.016, 0.004, GLASS, x, y, z)));
  return out;
}

function gear(noseX, mainX, track, height) {
  const leg = (x, z) => [
    box(0.01, height, 0.01, METAL, x, height / 2 + 0.01, z),
    piece(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 10).rotateX(Math.PI / 2), DARK, { x, y: 0.018, z }),
  ];
  return [...leg(noseX, 0), ...leg(mainX, track), ...leg(mainX, -track)];
}

/** Réacteur : nacelle peinte, entrée d'air sombre, tuyère métallique. */
const jet = (x, y, z, r, length) => [
  tubeX(r, r * 0.8, length, 0xffffff, x, y, z, 1),
  tubeX(r * 0.8, r * 0.8, 0.004, DARK, x + length / 2 + 0.001, y, z),
  tubeX(r * 0.6, r * 0.35, length * 0.35, METAL, x - length * 0.62, y, z),
];

/** Avion de ligne : ailes en flèche avec winglets, deux réacteurs sous les ailes. */
function airliner() {
  const y = 0.15;
  return mergeGeometries([
    fuselage([[-0.66, 0.008], [-0.5, 0.04], [-0.32, 0.064], [0.42, 0.066], [0.54, 0.054], [0.61, 0.03], [0.635, 0.001]], y, 0.03),
    ...wings([-0.13, 0.15], [-0.22, -0.13], 0.56, y - 0.035, { dihedral: 0.09 }),
    ...both(0.555, (z) => piece(profile([[-0.225, 0], [-0.135, 0], [-0.21, 0.07], [-0.24, 0.07]], 0.008), 0xffffff, { y: y + 0.015, z }, 1)),
    ...wings([-0.6, -0.48], [-0.66, -0.6], 0.2, y + 0.025, { thick: 0.01 }),
    fin([[-0.62, y + 0.03], [-0.42, y + 0.05], [-0.58, y + 0.27], [-0.66, y + 0.27]]),
    ...both(0.066, (z) => box(0.8, 0.008, 0.003, 0xffffff, 0.02, y - 0.012, z * 0.985, 1)),
    ...portholes(-0.34, 0.4, 0.04, y + 0.014, 0.0645),
    box(0.05, 0.024, 0.074, GLASS, 0.54, y + 0.034),
    ...both(0.21, (z) => jet(0.09, y - 0.062, z, 0.034, 0.13)).flat(),
    ...gear(0.44, -0.05, 0.075, 0.08),
  ]);
}

/** Bimoteur à hélices : aile haute et droite, empennage en T. */
function turboprop() {
  const y = 0.125;
  return mergeGeometries([
    fuselage([[-0.5, 0.008], [-0.36, 0.034], [-0.22, 0.054], [0.28, 0.055], [0.38, 0.042], [0.45, 0.018], [0.465, 0.001]], y, 0.03),
    ...wings([-0.06, 0.08], [-0.02, 0.06], 0.52, y + 0.058, { dihedral: 0.02 }),
    fin([[-0.48, y + 0.02], [-0.28, y + 0.04], [-0.42, y + 0.21], [-0.51, y + 0.21]]),
    ...wings([-0.52, -0.42], [-0.5, -0.44], 0.17, y + 0.215, { thick: 0.01, dihedral: 0 }),
    ...both(0.055, (z) => box(0.56, 0.02, 0.003, 0xffffff, 0.01, y - 0.018, z * 0.96, 1)),
    ...portholes(-0.2, 0.24, 0.055, y + 0.014, 0.0535),
    box(0.046, 0.024, 0.062, GLASS, 0.364, y + 0.028),
    ...both(0.19, (z) => [
      tubeX(0.02, 0.028, 0.2, 0xffffff, 0.06, y + 0.045, z, 1),
      piece(new THREE.ConeGeometry(0.014, 0.04, 8).rotateZ(-Math.PI / 2), METAL, { x: 0.185, y: y + 0.045, z }),
      box(0.006, 0.2, 0.016, DARK, 0.176, y + 0.045, z),
      box(0.006, 0.016, 0.2, DARK, 0.176, y + 0.045, z),
    ]).flat(),
    ...gear(0.3, -0.03, 0.06, 0.07),
  ]);
}

/** Petit jet d'affaires : fuselage effilé, réacteurs à l'arrière, empennage en T. */
function bizjet() {
  const y = 0.1;
  return mergeGeometries([
    fuselage([[-0.42, 0.006], [-0.3, 0.028], [-0.18, 0.042], [0.2, 0.043], [0.3, 0.032], [0.4, 0.01], [0.415, 0.001]], y, 0.025),
    ...wings([-0.12, 0.08], [-0.2, -0.14], 0.36, y - 0.024, { dihedral: 0.07, thick: 0.011 }),
    fin([[-0.4, y + 0.02], [-0.24, y + 0.035], [-0.38, y + 0.19], [-0.45, y + 0.19]], 0.011),
    ...wings([-0.44, -0.36], [-0.47, -0.42], 0.14, y + 0.193, { thick: 0.008, dihedral: 0 }),
    ...both(0.043, (z) => box(0.42, 0.01, 0.003, 0xffffff, 0.01, y - 0.01, z * 0.98, 1)),
    ...portholes(-0.1, 0.16, 0.052, y + 0.012, 0.0415),
    box(0.05, 0.02, 0.05, GLASS, 0.262, y + 0.026),
    ...both(0.066, (z) => jet(-0.21, y + 0.022, z, 0.022, 0.12)).flat(),
    ...gear(0.26, -0.05, 0.05, 0.055),
  ]);
}

export const planeModels = () => [airliner(), turboprop(), bizjet()];
export const LIVERIES = [0x2f62b5, 0xc8372d, 0x1f8a70, 0xe08a1e, 0x6a3fa0, 0x17818f];
