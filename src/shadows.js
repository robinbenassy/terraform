import * as THREE from 'three';

/**
 * Ombres du soleil (ou de la lune) : la carte d'ombres suit la caméra. De loin elle couvre toute la
 * zone ; de près elle se resserre sur l'endroit regardé, pour garder des ombres nettes au lieu de
 * longues rayures quand le soleil est bas.
 */

const FULL = 260; // demi-côté (unités) couvrant toute la zone éditable
const MIN = 10;
const REACH = 2.5; // demi-côté couvert, par unité de distance entre la caméra et le sol regardé
const LIGHT_DISTANCE = 450;
// Marges anti-artefacts pour la carte entière ; elles rétrécissent avec elle, sinon les ombres se
// décolleraient des maisons et des voitures.
const BIAS = -0.0005;
const NORMAL_BIAS = 0.3;

// Fondu au bord de la carte d'ombres, pour ne pas voir de coupure nette au loin.
{
  const from = 'return mix( 1.0, shadow, shadowIntensity );';
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes(from)) {
    // Première occurrence : getShadow() de la variante PCF, celle du jeu.
    THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(
      from,
      `vec2 toEdge = abs( shadowCoord.xy * 2.0 - 1.0 );
      return mix( 1.0, shadow, shadowIntensity * ( 1.0 - smoothstep( 0.8, 1.0, max( toEdge.x, toEdge.y ) ) ) );`,
    );
  } else {
    console.warn("Fondu des ombres indisponible avec cette version de three.js");
  }
}

const _focus = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _look = new THREE.Matrix4();

export function setupShadows(sun) {
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { near: 10, far: 1200 });
}

/** À appeler à chaque image. `dir` : direction du soleil ; `target` : point visé par la caméra. */
export function updateShadows(sun, dir, camera, target, terrain) {
  _focus.set(target.x, Math.max(0, terrain.heightAt(target.x, target.z)), target.z);
  // Paliers de racine de 2 : la finesse des ombres ne varie pas à chaque petit mouvement.
  const wanted = Math.max(MIN, camera.position.distanceTo(_focus) * REACH);
  const half = Math.min(FULL, MIN * 2 ** (Math.ceil(Math.log2(wanted / MIN) * 2) / 2));
  if (half === FULL) _focus.set(0, 0, 0);

  // Calage sur la grille de la carte d'ombres : les bords ne grouillent pas quand la vue glisse.
  _look.lookAt(dir, _origin, sun.up);
  _right.setFromMatrixColumn(_look, 0);
  _up.setFromMatrixColumn(_look, 1);
  const texel = (2 * half) / sun.shadow.mapSize.x;
  for (const axis of [_right, _up]) {
    const d = _focus.dot(axis);
    _focus.addScaledVector(axis, Math.round(d / texel) * texel - d);
  }

  sun.target.position.copy(_focus);
  sun.target.updateMatrixWorld();
  sun.position.copy(_focus).addScaledVector(dir, LIGHT_DISTANCE);
  sun.shadow.bias = (BIAS * half) / FULL;
  sun.shadow.normalBias = (NORMAL_BIAS * half) / FULL;
  const cam = sun.shadow.camera;
  if (cam.right !== half) {
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half });
    cam.updateProjectionMatrix();
  }
}
