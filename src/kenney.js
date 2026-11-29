import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Modèles Kenney (CC0, www.kenney.nl), extraits dans public/models/ par scripts/import-kenney.mjs.
 *
 * Chaque modèle est fusionné en une seule géométrie (pour l'instanciation), orienté vers +x, centré
 * en x/z, posé sur y = 0 et mis à l'échelle. On en tire aussi ses couleurs dominantes, pour que le
 * modèle simplifié vu de loin ait la même teinte que le modèle détaillé.
 * Tout est chargé en arrière-plan : tant qu'un kit n'est pas prêt, le jeu garde ses propres modèles.
 */

const BASE = import.meta.env.BASE_URL + 'models/';
const loader = new GLTFLoader();
const kits = new Map();

/**
 * Charge un kit (fichiers .glb, ou .gltf avec `ext`). `rotate` : rotation (radians, autour de y) qui amène l'avant du modèle vers +x.
 * Résout { material, models: { nom: { geometry, size, color, wall, roof } } } (modèles manquants ignorés).
 */
export function loadKit(kit, names, { scale = 1, rotate = 0, ext = 'glb' } = {}) {
  const key = kit + ':' + names.join(',');
  if (!kits.has(key)) kits.set(key, load(kit, names, scale, rotate, ext));
  return kits.get(key);
}

async function load(kit, names, scale, rotate, ext) {
  let material = null;
  let pixels = null;
  const models = {};
  const results = await Promise.allSettled(names.map((n) => loader.loadAsync(`${BASE}${kit}/${n}.${ext}`)));
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') {
      console.warn(`Modèle ${kit}/${names[i]} indisponible`, r.reason);
      return;
    }
    const parts = [];
    r.value.scene.updateMatrixWorld(true);
    r.value.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (!material) {
        material = new THREE.MeshStandardMaterial({ map: o.material.map, roughness: 0.75, metalness: 0 });
        pixels = readPixels(o.material.map);
      }
      const g = new THREE.BufferGeometry();
      for (const a of ['position', 'normal', 'uv']) if (o.geometry.attributes[a]) g.setAttribute(a, o.geometry.attributes[a].clone());
      if (o.geometry.index) g.setIndex(o.geometry.index.clone());
      parts.push((g.index ? g.toNonIndexed() : g).applyMatrix4(o.matrixWorld));
    });
    if (!parts.length) return;
    const geometry = mergeGeometries(parts);
    geometry.rotateY(rotate);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    geometry.scale(scale, scale, scale);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    models[names[i]] = { name: names[i], geometry, size, ...dominantColors(geometry, pixels) };
  });
  if (!material) throw new Error(`Kit ${kit} indisponible`);
  return { material, models };
}

/**
 * Variante de couleurs d'un kit (autre texture sur les mêmes UV) : nouveau matériau et couleurs
 * dominantes recalculées pour chaque modèle. Résout { material, models }.
 */
export async function loadVariation(kit, base, texture) {
  const map = await new THREE.TextureLoader().loadAsync(`${BASE}${kit}/Textures/${texture}.png`);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = base.material.map.magFilter;
  map.minFilter = base.material.map.minFilter;
  const material = base.material.clone();
  material.map = map;
  const pixels = readPixels(map);
  const models = {};
  for (const [name, m] of Object.entries(base.models)) models[name] = { ...m, ...dominantColors(m.geometry, pixels) };
  return { material, models };
}

function readPixels(texture) {
  const img = texture?.image;
  if (!img) return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return { data: ctx.getImageData(0, 0, img.width, img.height).data, w: img.width, h: img.height };
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/**
 * Couleurs dominantes (pondérées par la surface) : `color` sur l'ensemble des faces assez claires
 * (carrosserie, coque), `wall` sur les faces verticales, `roof` sur les faces tournées vers le haut.
 */
function dominantColors(geometry, pixels) {
  const fallback = new THREE.Color(0xdddddd);
  if (!pixels || !geometry.attributes.uv) return { color: fallback, wall: fallback, roof: fallback };
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const hists = { color: new Map(), wall: new Map(), roof: new Map() };
  for (let t = 0; t < pos.count; t += 3) {
    _a.fromBufferAttribute(pos, t);
    _b.fromBufferAttribute(pos, t + 1).sub(_a);
    _c.fromBufferAttribute(pos, t + 2).sub(_a);
    const n = _b.cross(_c);
    const area = n.length();
    if (area < 1e-9) continue;
    const ny = n.y / area;
    const u = (uv.getX(t) + uv.getX(t + 1) + uv.getX(t + 2)) / 3;
    let v = (uv.getY(t) + uv.getY(t + 1) + uv.getY(t + 2)) / 3;
    v -= Math.floor(v); // texture non retournée (flipY = false) : v = 0 en haut de l'image
    const px = Math.min(pixels.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * pixels.w)));
    const py = Math.min(pixels.h - 1, Math.max(0, Math.floor(v * pixels.h)));
    const k = (py * pixels.w + px) * 4;
    const r = pixels.data[k], g = pixels.data[k + 1], b = pixels.data[k + 2];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5); // classes larges : les dégradés de la palette restent groupés
    const add = (h, weight = area) => {
      const e = h.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
      e.w += weight;
      e.r += r * weight;
      e.g += g * weight;
      e.b += b * weight;
      h.set(key, e);
    };
    // Couleur vue de loin (donc surtout de dessus) : ni le dessous, ni les pneus et vitres sombres.
    // Les teintes vives (la peinture) l'emportent sur les gris du châssis et des pare-chocs.
    const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    if (ny > -0.3 && r + g + b > 90) add(hists.color, area * (1 + 2 * Math.max(0, ny)) * (0.3 + sat));
    if (Math.abs(ny) < 0.3) add(hists.wall);
    // Toit : les pans inclinés (tuiles) l'emportent sur les surfaces plates (terrasses, planchers),
    // et les teintes vives sur le bois.
    else if (ny > 0.5) add(hists.roof, area * (ny < 0.95 ? 4 : 1) * (0.3 + sat));
  }
  const best = (h) => {
    let top = null;
    for (const e of h.values()) if (!top || e.w > top.w) top = e;
    return top ? new THREE.Color().setRGB(top.r / top.w / 255, top.g / top.w / 255, top.b / top.w / 255, THREE.SRGBColorSpace) : fallback;
  };
  return { color: best(hists.color), wall: best(hists.wall), roof: best(hists.roof) };
}
