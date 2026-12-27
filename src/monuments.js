import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part } from './util.js';
import { profile } from './models.js';

/**
 * Monuments cachés, construits en code : ils apparaissent dans les villes portant certains noms
 * (voir landmarks.js). Repère : sol à y = 0, façade vers +z, taille en unités du jeu pour une ville
 * moyenne. Chaque monument pose son propre socle, qui descend sous le sol pour rattraper la pente.
 */

const SKIRT = 0.9; // profondeur des socles sous le sol
const DARK = 0x2f3a42;
const PAVING = 0xcfc6b4;
const LAWN = 0x6f9a4c;
const STONE = 0xcdbb95;
const MARBLE = 0xf1ede4;
const GOLD = 0xe0b040;

// --- Outils ---

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Pièce colorée, tournée (rx, ry, rz) avant d'être placée. */
function put(geometry, hex, { rx = 0, ry = 0, rz = 0, ...opts } = {}) {
  if (rx) geometry.rotateX(rx);
  if (rz) geometry.rotateZ(rz);
  if (ry) geometry.rotateY(ry);
  return part(geometry, hex, opts);
}
/** Boîte posée à la hauteur y. */
const box = (w, h, d, hex, x = 0, y = 0, z = 0, ry = 0) => put(new THREE.BoxGeometry(w, h, d), hex, { x, y: y + h / 2, z, ry });
/** Tronc de cône posé à la hauteur y (r1 en haut, r0 en bas). */
const cyl = (r1, r0, h, hex, x = 0, y = 0, z = 0, n = 12, ry = 0) => put(new THREE.CylinderGeometry(r1, r0, h, n), hex, { x, y: y + h / 2, z, ry });
const ball = (r, hex, x, y, z, { n = 12, ...opts } = {}) => put(new THREE.SphereGeometry(r, n, Math.ceil(n * 0.6)), hex, { x, y, z, ...opts });
/** Pyramide tronquée à base carrée : côtés w0 en bas, w1 en haut. */
const frustum = (w0, w1, h, hex, x = 0, y = 0, z = 0) => cyl(w1 * Math.SQRT1_2, w0 * Math.SQRT1_2, h, hex, x, y, z, 4, Math.PI / 4);
/** Forme de révolution : profil [rayon, y]. */
const lathe = (points, hex, x = 0, y = 0, z = 0, n = 16) => put(new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), n), hex, { x, y, z });
/** Toit à deux pans, faîtage selon z. */
const gable = (w, h, d, hex, x, y, z) => put(profile([[-w / 2, 0], [w / 2, 0], [0, h]], d), hex, { x, y, z });
const arc = (n, make) => Array.from({ length: n }, (_, k) => make((k / n) * Math.PI * 2, k)).flat();
const mirror = (make) => [-1, 1].flatMap(make);
const fourCorners = (make) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([i, j]) => make(i, j));

const _up = V(0, 1, 0);
/** Barre entre deux points. */
function bar(a, b, r, hex, r1 = r, n = 4) {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r, d.length(), n, 1, n < 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()));
  return part(g, hex, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
}

/** Boudin de section variable le long d'une courbe : points [x, y, z, rayon]. */
function sweep(points, hex, { rings = 24, sides = 9, flat = 1 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => V(x, y, z)));
  const radius = (t) => {
    const f = t * (points.length - 1);
    const k = Math.min(points.length - 2, Math.floor(f));
    return THREE.MathUtils.lerp(points[k][3], points[k + 1][3], f - k);
  };
  const pos = [];
  const index = [];
  const side = V(0, 0, 0);
  const up = V(0, 0, 0);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const c = curve.getPoint(t);
    const dir = curve.getTangent(t);
    side.crossVectors(Math.abs(dir.y) > 0.99 ? V(0, 0, -1) : _up, dir).normalize();
    up.crossVectors(dir, side);
    const r = radius(t);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const p = c.clone().addScaledVector(side, Math.cos(a) * r * flat).addScaledVector(up, Math.sin(a) * r);
      pos.push(p.x, p.y, p.z);
      if (i < rings) {
        const n = (j + 1) % sides;
        const q = i * sides;
        index.push(q + j, q + n, q + sides + j, q + n, q + sides + n, q + sides + j);
      }
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return part(g, hex);
}

/** Bulbe : profil arrondi terminé en pointe, sur r de rayon et h de haut. */
const onionProfile = (r, h) => [[0.72, 0], [0.95, 0.14], [1, 0.27], [0.9, 0.43], [0.62, 0.6], [0.3, 0.74], [0.1, 0.87], [0, 1]].map(([a, b]) => [a * r, b * h]);
const onion = (r, h, hex, x, y, z, n = 16) => lathe(onionProfile(r, h), hex, x, y, z, n);
/** Bulbe rayé en spirale. */
function stripedOnion(r, h, hexes, x, y, z, twist = 3) {
  const g = onion(r, h, hexes[0], x, y, z, 16);
  const { position: p, color } = g.attributes;
  const cs = hexes.map((c) => new THREE.Color(c));
  for (let k = 0; k < p.count; k += 3) {
    const cx = (p.getX(k) + p.getX(k + 1) + p.getX(k + 2)) / 3 - x;
    const cz = (p.getZ(k) + p.getZ(k + 1) + p.getZ(k + 2)) / 3 - z;
    const cy = (p.getY(k) + p.getY(k + 1) + p.getY(k + 2)) / 3 - y;
    const s = Math.floor(((Math.atan2(cz, cx) / (Math.PI * 2)) * 8 + (cy / h) * twist + 16));
    const c = cs[s % cs.length];
    for (let i = 0; i < 3; i++) color.setXYZ(k + i, c.r, c.g, c.b);
  }
  return g;
}

/** Socle carré ou rond, dont le dessus est à y = 0,04. */
const plinth = (w, d, hex) => box(w, SKIRT + 0.04, d, hex, 0, -SKIRT);
const roundPlinth = (r, hex, n = 24) => cyl(r, r, SKIRT + 0.04, hex, 0, -SKIRT, 0, n);
const tree = (x, z, s = 1, hex = 0x3f7a3a) => [cyl(0.02 * s, 0.025 * s, 0.1 * s, 0x6b4a32, x, 0.03, z, 5), ball(0.1 * s, hex, x, 0.03 + 0.17 * s, z, { n: 6 })];

/** Personnage drapé : robe plissée, de rayon r0 à r1. */
function robe(r0, r1, h, hex, x, y, z, folds = 9) {
  const g = new THREE.CylinderGeometry(r1, r0, h, folds * 2, 3);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const a = Math.atan2(p.getZ(k), p.getX(k));
    const f = 1 + 0.07 * Math.cos(a * folds);
    p.setX(k, p.getX(k) * f);
    p.setZ(k, p.getZ(k) * f * 0.8);
  }
  return put(g, hex, { x, y: y + h / 2, z });
}

// --- Monuments ---

/** Paris : tour Eiffel. */
function eiffel() {
  const IRON = 0x8a6547;
  const LIGHT = 0x9d7654;
  const out = [plinth(2.3, 2.3, LAWN), box(0.5, 0.012, 2.3, PAVING, 0, 0.04), box(2.3, 0.013, 0.5, PAVING, 0, 0.04)];
  // Demi-largeur extérieure de la tour, et largeur d'un pied, selon la hauteur.
  const half = (y) => (y < 0.85 ? 0.88 - (y / 0.85) * 0.36 : y < 1.6 ? 0.52 - ((y - 0.85) / 0.75) * 0.22 : 0.035 + 0.265 * ((4.2 - y) / 2.6) ** 1.7);
  const leg = (y) => 0.3 - 0.09 * y;
  const brace = (a, b, c, d, r) => [bar(a, d, r, LIGHT), bar(b, c, r, LIGHT)];

  // Quatre pieds séparés jusqu'au deuxième étage.
  const levels = [0.04, 0.32, 0.6, 0.85, 1.1, 1.35, 1.6];
  fourCorners((i, j) => {
    const ring = (y) => {
      const o = half(y);
      const n = o - leg(y);
      return [V(i * o, y, j * o), V(i * n, y, j * o), V(i * n, y, j * n), V(i * o, y, j * n)];
    };
    for (let k = 0; k + 1 < levels.length; k++) {
      const a = ring(levels[k]);
      const b = ring(levels[k + 1]);
      for (let c = 0; c < 4; c++) {
        const n = (c + 1) % 4;
        out.push(bar(a[c], b[c], 0.022, IRON), ...brace(a[c], a[n], b[c], b[n], 0.011), bar(b[c], b[n], 0.012, IRON));
      }
    }
    out.push(box(0.4, 0.1, 0.4, STONE, i * 0.73, 0.02, j * 0.73));
    return [];
  });
  // Fût unique au-dessus.
  const upper = [1.6, 1.9, 2.2, 2.5, 2.8, 3.1, 3.4, 3.7, 3.95];
  const ring = (y) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => V(i * half(y), y, j * half(y)));
  for (let k = 0; k + 1 < upper.length; k++) {
    const a = ring(upper[k]);
    const b = ring(upper[k + 1]);
    for (let c = 0; c < 4; c++) {
      const n = (c + 1) % 4;
      out.push(bar(a[c], b[c], 0.022, IRON), ...brace(a[c], a[n], b[c], b[n], 0.012));
    }
  }
  // Grandes arches entre les pieds.
  for (let s = 0; s < 4; s++) {
    out.push(put(new THREE.TorusGeometry(0.5, 0.022, 4, 14, Math.PI).scale(1, 0.92, 1).translate(0, 0.32, 0.6), LIGHT, { ry: (s * Math.PI) / 2 }));
  }
  out.push(
    box(1.16, 0.07, 1.16, IRON, 0, 0.83), box(1.22, 0.02, 1.22, LIGHT, 0, 0.9),
    box(0.7, 0.06, 0.7, IRON, 0, 1.58), box(0.75, 0.02, 0.75, LIGHT, 0, 1.64),
    box(0.2, 0.05, 0.2, IRON, 0, 3.93), box(0.13, 0.1, 0.13, LIGHT, 0, 3.98),
    cyl(0.03, 0.06, 0.08, IRON, 0, 4.08, 0, 8), cyl(0.006, 0.014, 0.34, IRON, 0, 4.16, 0, 5),
    ...fourCorners((i, j) => tree(i * 1.02, j * 0.42)), ...fourCorners((i, j) => tree(i * 0.42, j * 1.02)),
  );
  return out;
}

/** New York : statue de la Liberté. */
function liberty() {
  const COPPER = 0x7dbda4;
  const SHADE = 0x69a890;
  const star = new THREE.Shape(Array.from({ length: 22 }, (_, k) => {
    const a = (k / 22) * Math.PI * 2;
    const r = k % 2 ? 0.66 : 0.92;
    return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  }));
  const y = 1.32; // pieds de la statue
  const hand = V(-0.3, y + 1.62, 0.06);
  return [
    roundPlinth(1.15, LAWN),
    put(new THREE.ExtrudeGeometry(star, { depth: 0.24, bevelEnabled: false }), 0xb5a68c, { rx: -Math.PI / 2, y: 0.02 }),
    frustum(0.95, 0.85, 0.2, STONE, 0, 0.26),
    frustum(0.66, 0.52, 0.72, STONE, 0, 0.46),
    box(0.66, 0.06, 0.66, 0xbfae8a, 0, 1.16), box(0.54, 0.1, 0.54, STONE, 0, 1.22),
    ...[0, 1, 2, 3].flatMap((s) => [-0.12, 0, 0.12].map((x) => put(new THREE.BoxGeometry(0.06, 0.26, 0.02).translate(x, 0, 0.278), DARK, { ry: (s * Math.PI) / 2, y: 0.95 }))),
    // Robe, buste, drapé.
    robe(0.25, 0.17, 0.72, COPPER, 0, y, 0),
    robe(0.18, 0.15, 0.36, COPPER, 0, y + 0.68, 0, 7),
    bar(V(0.17, y + 1.0, 0.06), V(-0.16, y + 0.55, 0.12), 0.055, SHADE, 0.04, 6),
    // Tête, cheveux et couronne à sept pointes.
    cyl(0.05, 0.06, 0.1, COPPER, 0, y + 1.02, 0, 8),
    ball(0.095, COPPER, 0, y + 1.17, 0.01, { n: 10, sy: 1.15 }),
    ball(0.09, SHADE, 0, y + 1.17, -0.035, { n: 8 }),
    put(new THREE.CylinderGeometry(0.115, 0.1, 0.045, 12), SHADE, { y: y + 1.23, z: 0.0 }),
    ...[-3, -2, -1, 0, 1, 2, 3].map((k) => {
      const a = (k / 3) * 1.35;
      const d = V(Math.sin(a), 0.75 * Math.cos(a) + 0.25, Math.cos(a) * 0.35);
      return bar(V(0, y + 1.24, 0).addScaledVector(d, 0.1), V(0, y + 1.24, 0).addScaledVector(d, 0.27), 0.016, COPPER, 0.002, 4);
    }),
    // Bras levé et flambeau.
    bar(V(-0.13, y + 0.96, 0), V(-0.24, y + 1.3, 0.03), 0.062, COPPER, 0.045, 7),
    bar(V(-0.24, y + 1.28, 0.03), hand, 0.045, COPPER, 0.032, 7),
    cyl(0.055, 0.022, 0.14, SHADE, hand.x, hand.y - 0.02, hand.z, 8),
    cyl(0.08, 0.075, 0.02, COPPER, hand.x, hand.y + 0.12, hand.z, 10),
    lathe([[0.03, 0], [0.055, 0.05], [0.035, 0.12], [0, 0.19]], 0xffc832, hand.x, hand.y + 0.14, hand.z, 8),
    // Bras plié et tablette.
    bar(V(0.14, y + 0.95, 0), V(0.22, y + 0.7, 0.06), 0.055, COPPER, 0.045, 7),
    bar(V(0.22, y + 0.7, 0.06), V(0.16, y + 0.74, 0.2), 0.042, COPPER, 0.035, 7),
    put(new THREE.BoxGeometry(0.17, 0.27, 0.035), SHADE, { rx: -0.2, ry: 0.35, x: 0.19, y: y + 0.83, z: 0.19 }),
    ...arc(7, (a) => tree(Math.cos(a + 0.3) * 1.02, Math.sin(a + 0.3) * 1.02, 0.9)),
  ];
}

/** Voile de l'Opéra de Sydney : voûte en ogive qui s'ouvre vers +z. */
function shell(w, h, length, lean, { x = 0, y = 0, z = 0, ry = 0 }) {
  const U = 7;
  const N = 6;
  const TOP = Math.PI / 3;
  const at = (u, v) => {
    const t = (1 - Math.abs(v)) * TOP;
    const px = (Math.sign(v) * w * Math.sqrt(u) * (Math.cos(t) - Math.cos(TOP))) / (1 - Math.cos(TOP));
    const py = (h * u ** 0.75 * Math.sin(t)) / Math.sin(TOP);
    return [px, py, (u - 1) * length + lean * py * u];
  };
  const grid = (us, vs, f) => {
    const g = new THREE.BufferGeometry();
    const pos = [];
    for (let i = 0; i + 1 < us.length; i++) {
      for (let j = 0; j + 1 < vs.length; j++) {
        const [a, b, c, d] = [f(us[i], vs[j]), f(us[i + 1], vs[j]), f(us[i + 1], vs[j + 1]), f(us[i], vs[j + 1])];
        pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };
  const vs = Array.from({ length: 2 * N + 1 }, (_, k) => 1 - k / N);
  const us = Array.from({ length: U + 1 }, (_, k) => 0.0001 + (k / U) * 0.9999);
  // Verrière en retrait : du bord de l'arche jusqu'à son axe.
  const glass = grid([0, 1], vs, (k, v) => {
    const [px, py, pz] = at(0.9, v);
    return k ? [px * 0.98, py * 0.98, pz] : [0, py * 0.98, pz];
  });
  return [put(grid(us, vs, at), 0xf7f4ec, { ry, x, y, z }), put(glass, 0x4a5a63, { ry, x, y, z })];
}

/** Sydney : l'Opéra. */
function opera() {
  const hall = (x, s, ry) => {
    const c = Math.cos(ry);
    const n = Math.sin(ry);
    const sail = (w, h, l, lean, dz, back = false) => shell(w * s, h * s, l * s, lean, { x: x + n * dz * s, y: 0.26, z: c * dz * s, ry: ry + (back ? Math.PI : 0) });
    return [...sail(0.36, 0.8, 0.62, 0.42, 0.72), ...sail(0.42, 1.12, 0.72, 0.42, 0.26), ...sail(0.36, 0.86, 0.6, 0.4, -0.2), ...sail(0.34, 0.62, 0.5, 0.42, -0.55, true)];
  };
  return [
    box(2.7, SKIRT + 0.04, 2.9, 0x4f93b8, 0, -SKIRT),
    box(2.2, 0.12, 2.5, 0xc9a98a, 0, 0.02), box(2.0, 0.12, 2.15, 0xd8bb9c, 0, 0.14, 0.05),
    ...[0, 1, 2].map((k) => box(1.4, 0.04 * (k + 1), 0.08, 0xc9a98a, 0, 0.14, -1.2 + k * 0.08)),
    ...hall(-0.45, 1.08, -0.1), ...hall(0.52, 0.88, 0.1),
    ...shell(0.17, 0.32, 0.26, 0.4, { x: -0.78, y: 0.26, z: -0.8, ry: 0.2 }),
  ];
}

/** Tokyo : un grand lézard très connu. Le souffle est un élément animé (voir landmarks.js). */
function godzilla() {
  const SKIN = 0x566a5c;
  const SKIN_DARK = 0x43554a;
  const BELLY = 0x74826c;
  const PLATE = 0xa9c9cf;
  const BONE = 0xf3efdc;
  // Épine dorsale, du bout de la queue à la nuque : une seule courbe.
  const spine = [
    [1.12, 0.1, -0.35, 0.02], [0.98, 0.12, -0.85, 0.07], [0.55, 0.17, -1.15, 0.13], [0.12, 0.34, -0.92, 0.2],
    [0, 0.72, -0.42, 0.33], [0, 1.15, -0.12, 0.42], [0, 1.6, 0, 0.36], [0, 2.0, 0.06, 0.25], [0, 2.3, 0.16, 0.19], [0, 2.44, 0.34, 0.16],
  ];
  const curve = new THREE.CatmullRomCurve3(spine.map(([x, y, z]) => V(x, y, z)));
  const out = [roundPlinth(1.45, 0x8f9194), sweep(spine, SKIN, { rings: 34, sides: 11 })];

  // Ventre plus clair.
  out.push(put(new THREE.SphereGeometry(1, 12, 9), BELLY, { sx: 0.29, sy: 0.52, sz: 0.2, y: 1.3, z: 0.18 }));
  // Plaques dorsales, grandes au milieu du dos, en trois rangées.
  const radius = (t) => {
    const f = t * (spine.length - 1);
    const k = Math.min(spine.length - 2, Math.floor(f));
    return THREE.MathUtils.lerp(spine[k][3], spine[k + 1][3], f - k);
  };
  const plate = (t, s, side, tilt) => {
    const p = curve.getPoint(t);
    const dir = curve.getTangent(t);
    const across = V(0, 1, 0).cross(dir).normalize();
    const back = dir.clone().cross(across).normalize();
    const shape = new THREE.Shape([[-0.5, 0], [0.5, 0], [0.42, 0.42], [0.2, 0.5], [0.12, 1], [-0.12, 0.6], [-0.4, 0.55]].map(([a, b]) => new THREE.Vector2(a * s, b * s)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.015);
    if (tilt) g.rotateX(tilt);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(dir, back, dir.clone().cross(back)));
    const o = p.addScaledVector(back, radius(t) * 0.86).addScaledVector(across, side);
    return part(g, PLATE, { x: o.x, y: o.y, z: o.z });
  };
  for (let k = 0; k < 12; k++) {
    const t = 0.2 + k * 0.062;
    out.push(plate(t, 0.12 + 0.4 * Math.sin(((k + 0.5) / 12) * Math.PI) ** 1.5, 0, 0));
    if (k > 2 && k < 10) out.push(...mirror((s) => [plate(t + 0.03, 0.09 + 0.16 * Math.sin(((k - 2) / 8) * Math.PI), s * 0.13, -s * 0.35)]));
  }
  // Pattes arrière : cuisse, mollet, pied griffu.
  out.push(...mirror((s) => [
    ball(0.3, SKIN, s * 0.33, 0.74, 0.0, { n: 10, sy: 1.25, sx: 0.85 }),
    cyl(0.19, 0.17, 0.5, SKIN_DARK, s * 0.38, 0.08, 0.02, 9),
    ball(0.2, SKIN_DARK, s * 0.39, 0.12, 0.13, { n: 9, sy: 0.5, sz: 1.35 }),
    ...[-0.1, 0, 0.1].map((x) => bar(V(s * 0.39 + x, 0.1, 0.34), V(s * 0.39 + x, 0.05, 0.47), 0.035, BONE, 0.004, 5)),
    // Bras.
    ball(0.13, SKIN, s * 0.33, 1.72, 0.08, { n: 8 }),
    bar(V(s * 0.36, 1.7, 0.1), V(s * 0.45, 1.42, 0.27), 0.095, SKIN, 0.07, 7),
    bar(V(s * 0.45, 1.43, 0.25), V(s * 0.36, 1.46, 0.52), 0.072, SKIN_DARK, 0.055, 7),
    ...[-0.04, 0.0, 0.04].map((x) => bar(V(s * 0.36 + x, 1.46, 0.5), V(s * 0.35 + x * 1.5, 1.4, 0.61), 0.02, BONE, 0.003, 4)),
  ]));
  // Tête : crâne, museau, mâchoire ouverte, dents, yeux.
  out.push(
    ball(0.2, SKIN, 0, 2.5, 0.36, { n: 10, sy: 0.85, sz: 1.15 }),
    put(profile([[0, 0], [0.36, 0], [0.38, 0.08], [0.3, 0.15], [0, 0.2]], 0.24), SKIN, { ry: -Math.PI / 2, y: 2.44, z: 0.42 }),
    put(profile([[0, 0], [0.32, -0.02], [0.33, 0.03], [0, 0.07]], 0.2), SKIN_DARK, { rz: -0.32, ry: -Math.PI / 2, y: 2.35, z: 0.42 }),
    put(new THREE.BoxGeometry(0.15, 0.02, 0.24), 0xb5423c, { rx: 0.3, y: 2.36, z: 0.57 }),
    ...mirror((s) => [
      ball(0.036, 0xffd23c, s * 0.125, 2.6, 0.56, { n: 8 }), ball(0.018, 0x14100c, s * 0.142, 2.602, 0.588, { n: 6 }),
      put(new THREE.BoxGeometry(0.07, 0.035, 0.16), SKIN_DARK, { rz: s * -0.25, x: s * 0.12, y: 2.645, z: 0.55 }),
      ...[0.52, 0.6, 0.68, 0.76].map((z) => bar(V(s * 0.105, 2.45, z), V(s * 0.105, 2.385, z), 0.016, BONE, 0.002, 4)),
    ]),
  );
  // Quelques immeubles à ses pieds, dont un en mauvais état.
  const block = (x, z, w, h, hex, tilt = 0) => [
    put(new THREE.BoxGeometry(w, h, w), hex, { rz: tilt, x, y: h / 2, z }),
    ...[0.3, 0.55, 0.8].map((k) => put(new THREE.BoxGeometry(w * 1.02, h * 0.09, w * 1.02).translate(0, h * (k - 0.5), 0), DARK, { rz: tilt, x, y: h / 2, z })),
  ];
  out.push(
    ...block(-0.95, 0.62, 0.26, 0.62, 0xd9d3c6), ...block(-1.02, 0.12, 0.24, 0.42, 0xb9c4cc), ...block(0.92, 0.72, 0.24, 0.52, 0xc9b8a4, 0.38),
    ...block(-0.75, -0.72, 0.28, 0.5, 0xcdd3d6), box(0.12, 0.06, 0.1, 0x9a958c, 0.6, 0.04, 0.95, 0.5), box(0.09, 0.08, 0.08, 0xaaa59b, 0.38, 0.04, 1.08, 1), box(0.1, 0.05, 0.14, 0x9a958c, 1.18, 0.04, 0.45, 0.8),
  );
  return out;
}

/** Londres : Big Ben et un bout du palais de Westminster. */
function bigBen() {
  const WALL = 0xc9a768;
  const TRIM = 0xb08e52;
  const ROOF = 0x55656b;
  const X = -0.62;
  const out = [
    plinth(2.3, 1.3, PAVING), box(0.5, 2.05, 0.5, WALL, X, 0.02),
    ...[0.45, 0.9, 1.35, 1.8].map((y) => box(0.54, 0.04, 0.54, TRIM, X, y)),
    ...fourCorners((i, j) => [box(0.08, 2.75, 0.08, TRIM, X + i * 0.25, 0.02, j * 0.25), cyl(0, 0.05, 0.16, ROOF, X + i * 0.25, 2.77, j * 0.25, 4, Math.PI / 4)]),
    box(0.58, 0.58, 0.58, WALL, X, 2.05), box(0.64, 0.05, 0.64, TRIM, X, 2.63),
    frustum(0.6, 0.4, 0.26, ROOF, X, 2.68), box(0.36, 0.16, 0.36, WALL, X, 2.94), box(0.3, 0.12, 0.38, DARK, X, 2.96), box(0.38, 0.12, 0.3, DARK, X, 2.96),
    frustum(0.42, 0.02, 0.55, ROOF, X, 3.1), cyl(0.008, 0.012, 0.18, GOLD, X, 3.62, 0, 5),
  ];
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    const face = (g, hex) => out.push(put(g, hex, { ry, x: X, y: 2.34 }));
    face(new THREE.CylinderGeometry(0.235, 0.235, 0.02, 20).rotateX(Math.PI / 2).translate(0, 0, 0.292), GOLD);
    face(new THREE.CylinderGeometry(0.205, 0.205, 0.02, 20).rotateX(Math.PI / 2).translate(0, 0, 0.3), 0xfbf8ec);
    face(new THREE.BoxGeometry(0.018, 0.17, 0.01).translate(0, 0.07, 0.315), 0x1d2226);
    face(new THREE.BoxGeometry(0.022, 0.12, 0.01).translate(0, 0.05, 0.315).rotateZ(-1.9), 0x1d2226);
    for (const x of [-0.11, 0, 0.11]) face(new THREE.BoxGeometry(0.035, 1.55, 0.01).translate(x, -1.3, 0.252), TRIM);
  }
  // Palais : long corps de bâtiment, contreforts, pinacles.
  out.push(box(1.35, 0.66, 0.56, WALL, 0.36, 0.02), put(profile([[-0.3, 0], [0.3, 0], [0, 0.22]], 1.35), ROOF, { ry: Math.PI / 2, x: 0.36, y: 0.68 }));
  for (let k = 0; k <= 6; k++) {
    const x = -0.28 + k * 0.215;
    out.push(...mirror((s) => [box(0.05, 0.78, 0.05, TRIM, x, 0.02, s * 0.29), cyl(0, 0.035, 0.12, ROOF, x, 0.8, s * 0.29, 4)]));
    if (k < 6) out.push(...mirror((s) => [0.14, 0.42].map((y) => box(0.1, 0.18, 0.012, DARK, x + 0.107, y, s * 0.282))));
  }
  return out;
}

/** Rome : le Colisée, mur extérieur effondré d'un côté. */
function colosseum() {
  const WALL = 0xd6bd92;
  const OLD = 0xc2a679;
  const N = 36;
  const out = [cyl(1, 1, SKIRT + 0.04, PAVING, 0, -SKIRT, 0, 28).scale(1.55, 1, 1.3)];
  const wall = (rx, rz, k, levels, thick, hex) => {
    const a = ((k + 0.5) / N) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const z = Math.sin(a) * rz;
    const w = ((Math.PI * 2) / N) * Math.hypot(rx * Math.sin(a), rz * Math.cos(a)) * 1.06;
    const ang = Math.atan2(Math.cos(a) / rx, Math.sin(a) / rz); // la façade regarde vers l'extérieur
    const H = 0.27;
    out.push(box(w, levels * H, thick, hex, x, 0.03, z, ang));
    for (let l = 0; l < levels; l++) {
      const y = 0.03 + l * H;
      if (l < 3) {
        out.push(put(new THREE.BoxGeometry(w * 0.52, 0.13, 0.01).translate(0, 0, thick / 2 + 0.002), DARK, { ry: ang, x, y: y + 0.105, z }));
        out.push(put(new THREE.CylinderGeometry(w * 0.26, w * 0.26, 0.01, 8, 1, false, Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0, thick / 2 + 0.002), DARK, { ry: ang, x, y: y + 0.17, z }));
      } else out.push(put(new THREE.BoxGeometry(w * 0.2, 0.06, 0.01).translate(0, 0, thick / 2 + 0.002), DARK, { ry: ang, x, y: y + 0.13, z }));
      out.push(put(new THREE.BoxGeometry(w, 0.025, 0.03).translate(0, 0, thick / 2), OLD, { ry: ang, x, y: y + H - 0.012, z }));
    }
  };
  for (let k = 0; k < N; k++) {
    // Mur complet à l'arrière ; brèche sur l'avant droit, avec des bords en escalier.
    const inGap = k >= 1 && k <= 11;
    const levels = inGap ? 0 : k === 0 || k === 12 ? 2 : k === 35 || k === 13 ? 3 : 4;
    if (levels) wall(1.36, 1.12, k, levels, 0.09, WALL);
    wall(1.2, 0.97, k, 2, 0.1, OLD);
  }
  // Gradins et arène.
  out.push(put(new THREE.LatheGeometry([[0.5, 0.06], [0.62, 0.2], [0.66, 0.2], [0.78, 0.34], [0.82, 0.34], [0.96, 0.52]].map(([r, y]) => new THREE.Vector2(r, y)), 32), 0xc7ac80, { sx: 1.22 }));
  out.push(put(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 28), 0xe3cf9f, { sx: 1.22, y: 0.05 }));
  for (const z of [-0.24, -0.12, 0, 0.12, 0.24]) out.push(box(0.85, 0.05, 0.03, OLD, 0, 0.06, z));
  return out;
}

/** Pise : la tour penchée. */
function pisa() {
  const WALL = 0xf0eadb;
  const TRIM = 0xd9d0bb;
  const tower = [cyl(0.4, 0.42, 0.5, WALL, 0, 0, 0, 18), cyl(0.45, 0.45, 0.04, TRIM, 0, 0.5, 0, 18)];
  tower.push(...arc(14, (a) => [box(0.05, 0.36, 0.05, TRIM, Math.cos(a) * 0.41, 0.04, Math.sin(a) * 0.41, -a)]));
  for (let l = 0; l < 6; l++) {
    const y = 0.54 + l * 0.29;
    tower.push(cyl(0.32, 0.32, 0.25, 0xc8bfa9, 0, y, 0, 18), cyl(0.44, 0.44, 0.04, TRIM, 0, y + 0.25, 0, 18));
    tower.push(...arc(18, (a) => [cyl(0.018, 0.018, 0.25, WALL, Math.cos(a) * 0.4, y, Math.sin(a) * 0.4, 5)]));
  }
  tower.push(cyl(0.3, 0.3, 0.32, WALL, 0, 2.28, 0, 16), cyl(0.33, 0.33, 0.04, TRIM, 0, 2.6, 0, 16));
  tower.push(...arc(8, (a) => [put(new THREE.BoxGeometry(0.1, 0.2, 0.02).translate(0, 0, 0.297), DARK, { ry: a, y: 2.42 })]));
  tower.push(cyl(0.008, 0.008, 0.3, 0x888888, 0, 2.64, 0, 5), box(0.16, 0.09, 0.01, 0xc8372d, 0.085, 2.84));
  // Tout ce qui précède penche ; le socle reste droit.
  const lean = mergeGeometries(tower).rotateZ(-0.1).translate(-0.1, 0.03, 0);
  return [roundPlinth(1.0, LAWN), cyl(0.56, 0.56, 0.05, PAVING, 0, 0.02, 0, 20), lean, ...tree(-0.75, 0.3), ...tree(-0.6, -0.5, 1.2), ...tree(0.7, -0.4)];
}

/** Le Caire : les pyramides et le Sphinx. */
function pyramids() {
  const SAND = 0xe2c58c;
  const LIGHT = 0xd9b878;
  const SHADE = 0xcda969;
  const pyramid = (x, z, w, h, steps, cap) => Array.from({ length: steps }, (_, k) => {
    const a = w * (1 - k / steps);
    return frustum(a, a - (w / steps) * 0.55, h / steps, cap && k >= steps - 3 ? 0xf1e6cc : k % 2 ? LIGHT : SHADE, x, 0.03 + (k * h) / steps, z);
  });
  const px = 0.42;
  const pz = 1.0;
  return [
    box(3.3, SKIRT + 0.04, 3.0, SAND, 0, -SKIRT),
    ...pyramid(-0.52, -0.42, 1.8, 1.2, 14, false), ...pyramid(0.8, -0.72, 1.25, 0.9, 11, true), ...pyramid(1.25, 0.28, 0.6, 0.42, 7, false),
    // Sphinx, tourné vers l'avant.
    box(0.28, 0.2, 0.62, LIGHT, px, 0.03, pz - 0.22), ball(0.15, LIGHT, px, 0.22, pz - 0.42, { n: 8, sz: 1.2 }),
    ...mirror((s) => [box(0.09, 0.09, 0.42, LIGHT, px + s * 0.1, 0.03, pz + 0.22)]), box(0.22, 0.2, 0.14, LIGHT, px, 0.18, pz + 0.02),
    frustum(0.34, 0.22, 0.26, 0xc79a4e, px, 0.34, pz + 0.02), box(0.15, 0.19, 0.1, LIGHT, px, 0.36, pz + 0.12),
    ...mirror((s) => [box(0.03, 0.025, 0.01, DARK, px + s * 0.035, 0.46, pz + 0.171)]), box(0.03, 0.06, 0.03, SHADE, px, 0.41, pz + 0.175),
    // Palmiers.
    ...[[-1.35, 1.1], [-1.1, 1.25], [-0.6, 1.2]].flatMap(([x, z]) => [cyl(0.014, 0.022, 0.34, 0x8a6a48, x, 0.02, z, 5), cyl(0, 0.17, 0.07, 0x4f9a3a, x, 0.33, z, 7)]),
  ];
}

/** Athènes : le Parthénon. */
function parthenon() {
  const S = 0xe9ddc2;
  const T = 0xd8c9a8;
  const W = 1.5;
  const D = 2.5;
  const out = [box(2.2, SKIRT + 0.12, 3.1, 0xb9ab8c, 0, -SKIRT)];
  [0, 1, 2].forEach((k) => out.push(box(W + 0.3 - k * 0.1, 0.06, D + 0.3 - k * 0.1, T, 0, 0.12 + k * 0.06)));
  const y = 0.3;
  const column = (x, z) => [cyl(0.055, 0.07, 0.72, S, x, y, z, 10), box(0.17, 0.04, 0.17, T, x, y + 0.72, z)];
  for (let i = 0; i < 8; i++) for (const s of [-1, 1]) out.push(...column(-0.66 + (i * 1.32) / 7, s * (D / 2 - 0.09)));
  for (let j = 1; j < 12; j++) for (const s of [-1, 1]) out.push(...column(s * 0.66, -(D / 2 - 0.09) + (j * (D - 0.18)) / 12));
  out.push(
    box(0.92, 0.74, 1.8, T, 0, y), box(0.3, 0.5, 0.01, DARK, 0, y, 0.906),
    box(W, 0.16, D, S, 0, y + 0.76), box(W + 0.08, 0.03, D + 0.08, T, 0, y + 0.92),
    gable(W + 0.02, 0.32, D - 0.06, S, 0, y + 0.95, 0),
    ...mirror((s) => [bar(V(s * 0.8, y + 0.955, 0), V(0, y + 1.3, 0), 0.02, 0xb9764c)]),
    ...mirror((s) => [put(profile([[s * 0.82, 0], [0, 0.35], [0, 0.39], [s * 0.85, 0.02]], D + 0.08), 0xc98a5e, { y: y + 0.94 })]),
    ...Array.from({ length: 9 }, (_, k) => mirror((s) => [box(0.05, 0.11, 0.01, T, -0.66 + k * 0.165, y + 0.785, s * (D / 2 + 0.004))])).flat(),
    ...[[-0.3, 0.13], [-0.1, 0.2], [0.1, 0.2], [0.3, 0.13]].map(([x, h]) => box(0.07, h, 0.04, MARBLE, x, y + 0.95, D / 2 - 0.02)),
  );
  return out;
}

/** Rio : le Christ rédempteur sur son rocher. */
function redeemer() {
  const S = 0xeae6da;
  const T = 0xd3cec0;
  const y = 1.28;
  const rock = new THREE.IcosahedronGeometry(1, 2);
  const p = rock.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const a = p.getX(k), b = p.getY(k), c = p.getZ(k);
    const n = 1 + 0.09 * Math.sin(a * 7 + b * 3) * Math.cos(c * 6 - b * 4);
    p.setXYZ(k, a * n, b, c * n);
  }
  return [
    roundPlinth(1.15, 0x4f8a3f),
    put(rock, 0x5a8f45, { sx: 1.08, sz: 1.0, sy: 1.15, y: -0.05 }), put(new THREE.IcosahedronGeometry(0.6, 1), 0x8b8276, { y: 0.6, sy: 0.85, x: 0.08 }),
    cyl(0.4, 0.46, 0.26, 0xb8b0a0, 0, 0.92, 0, 14), box(0.34, 0.16, 0.3, 0x8f887a, 0, y - 0.14),
    robe(0.19, 0.15, 0.8, S, 0, y, 0, 8), robe(0.16, 0.15, 0.42, S, 0, y + 0.76, 0, 7),
    // Bras grands ouverts, manches larges.
    box(1.5, 0.11, 0.13, S, 0, y + 0.99), ...mirror((s) => [
      put(profile([[0.1, 0.02], [0.62, 0.02], [0.6, -0.17], [0.2, -0.2]].map(([a, b]) => [a * s, b]), 0.11), T, { y: y + 1.0 }),
      box(0.13, 0.05, 0.09, S, s * 0.79, y + 1.02),
    ]),
    bar(V(-0.12, y + 1.1, 0.1), V(0.12, y + 0.35, 0.15), 0.03, T, 0.04, 5),
    cyl(0.05, 0.06, 0.08, S, 0, y + 1.14, 0, 8), ball(0.095, S, 0, y + 1.28, 0.02, { n: 10, sy: 1.2 }), ball(0.095, T, 0, y + 1.27, -0.02, { n: 9, sy: 1.25 }),
    put(new THREE.ConeGeometry(0.05, 0.1, 6), T, { rx: Math.PI, y: y + 1.18, z: 0.07 }),
    ...arc(9, (a, k) => tree(Math.cos(a) * 0.98, Math.sin(a) * 0.95, 1 + (k % 3) * 0.2)),
  ];
}

/** Moscou : la cathédrale Saint-Basile. */
function basil() {
  const BRICK = 0xb5482f;
  const WHITE = 0xf3ead8;
  const out = [plinth(2.3, 2.3, PAVING), cyl(0.95, 0.98, 0.24, WHITE, 0, 0.02, 0, 8, Math.PI / 8), cyl(0.86, 0.88, 0.2, BRICK, 0, 0.26, 0, 8, Math.PI / 8)];
  out.push(...arc(24, (a) => [put(new THREE.BoxGeometry(0.1, 0.13, 0.02).translate(0, 0, 0.93), DARK, { ry: a, y: 0.15 })]));
  const cross = (x, y, z) => [box(0.014, 0.15, 0.014, GOLD, x, y, z), box(0.07, 0.014, 0.014, GOLD, x, y + 0.08, z)];
  const tower = (x, z, r, h, colors, twist) => {
    const top = 0.4 + h;
    return [
      cyl(r, r, h, BRICK, x, 0.4, z, 8), cyl(r * 1.12, r * 1.12, 0.05, WHITE, x, 0.4 + h * 0.55, z, 8), cyl(r * 1.14, r * 1.14, 0.06, WHITE, x, top, z, 8),
      ...arc(8, (a) => [put(new THREE.BoxGeometry(r * 0.3, h * 0.25, 0.012).translate(0, 0, r * 0.94), WHITE, { ry: a + Math.PI / 8, x, y: 0.4 + h * 0.8, z })]),
      cyl(r * 0.72, r * 0.8, 0.1, WHITE, x, top + 0.06, z, 8), stripedOnion(r * 1.28, r * 3, colors, x, top + 0.14, z, twist), ...cross(x, top + 0.1 + r * 3, z),
    ];
  };
  const big = [[[0xd8433b, 0xf3ead8], 3], [[0x3f8f5a, 0xf0c244], 0], [[0x2f6fae, 0xf3ead8], -3], [[0x3f8f5a, 0xd8433b], 4]];
  big.forEach(([c, t], k) => { const a = (k * Math.PI) / 2 + Math.PI / 4; out.push(...tower(Math.cos(a) * 0.68, Math.sin(a) * 0.68, 0.18, 0.72, c, t)); });
  const small = [[[0xf0c244, 0x2f6fae], 2], [[0xf0c244, 0x3f8f5a], -4], [[0xd8433b, 0x3f8f5a], 0], [[0x2f6fae, 0x7cc0dd], 4]];
  small.forEach(([c, t], k) => { const a = (k * Math.PI) / 2; out.push(...tower(Math.cos(a) * 0.68, Math.sin(a) * 0.68, 0.14, 0.42, c, t)); });
  // Tour centrale à flèche.
  out.push(
    cyl(0.28, 0.3, 1.0, BRICK, 0, 0.4, 0, 8), cyl(0.33, 0.33, 0.06, WHITE, 0, 1.4, 0, 8),
    ...arc(8, (a) => [put(new THREE.BoxGeometry(0.09, 0.22, 0.012).translate(0, 0, 0.272), WHITE, { ry: a + Math.PI / 8, y: 1.25 })]),
    cyl(0.1, 0.3, 0.85, 0xc65a3c, 0, 1.46, 0, 8), ...[0.2, 0.45].map((t) => cyl(0.3 - 0.2 * (t + 0.04) + 0.012, 0.3 - 0.2 * t + 0.012, 0.035, WHITE, 0, 1.46 + t * 0.85, 0, 8)),
    cyl(0.09, 0.09, 0.12, WHITE, 0, 2.31, 0, 8), onion(0.15, 0.36, GOLD, 0, 2.41, 0), ...cross(0, 2.74, 0),
  );
  return out;
}

/** Agra : le Taj Mahal et son bassin. */
function taj() {
  const S = 0xf7f3ea;
  const T = 0xe3dccd;
  const Z = -0.45;
  const chattri = (x, y, z, r) => [...arc(6, (a) => [cyl(r * 0.1, r * 0.1, r * 1.1, S, x + Math.cos(a) * r * 0.8, y, z + Math.sin(a) * r * 0.8, 4)]), cyl(r, r, r * 0.15, T, x, y + r * 1.1, z, 10), onion(r * 0.9, r * 1.5, S, x, y + r * 1.25, z, 12)];
  const body = new THREE.Shape([[-0.62, -0.42], [-0.42, -0.62], [0.42, -0.62], [0.62, -0.42], [0.62, 0.42], [0.42, 0.62], [-0.42, 0.62], [-0.62, 0.42]].map(([a, b]) => new THREE.Vector2(a, b)));
  const out = [
    box(2.5, SKIRT + 0.04, 3.4, LAWN, 0, -SKIRT), box(2.2, 0.16, 2.0, T, 0, 0.02, Z),
    put(new THREE.ExtrudeGeometry(body, { depth: 0.72, bevelEnabled: false }), S, { rx: -Math.PI / 2, y: 0.18, z: Z }),
    cyl(0.36, 0.36, 0.2, S, 0, 0.9, Z, 18), cyl(0.38, 0.38, 0.03, T, 0, 1.08, Z, 18), onion(0.44, 0.85, S, 0, 1.1, Z, 22), cyl(0.004, 0.012, 0.2, GOLD, 0, 1.93, Z, 5),
    ...fourCorners((i, j) => chattri(i * 0.4, 0.9, Z + j * 0.4, 0.13)),
    ...fourCorners((i, j) => [cyl(0.06, 0.08, 1.3, S, i * 0.98, 0.18, Z + j * 0.88, 10), ...[0.4, 0.82, 1.24].map((y) => cyl(0.1, 0.08, 0.04, T, i * 0.98, 0.18 + y, Z + j * 0.88, 10)), ...chattri(i * 0.98, 1.47, Z + j * 0.88, 0.075)]),
    // Bassin et cyprès.
    box(0.3, 0.02, 1.1, 0x4fa3c0, 0, 0.035, 1.12), ...mirror((s) => [box(0.1, 0.025, 1.14, PAVING, s * 0.2, 0.03, 1.12), ...[0.68, 0.95, 1.22, 1.49].map((z) => cyl(0, 0.06, 0.26, 0x2f5e34, s * 0.36, 0.03, z, 6))]),
  ];
  // Grandes niches en ogive sur les quatre faces.
  const niche = (w, h) => new THREE.ShapeGeometry(new THREE.Shape([[-w, 0], [w, 0], [w, h * 0.62], [w * 0.6, h * 0.86], [0, h], [-w * 0.6, h * 0.86], [-w, h * 0.62]].map(([a, b]) => new THREE.Vector2(a, b))));
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    out.push(put(new THREE.BoxGeometry(0.46, 0.8, 0.04).translate(0, 0.4, 0.62), S, { ry, y: 0.18, z: Z }), put(niche(0.15, 0.58).translate(0, 0.04, 0.645), 0x9aa3a8, { ry, y: 0.18, z: Z }), put(niche(0.07, 0.32).translate(0, 0.04, 0.65), DARK, { ry, y: 0.18, z: Z }));
    for (const x of [-0.32, 0.32]) for (const y of [0.05, 0.38]) out.push(put(niche(0.055, 0.25).translate(x, y, 0.625), 0x9aa3a8, { ry, y: 0.18, z: Z }));
  }
  return out;
}

/** Berlin : la porte de Brandebourg. */
function brandenburg() {
  const S = 0xd8c6a0;
  const T = 0xc4b087;
  const BRONZE = 0x5fa08c;
  const out = [plinth(2.9, 1.4, PAVING), box(2.3, 0.05, 0.8, T, 0, 0.03)];
  for (let k = 0; k < 6; k++) {
    const x = -0.88 + k * 0.352;
    out.push(...mirror((s) => [cyl(0.07, 0.085, 0.94, S, x, 0.11, s * 0.27, 12), box(0.2, 0.05, 0.2, T, x, 0.07, s * 0.27), box(0.2, 0.05, 0.2, T, x, 1.05, s * 0.27)]), box(0.06, 0.98, 0.42, S, x, 0.08));
  }
  out.push(box(2.05, 0.14, 0.76, S, 0, 1.1), box(2.15, 0.04, 0.86, T, 0, 1.24), box(1.7, 0.2, 0.66, S, 0, 1.28), box(1.78, 0.035, 0.72, T, 0, 1.48), box(0.7, 0.1, 0.5, S, 0, 1.51));
  out.push(...Array.from({ length: 11 }, (_, k) => box(0.06, 0.1, 0.01, T, -0.9 + k * 0.18, 1.12, 0.384)));
  // Quadrige : quatre chevaux, un char, une Victoire.
  for (const x of [-0.21, -0.07, 0.07, 0.21]) out.push(
    box(0.065, 0.09, 0.2, BRONZE, x, 1.72, 0.12), bar(V(x, 1.78, 0.2), V(x, 1.92, 0.27), 0.035, BRONZE, 0.024, 5), box(0.04, 0.045, 0.1, BRONZE, x, 1.9, 0.3),
    ...mirror((s) => [box(0.016, 0.12, 0.02, BRONZE, x + s * 0.02, 1.61, 0.05), box(0.016, 0.12, 0.02, BRONZE, x + s * 0.02, 1.61, 0.2)]),
  );
  out.push(box(0.2, 0.14, 0.14, BRONZE, 0, 1.66, -0.12), ...mirror((s) => [put(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 10), BRONZE, { rz: Math.PI / 2, x: s * 0.12, y: 1.68, z: -0.12 }), put(profile([[0, 0], [s * 0.2, 0.16], [s * 0.05, -0.08]], 0.015), BRONZE, { y: 1.96, z: -0.16 })]),
    robe(0.06, 0.045, 0.26, BRONZE, 0, 1.76, -0.12, 5), ball(0.038, BRONZE, 0, 2.06, -0.12, { n: 7 }), cyl(0.007, 0.007, 0.42, BRONZE, 0.09, 1.8, -0.04, 4), ball(0.035, GOLD, 0.09, 2.24, -0.04, { n: 7 }));
  // Pavillons latéraux.
  out.push(...mirror((s) => [box(0.36, 0.5, 0.7, S, s * 1.2, 0.03), box(0.42, 0.04, 0.78, T, s * 1.2, 0.53), put(profile([[-0.2, 0], [0.2, 0], [0, 0.12]], 0.74), T, { x: s * 1.2, y: 0.57 }), ...[-0.1, 0.1].map((x) => cyl(0.03, 0.035, 0.46, MARBLE, s * 1.2 + x, 0.06, 0.38, 8))]));
  return out;
}

/** Barcelone : la Sagrada Família. */
function sagrada() {
  const S = 0xcfae7c;
  const T = 0xb8966a;
  const spire = (x, z, r, h, tip) => [
    lathe([[r, 0], [r, h * 0.35], [r * 0.9, h * 0.6], [r * 0.62, h * 0.82], [r * 0.25, h * 0.97], [0, h]], S, x, 0.04, z, 10),
    ...[0.42, 0.52, 0.62, 0.72].flatMap((t) => arc(5, (a) => [put(new THREE.BoxGeometry(r * 0.28, h * 0.06, 0.02).translate(0, 0, r * (t < 0.6 ? 0.93 : 0.8)), 0x5f4b36, { ry: a, x, y: 0.04 + h * t, z })])),
    cyl(0.012, 0.012, 0.1, T, x, h, z, 5), ball(r * 0.36, tip, x, 0.12 + h, z, { n: 7 }), box(0.018, 0.12, 0.018, MARBLE, x, 0.14 + h, z), box(0.07, 0.018, 0.018, MARBLE, x, 0.19 + h, z),
  ];
  const portal = (x, w, h) => [put(profile([[-w, 0], [w, 0], [w * 0.75, h * 0.55], [0, h], [-w * 0.75, h * 0.55]], 0.14), T, { x, y: 0.04, z: 0.98 }), put(profile([[-w * 0.6, 0], [w * 0.6, 0], [w * 0.45, h * 0.45], [0, h * 0.75], [-w * 0.45, h * 0.45]], 0.02), DARK, { x, y: 0.04, z: 1.055 })];
  const out = [
    plinth(1.9, 2.8, PAVING), box(0.8, 0.85, 1.9, S, 0, 0.03, -0.05), gable(0.84, 0.3, 1.92, T, 0, 0.88, -0.05), box(1.4, 0.75, 0.5, S, 0, 0.03, -0.35),
    put(profile([[-0.27, 0], [0.27, 0], [0, 0.24]], 1.42), T, { ry: Math.PI / 2, y: 0.78, z: -0.35 }), cyl(0.4, 0.42, 0.75, S, 0, 0.03, -1.0, 12), cyl(0, 0.42, 0.35, T, 0, 0.78, -1.0, 12),
    // Quatre clochers de façade, puis la tour centrale et ses voisines.
    ...spire(-0.52, 0.82, 0.14, 2.0, 0xd8433b), ...spire(-0.18, 0.86, 0.15, 2.35, 0xf0c244), ...spire(0.18, 0.86, 0.15, 2.35, 0xf0c244), ...spire(0.52, 0.82, 0.14, 2.0, 0xd8433b),
    ...spire(0, -0.35, 0.27, 3.0, 0xdfe7ea), ...fourCorners((i, j) => spire(i * 0.36, -0.35 + j * 0.32, 0.13, 2.1, 0xf0c244)),
    ...portal(-0.42, 0.2, 0.7), ...portal(0.42, 0.2, 0.7), ...portal(0, 0.27, 1.0),
    ...mirror((s) => [0.35, 0.05, -0.75].flatMap((z) => [box(0.02, 0.45, 0.14, DARK, s * 0.401, 0.25, z), box(0.12, 0.95, 0.06, T, s * 0.44, 0.03, z + 0.15), cyl(0, 0.05, 0.16, T, s * 0.44, 0.98, z + 0.15, 5)])),
    ...mirror((s) => [...tree(s * 0.8, 1.2), ...tree(s * 0.8, 0.35), ...tree(s * 0.8, -1.1)]),
  ];
  return out;
}

const MILL_AXIS = [0, 1.62, 0.42];

/** Amsterdam : moulin, champs de tulipes et canal. Les ailes tournent. */
function windmill() {
  const out = [
    box(2.7, SKIRT + 0.04, 2.5, 0x7fae52, 0, -SKIRT), cyl(0.44, 0.5, 0.42, 0x9c5038, 0, 0.02, -0.1, 8, Math.PI / 8), cyl(0.66, 0.66, 0.04, 0x8a6a48, 0, 0.44, -0.1, 16),
    ...arc(16, (a) => [box(0.014, 0.1, 0.014, MARBLE, Math.cos(a) * 0.63, 0.48, -0.1 + Math.sin(a) * 0.63)]), put(new THREE.TorusGeometry(0.63, 0.01, 4, 16), MARBLE, { rx: Math.PI / 2, y: 0.58, z: -0.1 }),
    cyl(0.26, 0.42, 1.0, 0x7a5f45, 0, 0.46, -0.1, 8, Math.PI / 8), cyl(0.29, 0.29, 0.05, MARBLE, 0, 1.45, -0.1, 12),
    lathe([[0.29, 0], [0.27, 0.13], [0.17, 0.26], [0, 0.32]], 0x4a5a45, 0, 1.5, -0.1, 12), put(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), 0x4d3a2a, { rx: Math.PI / 2, y: MILL_AXIS[1], z: 0.16 }),
    box(0.16, 0.26, 0.03, 0x2f6b4a, 0, 0.04, 0.35), ...mirror((s) => [box(0.09, 0.11, 0.02, MARBLE, 0, s > 0 ? 0.75 : 1.12, s > 0 ? 0.24 : 0.19)]),
    box(2.7, 0.012, 0.26, 0x4f93b8, 0, 0.036, -0.95),
  ];
  const colors = [0xe2403a, 0xf5c93a, 0xe86fa4, 0xf4f0ea, 0x8a4fb0];
  mirror((s) => colors.forEach((hex, r) => {
    const x = s * (0.72 + (r % 5) * 0.135);
    out.push(box(0.09, 0.05, 0.95, 0x4f8a3a, x, 0.03, 0.62), box(0.075, 0.045, 0.95, hex, x, 0.08, 0.62));
  }));
  // Maisons à pignon le long du canal.
  [[-1.05, 0xa8473a], [-0.78, 0x3f5d73], [0.82, 0xd9a94f], [1.09, 0x6b3f36]].forEach(([x, hex]) => out.push(box(0.24, 0.5, 0.3, hex, x, 0.02, -0.6), gable(0.26, 0.17, 0.31, hex, x, 0.52, -0.6), box(0.1, 0.05, 0.31, MARBLE, x, 0.65, -0.6), ...[0.12, 0.33].flatMap((y) => [-0.055, 0.055].map((o) => box(0.055, 0.1, 0.32, MARBLE, x + o, y, -0.6)))));
  return out;
}
function millSails() {
  const out = [put(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), 0x4d3a2a, { rx: Math.PI / 2 })];
  for (let s = 0; s < 4; s++) {
    const rz = (s * Math.PI) / 2;
    const add = (w, h, x, y, hex) => out.push(put(new THREE.BoxGeometry(w, h, 0.014).translate(x, y, 0.03), hex, { rz }));
    add(0.035, 0.98, 0, 0.49, 0x4d3a2a);
    add(0.17, 0.74, 0.095, 0.6, 0xf3ecd9);
    for (let k = 0; k < 6; k++) out.push(put(new THREE.BoxGeometry(0.19, 0.014, 0.024).translate(0.09, 0.24 + k * 0.145, 0.03), 0x7a5a3a, { rz }));
  }
  return out;
}

/** Dubaï : la Burj Khalifa, trois ailes qui montent en spirale. */
function burj() {
  const S = 0xc3d2dc;
  const G = 0x7f9cb0;
  const out = [roundPlinth(1.2, 0xdac7a0), cyl(1.0, 1.0, 0.02, 0x4fa9c4, 0, 0.035, 0, 24), cyl(0.72, 0.76, 0.06, PAVING, 0, 0.03, 0, 24)];
  const tops = [[1.0, 1.9, 2.8], [1.3, 2.2, 3.1], [1.6, 2.5, 3.4]];
  tops.forEach((hs, w) => {
    const a = (w * Math.PI * 2) / 3 + Math.PI / 2;
    hs.forEach((h, k) => {
      const d = 0.44 - k * 0.14;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      out.push(cyl(0.13 - k * 0.01, 0.14 - k * 0.01, h, k % 2 ? 0xb2c5d1 : S, x, 0.06, z, 10), cyl(0.14 - k * 0.01, 0.14 - k * 0.01, 0.03, G, x, h + 0.05, z, 10));
      for (let y = 0.35; y < h - 0.1; y += 0.3) out.push(cyl(0.145 - k * 0.01, 0.145 - k * 0.01, 0.035, G, x, y, z, 10));
    });
  });
  out.push(cyl(0.15, 0.17, 3.7, S, 0, 0.06, 0, 12), cyl(0.09, 0.12, 0.6, 0xb2c5d1, 0, 3.76, 0, 10), cyl(0.05, 0.07, 0.5, S, 0, 4.36, 0, 8), cyl(0.004, 0.03, 0.9, 0xdfe8ee, 0, 4.86, 0, 6));
  out.push(...arc(8, (a) => [cyl(0.014, 0.022, 0.26, 0x8a6a48, Math.cos(a) * 1.08, 0.02, Math.sin(a) * 1.08, 5), cyl(0, 0.13, 0.06, 0x4f9a3a, Math.cos(a) * 1.08, 0.26, Math.sin(a) * 1.08, 7)]));
  return out;
}

/** Bruxelles : l'Atomium. */
function atomium() {
  const S = 0xd3dbe2;
  const TUBE = 0xa4afb8;
  // Cube posé sur un sommet : on aligne sa grande diagonale sur la verticale.
  const q = new THREE.Quaternion().setFromUnitVectors(V(1, 1, 1).normalize(), _up);
  const a = 0.78;
  const c = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => V(k & 1 ? a : -a, k & 2 ? a : -a, k & 4 ? a : -a).applyQuaternion(q).add(V(0, 1.72, 0)));
  const mid = V(0, 1.72, 0);
  const out = [roundPlinth(1.5, LAWN), cyl(0.62, 0.62, 0.05, PAVING, 0, 0.02, 0, 24), cyl(0.42, 0.42, 0.16, S, 0, 0.05, 0, 20)];
  const node = (p) => [ball(0.27, S, p.x, p.y, p.z, { n: 16 }), put(new THREE.CylinderGeometry(0.274, 0.274, 0.03, 16), 0x5b6872, { x: p.x, y: p.y, z: p.z })];
  c.forEach((p, i) => {
    out.push(...node(p), bar(mid, p, 0.05, TUBE, 0.05, 7));
    for (const b of [1, 2, 4]) if (!(i & b)) out.push(bar(p, c[i | b], 0.05, TUBE, 0.05, 7));
  });
  out.push(...node(mid));
  // Béquilles sous les trois sphères basses.
  [...c].sort((p, r) => p.y - r.y).slice(1, 4).forEach((p) => out.push(...mirror((s) => {
    const t = V(-p.z, 0, p.x).normalize().multiplyScalar(s * 0.16);
    return [bar(p, V(p.x * 1.02 + t.x, 0.03, p.z * 1.02 + t.z), 0.03, TUBE, 0.03, 5)];
  })));
  return out;
}

/** San Francisco : un morceau du Golden Gate. */
function goldenGate() {
  const RED = 0xc8452e;
  const L = 1.75;
  const deck = 0.52;
  const out = [box(2 * L + 0.2, SKIRT + 0.04, 1.3, 0x3f86ab, 0, -SKIRT), ...mirror((s) => [box(0.4, 0.42, 1.3, 0x7f9a55, s * (L - 0.1), 0.02), box(0.3, 0.1, 0.5, 0xa39a8a, s * (L - 0.08), 0.42)])];
  out.push(box(2 * L + 0.2, 0.035, 0.3, 0x5c5f63, 0, deck), ...mirror((s) => [box(2 * L + 0.2, 0.07, 0.025, RED, 0, deck - 0.02, s * 0.16)]));
  const X = 0.85;
  mirror((s) => {
    out.push(cyl(0.26, 0.3, 0.12, 0xb8b2a6, s * X, 0.02, 0, 14));
    mirror((j) => (out.push(box(0.12, 1.0, 0.09, RED, s * X, 0.1, j * 0.2), box(0.095, 0.85, 0.07, RED, s * X, 1.05, j * 0.2)), []));
    for (const [y, h] of [[0.36, 0.08], [0.95, 0.12], [1.35, 0.1], [1.72, 0.12]]) out.push(box(0.08, h, 0.4, RED, s * X, y));
    return [];
  });
  // Câbles et suspentes.
  const cable = (x) => (Math.abs(x) < X ? 0.68 + 1.2 * (x / X) ** 2 : 1.88 - ((Math.abs(x) - X) / (L - X)) * 1.33);
  mirror((j) => {
    const n = 28;
    for (let k = 0; k < n; k++) {
      const x0 = -L + (k / n) * 2 * L;
      const x1 = -L + ((k + 1) / n) * 2 * L;
      out.push(bar(V(x0, cable(x0), j * 0.17), V(x1, cable(x1), j * 0.17), 0.016, RED));
      if (k && cable(x0) - deck > 0.08) out.push(bar(V(x0, deck, j * 0.17), V(x0, cable(x0), j * 0.17), 0.005, RED, 0.005, 3));
    }
    return [];
  });
  out.push(...[[-0.4, 0.07, 0xd8433b], [0.35, -0.07, 0xf0c244], [1.2, 0.07, 0xf4f4f0], [-1.25, -0.07, 0x2f62b5]].map(([x, z, hex]) => box(0.1, 0.045, 0.05, hex, x, deck + 0.035, z)));
  out.push(put(profile([[-0.12, 0.05], [0.12, 0.05], [0.16, 0.1], [-0.15, 0.1]], 0.09), MARBLE, { z: 0.45, x: 0.2 }), put(profile([[0, 0.1], [0.12, 0.12], [0, 0.4]], 0.01), 0xffffff, { z: 0.45, x: 0.2 }));
  return out;
}

/** Mexico : pyramide de Kukulcán. */
function kukulcan() {
  const S = 0xcabf9f;
  const T = 0xb5a985;
  const N = 9;
  const W = 2.1;
  const H = 1.15;
  const out = [plinth(2.7, 2.7, LAWN)];
  for (let k = 0; k < N; k++) {
    const w = W - (k * (W - 0.72)) / (N - 1);
    out.push(frustum(w, w - 0.06, H / N, k % 2 ? T : S, 0, 0.03 + (k * H) / N));
  }
  const run = (W - 0.72) / 2;
  for (let s = 0; s < 4; s++) {
    const ry = (s * Math.PI) / 2;
    const steps = 18;
    for (let k = 0; k < steps; k++) out.push(put(new THREE.BoxGeometry(0.4, ((k + 1) * H) / steps, run / steps + 0.005).translate(0, ((k + 1) * H) / steps / 2, W / 2 + 0.12 - ((k + 0.5) * (run + 0.1)) / steps), 0xd9cfb2, { ry, y: 0.03 }));
    for (const x of [-0.23, 0.23]) out.push(put(profile([[-W / 2 - 0.14, 0], [-W / 2 + run - 0.02, 0], [-W / 2 + run - 0.02, H + 0.02], [-W / 2 - 0.14, 0.06]], 0.06), S, { ry: ry + Math.PI / 2, y: 0.03 }).translate(s % 2 ? 0 : x, 0, s % 2 ? x : 0));
  }
  out.push(box(0.52, 0.3, 0.46, S, 0, H + 0.03), box(0.58, 0.05, 0.52, T, 0, H + 0.33), box(0.44, 0.07, 0.4, S, 0, H + 0.38), ...[-0.13, 0, 0.13].map((x) => box(0.08, 0.2, 0.01, DARK, x, H + 0.03, 0.232)), box(0.01, 0.2, 0.12, DARK, 0.262, H + 0.03), box(0.01, 0.2, 0.12, DARK, -0.262, H + 0.03));
  // Têtes de serpent au pied de l'escalier.
  out.push(...mirror((s) => [box(0.09, 0.1, 0.2, T, s * 0.23, 0.03, W / 2 + 0.2), box(0.07, 0.03, 0.08, 0xb5483a, s * 0.23, 0.05, W / 2 + 0.29)]), ...fourCorners((i, j) => tree(i * 1.2, j * 1.2, 1.2)));
  return out;
}

/** Île de Pâques : une rangée de moaïs. */
function moai() {
  const S = 0x8d8a80;
  const T = 0x79766c;
  const one = (x, s, hat) => {
    const o = (w, h, d, hex, dx, y, dz) => box(w * s, h * s, d * s, hex, x + dx * s, 0.24 + y * s, dz * s);
    return [
      put(new THREE.CylinderGeometry(0.2, 0.25, 0.62, 8), S, { sx: s, sy: s, sz: 0.7 * s, x, y: 0.24 + 0.31 * s }),
      ...mirror((i) => [o(0.06, 0.45, 0.12, T, i * 0.235, 0.1, 0.03), o(0.035, 0.3, 0.08, T, i * 0.165, 0.82, 0)]),
      put(new THREE.BoxGeometry(0.28, 0.62, 0.26), S, { rx: -0.06, sx: s, sy: s, sz: s, x, y: 0.24 + 0.9 * s, z: 0.02 * s }),
      o(0.31, 0.08, 0.1, S, 0, 1.05, 0.13), o(0.075, 0.27, 0.1, S, 0, 0.8, 0.165), o(0.11, 0.05, 0.1, T, 0, 0.79, 0.165), o(0.17, 0.035, 0.05, T, 0, 0.7, 0.14), o(0.24, 0.07, 0.08, S, 0, 0.59, 0.13),
      ...mirror((i) => [o(0.08, 0.06, 0.02, 0x3a3833, i * 0.085, 0.985, 0.135)]),
      ...(hat ? [put(new THREE.CylinderGeometry(0.17, 0.19, 0.17, 10), 0x9c4a35, { sx: s, sy: s, sz: s, x, y: 0.24 + 1.28 * s })] : []),
    ];
  };
  return [box(3.0, SKIRT + 0.04, 1.5, 0x86a552, 0, -SKIRT), box(2.7, 0.2, 0.66, 0x6e6a60, 0, 0.04), ...one(-1.05, 0.9, false), ...one(-0.52, 1.05, true), ...one(0.02, 1.2, true), ...one(0.56, 1, false), ...one(1.06, 0.88, true),
    ...[[-1.2, 0.5], [-0.3, 0.6], [0.7, 0.55], [1.25, 0.48]].map(([x, z]) => put(new THREE.IcosahedronGeometry(0.07, 0), 0x6e6a60, { x, y: 0.06, z }))];
}

/** Pékin : le temple du Ciel. */
function heaven() {
  const BLUE = 0x2d4f9e;
  const RED = 0xb03a2c;
  const out = [cyl(1.4, 1.4, SKIRT + 0.04, PAVING, 0, -SKIRT, 0, 28)];
  [1.25, 1.03, 0.81].forEach((r, k) => {
    const y = 0.03 + k * 0.15;
    out.push(cyl(r, r + 0.02, 0.15, k % 2 ? 0xe4ded0 : MARBLE, 0, y, 0, 28), ...arc(28, (a) => (Math.abs(Math.sin(a * 2)) < 0.25 ? [] : [box(0.025, 0.08, 0.025, MARBLE, Math.cos(a) * (r - 0.03), y + 0.15, Math.sin(a) * (r - 0.03))])));
    for (let s = 0; s < 4; s++) for (let i = 0; i < 4; i++) out.push(put(new THREE.BoxGeometry(0.34, 0.036 * (i + 1), 0.04).translate(0, 0.018 * (i + 1), r + 0.14 - i * 0.04), MARBLE, { ry: (s * Math.PI) / 2, y }));
  });
  const roof = (r0, r1, h, y) => [lathe([[r0, 0], [r0 * 0.985, 0.035], [r0 * 0.8, h * 0.28], [r1 * 1.15, h * 0.68], [r1, h]], BLUE, 0, y, 0, 24), cyl(r0 * 0.9, r0 * 0.99, 0.03, GOLD, 0, y - 0.025, 0, 24)];
  out.push(
    cyl(0.55, 0.55, 0.42, RED, 0, 0.48, 0, 20), ...arc(12, (a) => [cyl(0.025, 0.025, 0.42, 0xd4553f, Math.cos(a) * 0.62, 0.48, Math.sin(a) * 0.62, 6), put(new THREE.BoxGeometry(0.17, 0.3, 0.012).translate(0, 0, 0.55), 0x3f7a5a, { ry: a + Math.PI / 12, y: 0.68 })]),
    cyl(0.6, 0.57, 0.08, 0x3f7a5a, 0, 0.88, 0, 20), ...roof(0.84, 0.5, 0.24, 0.97), cyl(0.47, 0.47, 0.14, 0x3f7a5a, 0, 1.19, 0, 20), ...roof(0.68, 0.38, 0.22, 1.34),
    cyl(0.36, 0.36, 0.14, RED, 0, 1.54, 0, 20), ...roof(0.54, 0.05, 0.5, 1.69), cyl(0.05, 0.06, 0.05, GOLD, 0, 2.18, 0, 10), ball(0.075, GOLD, 0, 2.29, 0, { n: 10 }),
  );
  return out;
}

/**
 * Catalogue. `names` : noms de ville reconnus (minuscules, sans accents ni tirets, voir landmarks.js) ;
 * `coast` : préfère le bord de mer ; `spinner`, `breath` : éléments animés.
 */
export const MONUMENTS = [
  { id: 'eiffel', title: 'Tour Eiffel', names: ['paris'], build: eiffel },
  { id: 'liberty', title: 'Statue de la Liberté', names: ['new york', 'new york city', 'nyc', 'manhattan'], build: liberty, coast: true },
  { id: 'opera', title: 'Opéra de Sydney', names: ['sydney', 'sidney'], build: opera, coast: true },
  { id: 'godzilla', title: 'Godzilla', names: ['tokyo', 'tokio'], build: godzilla, breath: { from: [0, 2.4, 0.78], pitch: 0.38 } },
  { id: 'bigben', title: 'Big Ben', names: ['londres', 'london'], build: bigBen },
  { id: 'colosseum', title: 'Colisée', names: ['rome', 'roma'], build: colosseum },
  { id: 'pisa', title: 'Tour de Pise', names: ['pise', 'pisa'], build: pisa },
  { id: 'pyramids', title: 'Pyramides et Sphinx', names: ['le caire', 'caire', 'cairo', 'gizeh', 'giza', 'guizeh'], build: pyramids },
  { id: 'parthenon', title: 'Parthénon', names: ['athenes', 'athens', 'athina'], build: parthenon },
  { id: 'redeemer', title: 'Christ rédempteur', names: ['rio', 'rio de janeiro'], build: redeemer },
  { id: 'basil', title: 'Cathédrale Saint-Basile', names: ['moscou', 'moscow', 'moskva'], build: basil },
  { id: 'taj', title: 'Taj Mahal', names: ['agra', 'taj mahal', 'delhi', 'new delhi'], build: taj },
  { id: 'brandenburg', title: 'Porte de Brandebourg', names: ['berlin'], build: brandenburg },
  { id: 'sagrada', title: 'Sagrada Família', names: ['barcelone', 'barcelona'], build: sagrada },
  { id: 'windmill', title: 'Moulin et tulipes', names: ['amsterdam'], build: windmill, spinner: { build: millSails, at: MILL_AXIS, speed: 0.9 } },
  { id: 'burj', title: 'Burj Khalifa', names: ['dubai', 'doubai'], build: burj },
  { id: 'atomium', title: 'Atomium', names: ['bruxelles', 'brussels', 'brussel'], build: atomium },
  { id: 'goldengate', title: 'Golden Gate', names: ['san francisco', 'frisco'], build: goldenGate, coast: true },
  { id: 'kukulcan', title: 'Pyramide maya', names: ['mexico', 'chichen itza', 'cancun'], build: kukulcan },
  { id: 'moai', title: 'Moaïs', names: ['ile de paques', 'paques', 'rapa nui', 'hanga roa', 'easter island'], build: moai, coast: true },
  { id: 'heaven', title: 'Temple du Ciel', names: ['pekin', 'beijing'], build: heaven },
];

const cache = new Map();

/** Géométries d'un monument, construites à la première demande : { body, spinner, radius, height }. */
export function monumentModel(def) {
  if (!cache.has(def.id)) {
    const body = mergeGeometries(def.build());
    body.computeBoundingBox();
    const { min, max } = body.boundingBox;
    cache.set(def.id, {
      body,
      spinner: def.spinner ? mergeGeometries(def.spinner.build()) : null,
      halfX: Math.max(-min.x, max.x),
      halfZ: Math.max(-min.z, max.z),
      height: max.y,
    });
  }
  return cache.get(def.id);
}
