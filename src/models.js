import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part } from './util.js';
import { withPaint } from './lod.js';

/**
 * Modèles détaillés (niveau « près »), construits en code dans le même style low-poly que le reste.
 * Repère : x vers l'avant, y vers le haut, z latéral ; mêmes dimensions que les modèles simplifiés.
 * Les pièces « peintes » prennent la couleur de l'instance ; les autres gardent la leur.
 */

const GLASS = 0x26323d;
const TIRE = 0x1b1b1b;
const RIM = 0xb9bec4;
const TRIM = 0x2c2c2c;
const HEADLIGHT = 0xfff4d2;
const TAILLIGHT = 0xc41d1d;

/** Pièce de carrosserie : `paint` = 1 si elle prend la couleur de l'instance. */
export function piece(geometry, hex, opts, paint = 0) {
  return withPaint(part(geometry, hex, opts), paint);
}

/** Profil (x, y) extrudé sur la largeur, centré en z. */
export function profile(points, width) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2);
}

function wheels(xs, track, r = 0.03) {
  const out = [];
  for (const x of xs) {
    for (const side of [-1, 1]) {
      const z = side * track;
      out.push(piece(new THREE.CylinderGeometry(r, r, 0.024, 12).rotateX(Math.PI / 2), TIRE, { x, y: r, z }));
      out.push(piece(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.026, 8).rotateX(Math.PI / 2), RIM, { x, y: r, z }));
    }
  }
  return out;
}

/** Feux avant et arrière, pare-chocs. */
function lights(front, back, y, width) {
  const z = width * 0.32;
  return [
    piece(new THREE.BoxGeometry(0.006, 0.014, 0.028), HEADLIGHT, { x: front, y, z }),
    piece(new THREE.BoxGeometry(0.006, 0.014, 0.028), HEADLIGHT, { x: front, y, z: -z }),
    piece(new THREE.BoxGeometry(0.006, 0.012, 0.024), TAILLIGHT, { x: back, y: y + 0.008, z }),
    piece(new THREE.BoxGeometry(0.006, 0.012, 0.024), TAILLIGHT, { x: back, y: y + 0.008, z: -z }),
    piece(new THREE.BoxGeometry(0.012, 0.018, width + 0.004), TRIM, { x: front - 0.002, y: 0.042 }),
    piece(new THREE.BoxGeometry(0.012, 0.018, width + 0.004), TRIM, { x: back + 0.002, y: 0.042 }),
  ];
}

/** Berline (L = 0.26) ou citadine (plus courte, plus haute). */
function car({ length, width = 0.124, hood, cabin, roof }) {
  const f = length / 2;
  const b = -f;
  const top = 0.095;
  return mergeGeometries([
    // Caisse : capot incliné, coffre légèrement relevé.
    piece(profile([[b, 0.03], [f, 0.03], [f, 0.07], [f - hood, top], [b + 0.02, top + 0.004], [b, 0.085]], width), 0xffffff, {}, 1),
    // Habitacle vitré, un peu plus étroit, pare-brise et lunette inclinés.
    piece(profile([[cabin[0], top], [cabin[1], top], [cabin[1] - 0.035, roof], [cabin[0] + 0.02, roof]], width - 0.016), GLASS, {}),
    // Toit et montant central peints.
    piece(new THREE.BoxGeometry(cabin[1] - cabin[0] - 0.05, 0.008, width - 0.012), 0xffffff, { x: (cabin[0] + cabin[1]) / 2 - 0.008, y: roof + 0.003 }, 1),
    piece(new THREE.BoxGeometry(0.008, roof - top, width - 0.013), 0xffffff, { x: (cabin[0] + cabin[1]) / 2 - 0.01, y: (roof + top) / 2 }, 1),
    // Rétroviseurs.
    piece(new THREE.BoxGeometry(0.01, 0.01, 0.012), TRIM, { x: cabin[1] - 0.01, y: top + 0.01, z: width / 2 + 0.004 }),
    piece(new THREE.BoxGeometry(0.01, 0.01, 0.012), TRIM, { x: cabin[1] - 0.01, y: top + 0.01, z: -width / 2 - 0.004 }),
    ...lights(f + 0.002, b - 0.002, 0.065, width),
    ...wheels([f - 0.05, b + 0.05], width / 2 - 0.005),
  ]);
}

/** Camionnette : cabine vitrée à l'avant, caisse haute à l'arrière. */
function van() {
  const length = 0.28;
  const width = 0.13;
  const f = length / 2;
  const b = -f;
  const split = 0.04;
  return mergeGeometries([
    piece(new THREE.BoxGeometry(length, 0.07, width), 0xffffff, { y: 0.065 }, 1),
    piece(new THREE.BoxGeometry(split - b, 0.075, width), 0xf2f2f2, { x: (split + b) / 2, y: 0.137 }),
    piece(profile([[split, 0.1], [f - 0.02, 0.1], [split + 0.035, 0.165], [split, 0.165]], width - 0.01), GLASS, {}),
    piece(new THREE.BoxGeometry(0.04, 0.008, width - 0.008), 0xffffff, { x: split + 0.018, y: 0.168 }, 1),
    // Bande peinte le long de la caisse.
    piece(new THREE.BoxGeometry(split - b - 0.02, 0.014, width + 0.002), 0xffffff, { x: (split + b) / 2, y: 0.125 }, 1),
    ...lights(f + 0.002, b - 0.002, 0.07, width),
    ...wheels([f - 0.055, b + 0.05], width / 2 - 0.005, 0.032),
  ]);
}

/** Variantes de véhicules détaillés (l'indice est tiré au hasard pour chaque voiture). */
export function carModels() {
  return [
    car({ length: 0.26, hood: 0.07, cabin: [-0.09, 0.05], roof: 0.15 }),
    car({ length: 0.22, hood: 0.045, cabin: [-0.1, 0.05], roof: 0.158 }),
    van(),
  ];
}

/** Coque vue de dessus (même forme que le modèle simplifié), entre les hauteurs y0 et y1. */
function hull(scale, y0, y1) {
  const pts = [[-0.28, -0.1], [0.14, -0.1], [0.32, 0], [0.14, 0.1], [-0.28, 0.1]];
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x * scale, z * scale)));
  // L'extrusion part de y = 0 vers -depth après rotation : on la remonte à [y0, y1].
  return new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y1, 0);
}

export function boatModel() {
  return mergeGeometries([
    piece(hull(1, -0.02, 0.055), 0xffffff, {}, 1), // coque peinte
    piece(hull(1.01, 0.055, 0.08), 0xf6f4ee, {}), // plat-bord blanc
    piece(hull(0.93, 0.08, 0.084), 0xb08a5a, {}), // pont en bois
    // Cabine avec bandeau de vitres, puis timonerie.
    piece(new THREE.BoxGeometry(0.16, 0.07, 0.13), 0xf4f1ea, { x: -0.08, y: 0.119 }),
    piece(new THREE.BoxGeometry(0.163, 0.022, 0.133), GLASS, { x: -0.08, y: 0.128 }),
    piece(new THREE.BoxGeometry(0.08, 0.045, 0.1), 0xe2ddd0, { x: -0.1, y: 0.176 }),
    piece(new THREE.BoxGeometry(0.082, 0.016, 0.102), GLASS, { x: -0.1, y: 0.182 }),
    piece(new THREE.BoxGeometry(0.09, 0.006, 0.11), 0xffffff, { x: -0.1, y: 0.2 }, 1), // toit peint
    // Mât et feu.
    piece(new THREE.CylinderGeometry(0.004, 0.005, 0.14, 6), 0x9aa3ad, { x: -0.11, y: 0.27 }),
    piece(new THREE.BoxGeometry(0.05, 0.004, 0.004), 0x9aa3ad, { x: -0.11, y: 0.3 }),
    // Bouées et taquets sur le pont.
    piece(new THREE.TorusGeometry(0.014, 0.005, 5, 10).rotateX(Math.PI / 2), 0xe8502f, { x: 0.05, y: 0.09, z: 0.05 }),
    piece(new THREE.BoxGeometry(0.03, 0.012, 0.012), 0x666666, { x: 0.2, y: 0.09 }),
    piece(new THREE.BoxGeometry(0.03, 0.07, 0.035), 0x3a4148, { x: -0.295, y: 0.07 }), // moteur hors-bord, à la poupe
  ]);
}
