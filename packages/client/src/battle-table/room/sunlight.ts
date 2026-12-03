/**
 * Daylight falling through the loft window onto the games table (Adam, 2026-12-02: "light coming down onto the table
 * with atmo particles"): a soft shaft of light from the window's opening down to the table, and motes of dust drifting
 * in it. Both are drawn sharp, over the soft back of the room, and cost two draws: the shaft is four faint faces added
 * onto the picture, the dust one set of points whose drift is worked out on the graphics card (`stepSunlight`).
 */
import * as THREE from "three";

const shaftMaterial = new THREE.ShaderMaterial({
  uniforms: { colour: { value: new THREE.Color(0xfff0d0) }, strength: { value: 0.35 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  // Faint across each face's middle, gone at its edges and at the foot, strongest near the window.
  fragmentShader: `
    uniform vec3 colour; uniform float strength; varying vec2 vUv;
    void main() {
      float across = pow(sin(3.14159 * vUv.x), 1.6);
      float along = mix(0.45, 1.0, vUv.y) * smoothstep(0.0, 0.12, vUv.y);
      gl_FragColor = vec4(colour * strength * across * along, 1.0);
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
});

const dustMaterial = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, scale: { value: 1 } },
  vertexShader: `
    uniform float time; uniform float scale; attribute float phase; varying float vGlow;
    void main() {
      vec3 p = position;
      p.x += sin(time * 0.09 + phase * 6.0) * 0.3;
      p.y += sin(time * 0.05 + phase * 9.0) * 0.5;
      p.z += cos(time * 0.07 + phase * 4.0) * 0.3;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vGlow = 0.6 + 0.4 * sin(time * 0.4 + phase * 20.0);
      gl_PointSize = scale * (0.6 + fract(phase * 7.3)) * 9.0 / -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying float vGlow;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d) * vGlow;
      gl_FragColor = vec4(vec3(1.0, 0.94, 0.82) * a * a * 0.32, 1.0);
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

/**
 * The shaft and its dust, from the window's opening (`corners`, four points in the room going round it) along `towards`
 * (the way the light travels) down to the table top (y = 0).
 */
export function buildSunlight(corners: readonly THREE.Vector3[], towards: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const dir = towards.clone().normalize();
  const foot = corners.map((c) => c.clone().addScaledVector(dir, (c.y - 0.02) / -dir.y));
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const [a, b, c, d] = [corners[i]!, corners[j]!, foot[j]!, foot[i]!];
    positions.push(...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray());
    uvs.push(0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0);
  }
  const shaft = new THREE.BufferGeometry();
  shaft.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  shaft.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const shaftMesh = new THREE.Mesh(shaft, shaftMaterial);
  shaftMesh.frustumCulled = false;
  shaftMesh.renderOrder = 2;
  group.add(shaftMesh);

  // Dust: anywhere in the shaft, a little thinner up by the window.
  let seed = 23;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const count = 260;
  const at: number[] = [];
  const phases: number[] = [];
  const top = new THREE.Vector3();
  const bottom = new THREE.Vector3();
  const lerpQuad = (q: readonly THREE.Vector3[], u: number, v: number, out: THREE.Vector3) =>
    out.copy(q[0]!).lerp(q[1]!, u).lerp(new THREE.Vector3().copy(q[3]!).lerp(q[2]!, u), v);
  for (let i = 0; i < count; i++) {
    const u = 0.1 + rand() * 0.8;
    const v = 0.1 + rand() * 0.8;
    const s = Math.sqrt(rand()) * 0.94 + 0.03;
    lerpQuad(corners, u, v, top);
    lerpQuad(foot, u, v, bottom);
    at.push(...top.lerp(bottom, s).toArray());
    phases.push(rand());
  }
  const dust = new THREE.BufferGeometry();
  dust.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  dust.setAttribute("phase", new THREE.Float32BufferAttribute(phases, 1));
  const points = new THREE.Points(dust, dustMaterial);
  points.frustumCulled = false;
  points.renderOrder = 3;
  group.add(points);
  return group;
}

/** Moves the dust on (`seconds` since the page opened); `pixels` is the canvas's height in pixels, for the motes' size. */
export function stepSunlight(seconds: number, pixels: number) {
  dustMaterial.uniforms.time!.value = seconds;
  dustMaterial.uniforms.scale!.value = pixels / 260;
}
