import * as THREE from 'three';

/**
 * Niveaux de détail pour les objets instanciés (voitures, bateaux…).
 *
 * Chaque objet est dessiné soit par le modèle simplifié (loin), soit par un modèle détaillé (près de
 * la caméra). Les instances sont réparties à chaque image : on remplit les InstancedMesh « loin » et
 * « près » de façon compacte, sans changer le reste du code qui calcule les positions.
 */

/**
 * Matériau des modèles détaillés : la couleur d'instance (la peinture) ne s'applique qu'aux sommets
 * dont l'attribut `paint` vaut 1 ; vitres, pneus et phares gardent leur couleur.
 */
export function paintMaterial(params = {}) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15, ...params });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <color_pars_vertex>', '#include <color_pars_vertex>\nattribute float paint;')
      .replace(
        '#include <color_vertex>',
        `vColor = vec4( 1.0 );
        vColor.rgb *= color;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, paint );
        #endif`,
      );
  };
  material.customProgramCacheKey = () => 'paint';
  return material;
}

/** Ajoute l'attribut `paint` (1 = prend la couleur de l'instance, 0 = couleur propre). */
export function withPaint(geometry, value) {
  const n = geometry.attributes.position.count;
  geometry.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(n).fill(value), 1));
  return geometry;
}

const _m = new THREE.Matrix4();
const WHITE = new THREE.Color(1, 1, 1);

function instanced(scene, geometry, material, max) {
  const m = new THREE.InstancedMesh(geometry, material, max);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.instanceColor.setUsage(THREE.DynamicDrawUsage);
  m.count = 0;
  m.frustumCulled = false;
  m.castShadow = true;
  scene.add(m);
  return m;
}

export class LodInstances {
  /**
   * @param far       géométrie simplifiée (une seule pour toutes les variantes)
   * @param near      géométries détaillées, une par variante
   * @param distance  distance (unités) sous laquelle on passe au modèle détaillé
   * @param maxNear   nombre maximal d'instances détaillées par variante
   */
  constructor(scene, { far, farMaterial, near, nearMaterial, max, maxNear = 64, distance }) {
    this.scene = scene;
    this.far = instanced(scene, far, farMaterial, max);
    this.maxNear = maxNear;
    this.distance = distance;
    this.near = [];
    this.setNear(near, nearMaterial);
  }

  /**
   * Remplace les modèles détaillés. `tint` : la couleur de l'objet s'applique-t-elle au modèle
   * détaillé (non pour les modèles texturés, qui ont leurs propres couleurs) ?
   */
  setNear(geometries, material, { tint = true } = {}) {
    for (const m of this.near) {
      this.scene.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    this.near = geometries.map((g) => instanced(this.scene, g, material, this.maxNear));
    this.tint = tint;
  }

  begin() {
    this.far.count = 0;
    for (const m of this.near) m.count = 0;
  }

  /**
   * Place un objet. `item` porte sa couleur (`color`), sa variante (`variant`) et mémorise son
   * niveau courant (`near`) : une petite hystérésis évite le clignotement à la frontière.
   * `farScale` (Vector3, facultatif) étire le modèle simplifié aux dimensions du modèle détaillé.
   */
  add(item, matrix, distSq) {
    const d = this.distance * (item.near ? 1.15 : 1);
    item.near = distSq < d * d;
    let mesh = item.near ? this.near[item.variant % this.near.length] : this.far;
    if (mesh !== this.far && mesh.count >= this.maxNear) mesh = this.far;
    const i = mesh.count++;
    if (mesh === this.far && item.farScale) {
      mesh.setMatrixAt(i, _m.copy(matrix).scale(item.farScale));
    } else {
      mesh.setMatrixAt(i, matrix);
    }
    mesh.setColorAt(i, mesh === this.far || this.tint ? item.color : WHITE);
  }

  end() {
    for (const m of [this.far, ...this.near]) {
      if (!m.count) continue;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }

  /** Nombre d'objets affichés en détail (pour le débogage). */
  get nearCount() {
    return this.near.reduce((n, m) => n + m.count, 0);
  }
}
