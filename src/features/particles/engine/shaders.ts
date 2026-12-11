/**
 * All per-particle animation runs on the GPU. The CPU only updates a handful of
 * uniforms each frame (time, formation progress, pointer, tilt), so the frame
 * cost stays flat even with 100 000 stars.
 *
 * Keep in sync with `fallback/canvas2dRenderer.ts` (CPU version for devices without WebGL).
 */
export const particleVertexShader = /* glsl */ `
uniform float uTime;
uniform float uForm;        // progress of the current morph (from → to), 0–1
uniform float uSpread;
uniform vec3 uPointer;      // xy = world position, z = strength (0..1.5)
uniform float uPointerRadius;
uniform vec2 uTilt;
uniform float uBasePx;      // device pixels of a size-1 star
uniform float uSize;
uniform float uTwinkle;
uniform float uReduced;     // 1 = prefers-reduced-motion
uniform vec2 uGalaxy;       // galaxy half-size in world units (fits the screen)
uniform int uColorMode;     // 0 pastel, 1 original, 2 golden, 3 moonlight, 4 rose
uniform float uFromGalaxy;  // 1 when the "from" shape is the galaxy
uniform float uToGalaxy;
uniform float uFromGraded;  // 1 when the "from" colours are photo colours (colour mode applies)
uniform float uToGraded;
uniform float uZoom;        // cinematic push-in (1.12 in the galaxy → 1.0 on a shape)
uniform float uOpacity;     // global star opacity (crossfades with the envelope / letter)

attribute vec3 aFrom;       // "from" positions ("to" positions are in \`position\`)
attribute vec3 aFromColor;
attribute vec3 aToColor;
attribute vec2 aSizes;      // from, to
attribute vec2 aKinds;      // from, to
attribute float aDelay;     // arrival stagger of the "to" shape
attribute vec2 aPhaseFreq;
attribute vec4 aTint;       // portrait pastel tint rgb + strength

varying vec3 vColor;
varying float vAlpha;
varying float vKind;
varying float vFlare;

float easeInOutCubic(float t) {
  return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;
}
vec2 rotate2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
vec3 galaxyPos(vec3 g) {
  // Slowly turning spiral galaxy (differential rotation), fitted to the screen.
  float rr = length(g.xy);
  return vec3(rotate2(g.xy, uTime * 0.09 / (0.25 + rr)) * uGalaxy, g.z);
}
vec3 grade(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (uColorMode == 0) {
    // Pastel: each star leans towards its own pastel tint (lavender, purple, pink,
    // light blue, cyan), brightness preserved; skin stars get a weaker tint.
    vec3 t = aTint.rgb * (l / max(dot(aTint.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3));
    vec3 m = mix(c, t, aTint.a);
    // Many overlapping stars drift towards white under additive blending; a little
    // extra saturation keeps the colours visible.
    float ml = dot(m, vec3(0.2126, 0.7152, 0.0722));
    float sat = mix(1.0, 1.75, clamp((aTint.a - 0.2) / 0.55, 0.0, 1.0)); // none on skin
    return max(vec3(0.0), ml + (m - ml) * sat);
  }
  if (uColorMode == 2) return mix(vec3(1.0, 0.8, 0.5) * l * 1.25, c, 0.2);
  if (uColorMode == 3) return mix(vec3(0.78, 0.87, 1.0) * l * 1.2, c, 0.12);
  if (uColorMode == 4) return mix(vec3(1.0, 0.64, 0.76) * l * 1.25, c, 0.22);
  return c;
}

void main() {
  float phase = aPhaseFreq.x;
  float freq = aPhaseFreq.y;

  // Staggered arrival: each star leaves/arrives at its own moment.
  float local = clamp(uForm * (1.0 + uSpread) - aDelay * uSpread, 0.0, 1.0);
  float e = mix(easeInOutCubic(local), 1.0, uReduced);
  float travel = 4.0 * e * (1.0 - e); // 0 at rest, 1 mid-flight

  vec3 a = uFromGalaxy > 0.5 ? galaxyPos(aFrom) : aFrom;
  vec3 b = uToGalaxy > 0.5 ? galaxyPos(position) : position;
  vec3 p = mix(a, b, e);

  // Spiral swirl while travelling: strongest next to the galaxy, gentle between shapes.
  float swirlAmt = uFromGalaxy > 0.5 ? (1.0 - e) * (1.0 - e) : (uToGalaxy > 0.5 ? e * e : travel * 0.55);
  p.xy = rotate2(p.xy, swirlAmt * (1.6 + fract(phase * 7.13) * 1.4) * (1.0 - uReduced));

  // Gentle independent drift — stronger in the galaxy.
  float inGalaxy = mix(uFromGalaxy, uToGalaxy, e);
  vec2 drift = vec2(sin(uTime * 0.45 * freq + phase), cos(uTime * 0.37 * freq + phase * 1.7));
  p.xy += drift * mix(0.0028, 0.008, inGalaxy) * (1.0 - 0.75 * uReduced);

  p.xy *= uZoom;

  // Parallax from pointer / touch position.
  p.xy += uTilt * p.z;

  // Touch / mouse: a soft "lens" — stars spread away from the finger.
  vec2 d = p.xy - uPointer.xy;
  float dist2 = dot(d, d);
  float infl = uPointer.z * exp(-dist2 / (uPointerRadius * uPointerRadius));
  p.xy += (d * 0.95 + vec2(-d.y, d.x) * 0.35) * infl;

  float kind = e < 0.5 ? aKinds.x : aKinds.y;

  // Twinkle + occasional flares on bright stars.
  float tw = 0.5 + 0.5 * sin(uTime * freq * 2.2 + phase);
  float twinkle = 1.0 - uTwinkle * 0.45 * tw * tw;
  float flare = 0.0;
  if (kind > 0.5 && kind < 1.5) {
    flare = pow(max(0.0, sin(uTime * 0.42 * freq + phase * 3.0)), 24.0) * uTwinkle;
  }
  float dust = mix(aKinds.x > 1.5 ? 0.25 : 1.0, aKinds.y > 1.5 ? 0.25 : 1.0, e);

  // Colour morphs between the two shapes (photo colours go through the colour mode).
  vec3 ca = uFromGraded > 0.5 ? grade(aFromColor) : aFromColor;
  vec3 cb = uToGraded > 0.5 ? grade(aToColor) : aToColor;
  vColor = mix(ca, cb, smoothstep(0.15, 0.95, e));
  vKind = kind;
  vFlare = flare;
  // Stars in flight are dimmer, so converging streams never flare into a white blob.
  vAlpha = twinkle * dust * (1.0 + flare * 1.6) * (1.0 - 0.4 * travel) * (1.0 + infl * 0.35) * uOpacity;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  float s = uBasePx * uSize * mix(aSizes.x, aSizes.y, e) * (1.0 + flare * 1.2) * (1.0 - 0.15 * travel);
  gl_PointSize = uOpacity > 0.001 ? max(s, 1.0) : 0.0;
}
`;

export const particleFragmentShader = /* glsl */ `
uniform float uGlow;
uniform float uExposure;

varying vec3 vColor;
varying float vAlpha;
varying float vKind;
varying float vFlare;

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;

  // Pinpoint core + wide, faint halo (a star, not a dot), faded to zero at the sprite edge.
  float core = exp(-r2 * 26.0);
  float halo = exp(-r2 * 5.0) * uGlow * 0.16;
  float a = core + halo;
  if (vKind > 0.5 && vKind < 1.5) {
    // Four-point diffraction spikes on bright stars.
    float sx = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 2.4);
    float sy = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 2.4);
    a += (sx + sy) * (0.3 + vFlare) * uGlow;
  }
  a *= 1.0 - r2;
  gl_FragColor = vec4(vColor * a * vAlpha * uExposure, 1.0);
}
`;

/** Textured nebula / haze quad: rotates and scales with the galaxy, fades as the portrait forms. */
export const nebulaVertexShader = /* glsl */ `
uniform float uRot;
uniform vec2 uScale;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec2 p = position.xy;
  float c = cos(uRot), s = sin(uRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) * uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
}
`;

export const nebulaFragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(uMap, vUv).rgb;
  gl_FragColor = vec4(c * uOpacity, 1.0);
}
`;
