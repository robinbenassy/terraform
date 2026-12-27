import * as THREE from 'three';
import { MONUMENTS, monumentModel } from './monuments.js';

/**
 * Surprises : une ville qui porte le nom d'une ville célèbre reçoit son monument.
 * L'emplacement est choisi près du centre (terrain plat, hors routes), puis gardé avec le nom de la
 * ville (`entry.spot`, sauvegardé avec l'île) pour que le monument ne se promène pas quand on agrandit la ville.
 */

const byName = new Map(MONUMENTS.flatMap((def) => def.names.map((n) => [n, def])));

/** « Île-de-Pâques » → « ile de paques » ; un numéro final est ignoré (« Paris 2 »). */
const normalize = (name) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/ \d+$/, '');

export const monumentFor = (name) => byName.get(normalize(name)) ?? null;

const SEARCH = 14; // rayon de recherche autour du centre de la ville (unités)
const SEARCH_STEP = 0.7;
const BREATH_PERIOD = 11; // secondes entre deux souffles
const BREATH_LENGTH = 2.6;

// Matériau commun : `floodlight` éclaire le monument la nuit dans ses propres couleurs.
const floodlight = { value: 0 };
export const monumentMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, side: THREE.DoubleSide });
monumentMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.floodlight = floodlight;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float floodlight;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * floodlight * vec3( 1.0, 0.82, 0.58 );');
};

/** Faisceau bleu : cône ouvert selon +z, plus lumineux au cœur, qui s'éteint au bout. */
function breathMesh() {
  const group = new THREE.Group();
  for (const [r0, r1, hex, opacity] of [[0.05, 0.2, 0x3fa8ff, 0.45], [0.025, 0.09, 0xd8f6ff, 0.9]]) {
    const g = new THREE.CylinderGeometry(r1, r0, 1, 10, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    const { position } = g.attributes;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: position.count * 3 }, (_, k) => 1 - position.getZ((k / 3) | 0)), 3));
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: hex, vertexColors: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
  }
  group.visible = false;
  return group;
}

export class Landmarks {
  constructor(scene, terrain, towns, props) {
    Object.assign(this, { terrain, towns, props });
    this.group = new THREE.Group();
    scene.add(this.group);
    this.list = []; // [{ def, entry, x, y, z, scale, object, spinner, breath }]
    this.key = '';
    this.time = 0;
  }

  setLightsLevel(level) {
    floodlight.value = level * 0.55;
  }

  /** À appeler après towns.update() et la mise à jour des emprises (routes, ports). */
  sync() {
    const wanted = [];
    for (const town of this.towns.list) {
      const def = monumentFor(town.entry.name);
      if (!def) {
        delete town.entry.spot;
        continue;
      }
      const model = monumentModel(def);
      // Le monument grandit avec la ville.
      const scale = THREE.MathUtils.clamp(0.6 + 0.8 * Math.sqrt(town.area), 0.75, 1.5);
      const hx = model.halfX * scale;
      const hz = model.halfZ * scale;
      const kept = town.entry.spot;
      let spot = kept && this.towns.idAt(kept.x, kept.z) === town.id ? this.survey(kept.x, kept.z, hx, hz) : null;
      if (!spot || spot.bad) spot = this.findSpot(town, def, hx, hz);
      if (!spot) continue;
      town.entry.spot = { x: Math.round(spot.x * 100) / 100, z: Math.round(spot.z * 100) / 100 };
      wanted.push({ def, entry: town.entry, x: town.entry.spot.x, y: spot.top, z: town.entry.spot.z, scale, hx, hz });
    }

    const key = JSON.stringify(wanted.map((w) => [w.def.id, w.x, w.z, w.y, w.scale]));
    if (key === this.key) return;
    this.key = key;
    this.group.clear();
    this.list = wanted.map((w) => this.build(w));
    // Maisons et arbres laissent la place.
    this.props.clearings = wanted.map(({ x, z, hx, hz }) => ({ x, z, hx, hz }));
    this.props.markDirty();
  }

  /** Relevé sous l'emprise : altitude la plus haute, dénivelé, points sous l'eau ou occupés. */
  survey(x, z, hx, hz) {
    const t = this.terrain;
    let lo = Infinity;
    let top = -Infinity;
    let bad = 0;
    for (let i = -2; i <= 2; i++) {
      for (let j = -2; j <= 2; j++) {
        const px = x + (i / 2) * hx;
        const pz = z + (j / 2) * hz;
        if (!t.inside(px, pz)) return null;
        const h = t.heightAt(px, pz);
        lo = Math.min(lo, h);
        top = Math.max(top, h);
        if (h < 0.15 || this.props.blocked(t, px, pz)) bad++;
      }
    }
    return { x, z, top, spread: top - lo, bad };
  }

  findSpot(town, def, hx, hz) {
    let best = null;
    let bestScore = Infinity;
    for (let dz = -SEARCH; dz <= SEARCH; dz += SEARCH_STEP) {
      for (let dx = -SEARCH; dx <= SEARCH; dx += SEARCH_STEP) {
        const d = Math.hypot(dx, dz);
        const x = town.x + dx;
        const z = town.z + dz;
        if (d > SEARCH || this.towns.idAt(x, z) !== town.id) continue;
        const s = this.survey(x, z, hx, hz);
        if (!s) continue;
        let score = d * 0.3 + s.spread * 6 + s.bad * 20;
        if (def.coast && this.nearSea(x, z, Math.max(hx, hz) + 4)) score -= 5;
        if (score < bestScore) {
          bestScore = score;
          best = s;
        }
      }
    }
    return best;
  }

  nearSea(x, z, r) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      if (this.terrain.heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) < 0) return true;
    }
    return false;
  }

  build({ def, entry, x, y, z, scale }) {
    const model = monumentModel(def);
    const add = (geometry) => {
      const mesh = new THREE.Mesh(geometry, monumentMaterial);
      mesh.castShadow = true;
      return mesh;
    };
    const object = new THREE.Group();
    object.position.set(x, y, z);
    object.scale.setScalar(scale);
    object.add(add(model.body));
    let spinner = null;
    if (model.spinner) {
      spinner = add(model.spinner);
      spinner.position.set(...def.spinner.at);
      object.add(spinner);
    }
    let breath = null;
    if (def.breath) {
      breath = breathMesh();
      breath.position.set(...def.breath.from);
      breath.rotation.x = -def.breath.pitch; // vers le ciel : la ville a déjà assez souffert
      object.add(breath);
    }
    this.group.add(object);
    return { def, entry, x, y, z, scale, object, spinner, breath };
  }

  update(dt) {
    if (!this.list.length) return;
    this.time += dt;
    for (const { def, spinner, breath } of this.list) {
      if (spinner) spinner.rotation.z = -this.time * def.spinner.speed;
      if (!breath) continue;
      const t = this.time % BREATH_PERIOD;
      breath.visible = t < BREATH_LENGTH;
      if (!breath.visible) continue;
      // Jaillit, vacille, puis s'éteint en s'amincissant.
      const grow = Math.min(1, t / 0.35);
      const fade = Math.min(1, (BREATH_LENGTH - t) / 0.4);
      const width = fade * (1 + 0.15 * Math.sin(t * 40));
      breath.scale.set(width, width, 2.6 * grow);
    }
  }
}
