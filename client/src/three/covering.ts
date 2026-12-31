// A square of table top (see `square`) laid on a material, repeated across the table.

import * as THREE from "three";
import { PIXELS, type Square } from "./square";

function texture(data: Uint8Array<ArrayBuffer>, colorSpace: THREE.ColorSpace, times: number): THREE.DataTexture {
  const made = new THREE.DataTexture(data, PIXELS, PIXELS);
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.repeat.set(times, times);
  made.magFilter = THREE.LinearFilter;
  // From afar the details blur together, rather than flicker.
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 8;
  made.colorSpace = colorSpace;
  made.needsUpdate = true;
  return made;
}

/** A material covered in a square, repeated so many times each way. Its textures go when it does. */
export function covered(square: Square, times: number, look: THREE.MeshPhysicalMaterialParameters): THREE.MeshPhysicalMaterial {
  const map = texture(square.colors, THREE.SRGBColorSpace, times);
  const normalMap = texture(square.normals, THREE.NoColorSpace, times);
  const material = new THREE.MeshPhysicalMaterial({ map, normalMap, ...look });
  material.addEventListener("dispose", () => {
    map.dispose();
    normalMap.dispose();
  });
  return material;
}
