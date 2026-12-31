/**
 * The shadow under her: one quad, drawn after her frame "behind" everything already there (destination-over), so
 * not one pixel she covers changes, and after the click-through probe has read the frame, so no click area changes.
 */
import { CustomBlending, Mesh, OneFactor, OneMinusDstAlphaFactor, PlaneGeometry, Scene, ShaderMaterial, Vector2, type Camera, type WebGLRenderer } from 'three';
import type { Blob } from '../../../shared/unbound/ground-shadow';
import { BLOB_GLSL, blobUniforms, writeBlobs } from './shader';

export class FloorShadow {
  private readonly scene = new Scene();
  private readonly quad: Mesh;
  private readonly material: ShaderMaterial;
  private readonly uniforms = blobUniforms();
  private readonly buffer = new Vector2();

  constructor() {
    const geometry = new PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    this.material = new ShaderMaterial({
      uniforms: { ...this.uniforms, gsView: { value: new Vector2(1, 1) }, gsEdge: { value: 1 } },
      vertexShader: 'varying vec3 gsWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); gsWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `${BLOB_GLSL}
uniform vec2 gsView;
uniform float gsEdge;
varying vec3 gsWorld;
void main() {
  float a = gsAt(gsWorld.xz);
  // Fade out before the picture's edge: never a straight cut at the small window's border.
  // Sides and top fade wide (nothing may look cut there); the bottom only a little, her feet stand on it in full screen.
  a *= smoothstep(0.0, gsEdge * 5.0, min(min(gl_FragCoord.x, gsView.x - gl_FragCoord.x), gsView.y - gl_FragCoord.y)) * smoothstep(0.0, gsEdge, gl_FragCoord.y);
  if (a < 0.003) discard;
  // A little noise so a soft edge on a flat page has no rings.
  a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  // Black: on a dark page every level of darkening counts.
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`,
      transparent: true, depthTest: false, depthWrite: false,
      blending: CustomBlending, blendSrc: OneMinusDstAlphaFactor, blendDst: OneFactor, blendSrcAlpha: OneMinusDstAlphaFactor, blendDstAlpha: OneFactor,
    });
    this.quad = new Mesh(geometry, this.material);
    this.quad.frustumCulled = false;
    this.scene.name = 'ground-shadow'; // readable from outside: its userData says what the last frame cost
    this.scene.add(this.quad);
  }

  /** Each blob lies at its own height; the quad is at the lowest of them. `eye`: the camera; `stretch`: how much thicker along the view a blob is drawn; `edgePx`: the fade inside the canvas edge. */
  draw(renderer: WebGLRenderer, camera: Camera, blobs: readonly Blob[], peak: number, eye: { x: number; y: number; z: number }, stretch: number, edgePx: number): void {
    if (!blobs.length || !(peak > 0)) return;
    const planeY = Math.min(...blobs.map(b => b.y));
    if (!(eye.y > planeY)) return; // seen from below there is nothing to see
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const b of blobs) {
      // As the camera sees it on the quad's plane (farther off the higher the blob lies).
      const k = (eye.y - planeY) / Math.max(1e-6, eye.y - b.y);
      if (!(k > 0 && k < 8)) continue;
      // Out to where the Gaussian is gone: closer in, a wide blob would end in a straight edge.
      const pad = (b.r * 1.4 + b.soft * 2.2) * stretch * k;
      for (const [x, z] of [[b.ax, b.az], [b.bx, b.bz]]) {
        const px = eye.x + (x - eye.x) * k, pz = eye.z + (z - eye.z) * k;
        minX = Math.min(minX, px - pad); maxX = Math.max(maxX, px + pad);
        minZ = Math.min(minZ, pz - pad); maxZ = Math.max(maxZ, pz + pad);
      }
    }
    if (!(maxX > minX)) return;
    this.quad.position.set((minX + maxX) / 2, planeY, (minZ + maxZ) / 2);
    this.quad.scale.set(maxX - minX, 1, maxZ - minZ);
    writeBlobs(this.uniforms, blobs, peak, eye, stretch, { y: planeY, eyeY: eye.y });
    renderer.getDrawingBufferSize(this.buffer);
    (this.material.uniforms.gsView.value as Vector2).copy(this.buffer);
    this.material.uniforms.gsEdge.value = Math.max(1, edgePx);
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try { renderer.render(this.scene, camera); } finally { renderer.autoClear = clear; }
  }

  note(numbers: Record<string, number>): void { Object.assign(this.scene.userData, numbers); }

  dispose(): void { this.quad.geometry.dispose(); this.material.dispose(); }
}
