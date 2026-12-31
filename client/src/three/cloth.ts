// The table's felt, as a material: its fibres are drawn in `fibres`, once.

import * as THREE from "three";
import { covered } from "./covering";
import { squares } from "./squares";

/** The side of the square of cloth that repeats, in centimetres. */
const ACROSS = 36;

/**
 * Felt for a surface `size` cm across, tinted. Its sheen is what makes it look
 * fuzzy: the pale glow of fibre ends against the light, at a low angle.
 */
export function felt(size: number, tint = "#ffffff"): THREE.MeshPhysicalMaterial {
  return covered(squares.now("felt plain"), size / ACROSS, {
    color: tint,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1,
    // Wool doesn't mirror anything, not even faintly: that would grey the green.
    specularIntensity: 0,
    sheen: 1,
    sheenColor: "#426b55",
    sheenRoughness: 0.45,
  });
}
