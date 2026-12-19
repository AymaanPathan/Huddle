import * as THREE from 'three';
import { GROUND_LIGHT, LIGHT_RANGE, SKY_HORIZON, SKY_ZENITH } from './light.ts';
import { MATERIALS, randomFrom, SIGN_ROWS, SUN, VIEWS } from './town.ts';
import type { Mat } from './town.ts';

// How everything on the street looks: photo materials, old walls, glass and sky.

/** Shade a little brighter than measured, as a camera would expose it. */
const SHADE = 1.4;

const glsl = ([x, y, z]: readonly [number, number, number]): string => `vec3(${x.toFixed(4)}, ${y.toFixed(4)}, ${z.toFixed(4)})`;

const NOISE = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise21(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm21(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise21(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

/** Walls that have stood in the rain: a little darker at the foot, faint streaks from above. */
const WEATHERED: ReadonlySet<Mat> = new Set<Mat>(['concrete', 'stone', 'brick', 'brown', 'rose', 'cream', 'siding', 'white', 'wash']);
const GROUNDS: ReadonlySet<Mat> = new Set<Mat>(['road', 'pavement', 'plaza']);

const WALL_AGE = /* glsl */ `
  {
    float side = 1.0 - step(0.7, abs(vAgeNormal.y));
    vec2 w = vec2(vAge.x + vAge.z, vAge.y);
    float splash = smoothstep(1.1, 0.0, vAge.y + fbm21(w * 2.5) * 0.8 - 0.3);
    float streak = smoothstep(0.52, 0.8, fbm21(vec2(w.x * 3.1, w.y * 0.22)));
    float patches = fbm21(w * 0.35 + 3.0);
    diffuseColor.rgb *= mix(1.0, 0.7, splash * side * 0.6);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.71, 0.69), streak * side * 0.28);
    diffuseColor.rgb *= 0.91 + 0.18 * patches;
  }
`;
const GROUND_AGE = /* glsl */ `
  {
    float big = fbm21(vAge.xz * 0.22);
    float small = fbm21(vAge.xz * 1.7);
    float edge = smoothstep(1.2, 0.0, abs(abs(vAge.z) - 3.5) + small * 0.9 - 0.35);
    vec3 dust = diffuseColor.rgb * 0.62;
    diffuseColor.rgb *= 0.8 + 0.4 * big;
    diffuseColor.rgb = mix(diffuseColor.rgb, dust, edge * 0.5);
  }
`;
/** Enamel paint and metal: brush marks, faded patches, grime that collects. */
const PAINT_AGE = /* glsl */ `
  {
    vec2 w = vec2(vAge.x + vAge.z, vAge.y);
    float worn = fbm21(w * 3.0 + vAge.z);
    float grime = smoothstep(0.45, 0.8, fbm21(w * vec2(7.0, 1.6) + 9.0));
    diffuseColor.rgb *= 0.88 + 0.22 * worn;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.7, 0.67), grime * 0.35);
  }
`;
/** Canvas is never perfectly smooth. */
const CLOTH_AGE = /* glsl */ `
  diffuseColor.rgb *= 0.84 + 0.28 * fbm21(vec2(vAge.x * 3.0, vAge.y * 5.0 + vAge.z * 2.0));
`;
const GRASS_AGE = /* glsl */ `
  diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.55, 0.82, 0.38), diffuseColor.rgb * vec3(0.8, 0.95, 0.55), smoothstep(0.35, 0.65, fbm21(vAge.xz * 0.35)));
`;

/** Uses the calculated light for everything except direct sun and reflections. */
function applyBakedLight(material: THREE.MeshStandardMaterial, age: string): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAge; varying vec3 vAgeNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAge = position; vAgeNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAge; varying vec3 vAgeNormal;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${age}`)
      .replace(
        '#include <lights_fragment_maps>',
        /* glsl */ `
        #ifdef USE_LIGHTMAP
          vec3 baked = texture2D(lightMap, vLightMapUv).rgb * lightMapIntensity;
          irradiance += baked;
          // Dark corners shouldn't mirror a bright sky.
          float openSky = clamp(dot(baked, vec3(0.333)) / 1.6, 0.0, 1.0);
          #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
            radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * openSky;
          #endif
        #endif`,
      );
  };
  material.customProgramCacheKey = () => age;
}

const loader = new THREE.TextureLoader();

function photo(file: string, color: boolean, tile: number, anisotropy: number): THREE.Texture {
  const texture = loader.load(`/world/surfaces/${file}.webp`);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.name = `${file} ${tile}`;
  return texture;
}

export function makeMaterials(anisotropy: number): Record<Mat, THREE.MeshStandardMaterial> {
  const lightMap = loader.load('/world/light.webp');
  lightMap.colorSpace = THREE.SRGBColorSpace;
  lightMap.channel = 1;
  lightMap.generateMipmaps = false;
  lightMap.minFilter = THREE.LinearFilter;

  const pictures: Partial<Record<Mat, THREE.Texture>> = { signs: signPicture(), boxes: packetPicture(), glass: windowPicture() };
  const result = {} as Record<Mat, THREE.MeshStandardMaterial>;
  for (const [key, info] of Object.entries(MATERIALS)) {
    const mat = key as Mat;
    const material = new THREE.MeshStandardMaterial({ roughness: info.rough, lightMap, lightMapIntensity: LIGHT_RANGE * SHADE, vertexColors: true, name: mat });
    if (info.surface) {
      material.map = photo(`${info.surface}_diff`, true, info.tile, anisotropy);
      material.normalMap = photo(`${info.surface}_nor`, false, info.tile, anisotropy);
      material.roughnessMap = photo(`${info.surface}_arm`, false, info.tile, 1);
    }
    const picture = pictures[mat];
    if (picture) {
      picture.anisotropy = anisotropy;
      material.map = picture;
    }
    if (mat === 'cloth') material.side = THREE.DoubleSide;
    if (mat === 'metal') material.metalness = 0.25;
    if (mat === 'glass') {
      // Shops have their lights on, homes don't yet.
      material.emissiveMap = material.map;
      material.emissive.setRGB(1, 1, 1);
      material.emissiveIntensity = 0.3;
      material.envMapIntensity = 1.5;
      material.metalness = 0.1;
    }
    if (mat === 'clear') {
      material.transparent = true;
      material.opacity = 0.16;
      material.depthWrite = false;
      material.color.set('#cfe0e4');
      material.side = THREE.DoubleSide;
      material.envMapIntensity = 1.6;
    }
    if (mat === 'line') {
      material.color.setRGB(0.5, 0.48, 0.42);
      material.polygonOffset = true;
      material.polygonOffsetFactor = -2;
      material.polygonOffsetUnits = -2;
    }
    if (mat === 'lamp') {
      material.emissive.setRGB(1, 0.95, 0.86);
      material.emissiveIntensity = 2.6;
    }
    if (mat === 'signs') {
      material.emissiveMap = material.map;
      material.emissive.setRGB(1, 1, 1);
      material.emissiveIntensity = 0.12;
    }
    applyBakedLight(material, WEATHERED.has(mat) ? WALL_AGE : GROUNDS.has(mat) ? GROUND_AGE : mat === 'grass' ? GRASS_AGE : mat === 'paint' || mat === 'metal' ? PAINT_AGE : mat === 'cloth' ? CLOTH_AGE : '');
    result[mat] = material;
  }
  return result;
}

function canvas(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  // Painted on the processor: some graphics drivers choke on this many small shapes.
  const g = element.getContext('2d', { willReadFrequently: true });
  if (g) draw(g);
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const SIGNS: { back: string; ink: string; text: string; font: string; spacing?: string; mark?: 'cross' }[] = [
  { back: '#0f6b45', ink: '#ffffff', text: 'Pharmacy', font: '700 70px "Figtree Variable"', mark: 'cross' },
  { back: '#241c17', ink: '#f1e4c8', text: 'Corner Café', font: '700 66px "Bricolage Grotesque Variable"' },
  { back: '#14233d', ink: '#efe9da', text: 'BOOKS', font: '600 62px "Figtree Variable"', spacing: '22px' },
  { back: '#e9dfc8', ink: '#5a2b1c', text: 'Daily Bread', font: '800 66px "Bricolage Grotesque Variable"' },
  { back: '#5f7068', ink: '#ffffff', text: 'Flowers', font: '600 68px "Bricolage Grotesque Variable"' },
  { back: '#173d2b', ink: '#f4ecd4', text: 'MARKET', font: '700 60px "Figtree Variable"', spacing: '14px' },
  { back: '#f2a91c', ink: '#14110a', text: 'huddle', font: '800 78px "Bricolage Grotesque Variable"' },
];

/** The shop signs. One per row, letters in the middle. */
function signPicture(): THREE.Texture {
  const width = 1024;
  const row = 128;
  return canvas(width, row * SIGN_ROWS, (g) => {
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    SIGNS.forEach(({ back, ink, text, font, spacing, mark }, i) => {
      const y = i * row;
      g.fillStyle = back;
      g.fillRect(0, y, width, row);
      g.fillStyle = ink;
      g.font = `${font}, sans-serif`;
      g.letterSpacing = spacing ?? '0px';
      const x = width / 2 + (mark ? 42 : 0);
      g.fillText(text, x, y + row / 2 + 4);
      if (mark) {
        const left = x - g.measureText(text).width / 2 - 84;
        g.fillRect(left + 20, y + 34, 20, 60);
        g.fillRect(left, y + 54, 60, 20);
      }
    });
  });
}

/** Medicine packets: 8 x 4 designs. */
function packetPicture(): THREE.Texture {
  const random = randomFrom(9);
  const colors = ['#e9eef2', '#f5f3ee', '#d7e8f4', '#fbe9d7', '#2e6fb4', '#c6402f', '#2f8f62', '#f0c33c', '#7a4a94', '#e57b2c', '#f7f7f7', '#dfeee2'];
  const pick = (): string => colors[Math.floor(random() * colors.length)] ?? '#fff';
  return canvas(1024, 512, (g) => {
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 4; j++) {
        const x = i * 128;
        const y = j * 128;
        g.fillStyle = pick();
        g.fillRect(x, y, 128, 128);
        g.fillStyle = pick();
        if (random() < 0.5) g.fillRect(x, y + 70 + random() * 30, 128, 30);
        else g.fillRect(x, y, 30 + random() * 24, 128);
        g.fillStyle = random() < 0.6 ? 'rgba(20, 30, 50, 0.8)' : 'rgba(170, 30, 30, 0.85)';
        g.fillRect(x + 22, y + 30, 50 + random() * 46, 13);
        g.fillStyle = 'rgba(30, 30, 40, 0.4)';
        for (let k = 0; k < 3; k++) g.fillRect(x + 22, y + 52 + k * 8, 30 + random() * 60, 3);
        g.strokeStyle = 'rgba(0, 0, 0, 0.3)';
        g.lineWidth = 3;
        g.strokeRect(x + 1, y + 1, 126, 126);
      }
  });
}

/** What can be seen through windows: four homes with curtains, then four lit shops. */
function windowPicture(): THREE.Texture {
  const w = 256;
  const h = 512;
  const random = randomFrom(31);
  const between = (a: number, b: number): number => a + random() * (b - a);
  const one = (list: string[]): string => list[Math.floor(random() * list.length)] ?? '#888';
  const half = document.createElement('canvas');
  half.width = w / 2;
  half.height = h / 2;
  const soft = half.getContext('2d', { willReadFrequently: true });
  return canvas(w * VIEWS, h, (g) => {
    if (!soft) return;
    const fill = (color: string, x: number, y: number, width: number, height: number): void => {
      g.fillStyle = color;
      g.fillRect(x, y, width, height);
    };
    const curtains = ['#cfc8ba', '#e2ddd2', '#8d99a3', '#b9b1a4'];
    curtains.forEach((color, i) => {
      const x = i * w;
      const room = g.createLinearGradient(0, 0, 0, h);
      room.addColorStop(0, '#1b1d20');
      room.addColorStop(1, '#3d3a35');
      g.fillStyle = room;
      g.fillRect(x, 0, w, h);
      const cover = [52, 0, 78, 40][i] ?? 40;
      for (const [from, to] of [
        [0, cover],
        [w - cover, w],
      ] as const) {
        for (let k = from; k < to; k++) {
          g.globalAlpha = 0.6;
          fill(color, x + k, 0, 1, h);
          g.globalAlpha = 0.25 + 0.22 * Math.sin(k * 0.42 + Math.sin(k * 0.13) * 2);
          fill('#000', x + k, 0, 1, h);
        }
      }
      g.globalAlpha = 1;
      // One home has its blind halfway down
      if (i === 1) for (let k = 0; k < 190; k += 10) fill(k % 20 ? '#8f8a80' : '#9d988e', x, k, w, 9);
    });

    const shop = (i: number, wall: string, floor: string, draw: (x: number) => void): void => {
      const x = (4 + i) * w;
      g.save();
      g.beginPath();
      g.rect(x, 0, w, h);
      g.clip();
      const back = g.createLinearGradient(0, 0, 0, h);
      back.addColorStop(0, wall);
      back.addColorStop(1, '#1a120c');
      g.fillStyle = back;
      g.fillRect(x, 0, w, h);
      fill(floor, x, h * 0.82, w, h * 0.18);
      // Things behind glass are a little soft and fade into the back of the room.
      // Shrunk and enlarged once. A blur filter would run again for every single shape.
      draw(x);
      soft.drawImage(g.canvas, x, 0, w, h, 0, 0, w / 2, h / 2);
      g.drawImage(soft.canvas, 0, 0, w / 2, h / 2, x, 0, w, h);
      const depth = g.createRadialGradient(x + w / 2, h * 0.35, 40, x + w / 2, h * 0.5, 330);
      depth.addColorStop(0, 'rgba(20, 12, 6, 0.12)');
      depth.addColorStop(1, 'rgba(12, 8, 5, 0.78)');
      g.fillStyle = depth;
      g.fillRect(x, 0, w, h);
      g.restore();
    };
    const lamps = (x: number, count: number, y: number): void => {
      for (let k = 0; k < count; k++) {
        const cx = x + (w * (k + 0.5)) / count;
        const light = g.createRadialGradient(cx, y, 2, cx, y, 80);
        light.addColorStop(0, 'rgba(255, 226, 170, 0.95)');
        light.addColorStop(0.15, 'rgba(255, 205, 135, 0.45)');
        light.addColorStop(1, 'rgba(255, 190, 110, 0)');
        g.fillStyle = light;
        g.fillRect(cx - 80, y - 80, 160, 160);
        fill('#111', cx - 1, 0, 2, y - 10);
      }
    };
    // Café: menu boards, a counter, cups
    shop(0, '#6b4a30', '#2b1d13', (x) => {
      for (let k = 0; k < 3; k++) {
        fill('#15130f', x + 14 + k * 80, 110, 66, 86);
        for (let m = 0; m < 6; m++) fill('rgba(235, 225, 200, 0.5)', x + 22 + k * 80, 122 + m * 11, between(20, 48), 3);
      }
      for (let k = 0; k < 16; k++) fill(one(['#e8e0d0', '#b5573a', '#d9c7a0']), x + 8 + k * 15.5, 262 + (k % 3), 9, 14);
      fill('#3b2415', x, 276, w, 12);
      fill('#54341f', x, 320, w, 110);
      fill('#c9a36e', x, 312, w, 10);
      fill('#22262a', x + 30, 270, 62, 44);
      for (let k = 0; k < 8; k++) fill(one(['#d8a35a', '#8d5526', '#e6c88f']), x + 116 + k * 16, 296, 12, 16);
      lamps(x, 3, 84);
    });
    // Books: shelf over shelf, and some laid out in the window
    shop(1, '#57432f', '#241a12', (x) => {
      for (let shelf = 0; shelf < 8; shelf++) {
        const y = 80 + shelf * 40;
        for (let k = 4; k < w - 5; ) {
          if (random() < 0.06) {
            k += between(6, 16);
            continue;
          }
          const t = between(2.5, 6);
          const tall = between(21, 32);
          fill(one(['#5b2a25', '#22364a', '#a08d62', '#2e4a40', '#b5ad9b', '#7a4a2a', '#34303a', '#8a6c32', '#4a4440', '#6d5a48']), x + k, y + 34 - tall, t, tall);
          fill('rgba(240, 225, 190, 0.35)', x + k + 0.5, y + 34 - tall * 0.75, t - 1, 2);
          k += t + 0.6;
        }
        fill('#2c1e0e', x, y + 34, w, 5);
      }
      for (let k = 0; k < 7; k++) {
        const [a, b] = [x + 8 + k * 35, 414 + (k % 2) * 5];
        fill(one(['#8f3a2d', '#c9c0aa', '#31586b', '#b08a3a', '#31493f']), a, b, 25, 36);
        fill('rgba(245, 235, 210, 0.6)', a + 5, b + 8, 15, 3);
        fill('rgba(245, 235, 210, 0.4)', a + 7, b + 14, 11, 2);
      }
      lamps(x, 2, 56);
    });
    // Bakery: loaves and rolls on wooden racks
    shop(2, '#6f5336', '#33251a', (x) => {
      for (let shelf = 0; shelf < 6; shelf++) {
        const y = 128 + shelf * 52;
        fill('rgba(0, 0, 0, 0.3)', x, y - 40, w, 12);
        const long = shelf % 2 === 0;
        for (let k = 4; k < w - 12; ) {
          const wide = long ? between(26, 36) : between(13, 18);
          const tall = long ? between(15, 19) : between(10, 13);
          const [cx, cy] = [x + k + wide / 2, y - tall / 2];
          const crust = g.createRadialGradient(cx - wide * 0.1, cy - tall * 0.35, 1, cx, cy, wide * 0.62);
          const [light, dark] = random() < 0.5 ? ['#c98f4e', '#5e3314'] : ['#b3763a', '#4c2810'];
          crust.addColorStop(0, light);
          crust.addColorStop(1, dark);
          g.fillStyle = crust;
          g.beginPath();
          g.roundRect(x + k, y - tall, wide, tall, [tall * 0.6, tall * 0.6, 3, 3]);
          g.fill();
          if (long) for (let c = 1; c < 4; c++) fill('rgba(232, 200, 150, 0.55)', x + k + (wide * c) / 4 - 1, y - tall + 3, 2, tall * 0.45);
          k += wide + between(0.5, 3);
        }
        fill('#4a3019', x, y, w, 6);
      }
      lamps(x, 3, 60);
    });
    // Flowers: buckets on steps, each with one kind of bunch
    shop(3, '#4c574a', '#262a22', (x) => {
      for (let shelf = 0; shelf < 5; shelf++) {
        const y = 170 + shelf * 64;
        for (let k = 0; k < 7; k++) {
          const cx = x + 18 + k * 37;
          const petal = one(['#a8382f', '#c9a63c', '#d5cfc2', '#b9688a', '#b56a2c', '#6e4f8c', '#d8c6c0']);
          for (let m = 0; m < 70; m++) {
            const [dx, dy] = [between(-19, 19), between(-30, 4)];
            if ((dx / 19) ** 2 + ((dy + 12) / 19) ** 2 > 1) continue;
            g.fillStyle = random() < 0.5 ? one(['#26421f', '#3a5a2a', '#182e18']) : petal;
            g.beginPath();
            g.arc(cx + dx, y + dy, between(1.3, 3.2), 0, Math.PI * 2);
            g.fill();
          }
          const tin = g.createLinearGradient(cx - 11, 0, cx + 11, 0);
          tin.addColorStop(0, '#2f3335');
          tin.addColorStop(0.4, '#7c8487');
          tin.addColorStop(1, '#25282a');
          g.fillStyle = tin;
          g.fillRect(cx - 11, y + 2, 22, 22);
        }
        fill('#3a2d1d', x, y + 24, w, 8);
      }
      lamps(x, 2, 60);
    });
  });
}

// ── Sky ──────────────────────────────────────────────────────

export function makeSky(withSun: boolean): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      varying vec3 vDirection;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDirection);
        float up = max(d.y, 0.0);
        vec3 color = mix(${glsl(SKY_HORIZON)}, ${glsl(SKY_ZENITH)}, sqrt(up));
        float sun = max(dot(d, ${glsl(SUN)}), 0.0);
        color += vec3(1.0, 0.72, 0.42) * (0.28 * pow(sun, 6.0) + 0.5 * pow(sun, 48.0));
        vec2 p = d.xz / (up + 0.16);
        float cloud = fbm21(p * 1.15 + fbm21(p * 2.4 + time * 0.004) * 0.7 + time * 0.003);
        float cover = smoothstep(0.5, 0.82, cloud) * smoothstep(0.02, 0.25, up);
        float thick = fbm21(p * 1.15 + ${glsl(SUN)}.xz * 0.12 + 0.2);
        color = mix(color, mix(vec3(1.35, 1.2, 1.05), vec3(0.72, 0.74, 0.82), smoothstep(0.4, 0.75, thick)), cover * 0.75);
        ${withSun ? `color += vec3(14.0, 11.0, 7.5) * smoothstep(0.99955, 0.9998, sun);` : ''}
        if (d.y < 0.0) color = mix(color, ${glsl(GROUND_LIGHT)}, smoothstep(0.0, 0.06, -d.y));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** The sky as a light source, for people, plants and reflections. */
export function skyLight(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  scene.add(makeSky(false));
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(scene, 0.01, 1, 500);
  generator.dispose();
  return texture;
}

/** Leaves and grass moving in a light wind. */
export function addWind(material: THREE.Material, time: { value: number }, strength: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float windTime;').replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
      {
        vec3 w = position;
        #ifdef USE_INSTANCING
          w = (instanceMatrix * vec4(position, 1.0)).xyz;
        #endif
        float gust = 0.6 + 0.4 * sin(windTime * 0.5 + w.x * 0.15);
        float sway = sin(windTime * 1.7 + w.x * 0.9 + w.z * 0.7) + 0.5 * sin(windTime * 3.9 + w.x * 2.3 + w.y * 1.7);
        transformed.xz += vec2(0.8, 0.5) * sway * gust * ${strength.toFixed(4)} * ${strength > 0.05 ? 'position.y' : '1.0'};
      }`,
    );
  };
  material.customProgramCacheKey = () => `wind ${strength.toFixed(4)}`;
}
