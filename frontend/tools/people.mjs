// Turns the Microsoft Rocketbox avatars (MIT) into small web models.
//   node tools/people.mjs <folder with the downloaded .fbx and .tga files>
// Writes public/world/<person>.glb and public/world/moves.glb.
import { readFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';

// FBXLoader wants to create <img> elements for textures. They are added separately below.
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { TGALoader } = await import('three/examples/jsm/loaders/TGALoader.js');

const source = process.argv[2];
if (!source) throw new Error('Pass the folder with the downloaded Rocketbox files');
const OUT = new URL('../public/world/', import.meta.url);

const PEOPLE = {
  dad: ['Male_Adult_03', 'm004'],
  mia: ['Female_Adult_14', 'f017'],
  marcus: ['Male_Adult_12', 'm007'],
  kenji: ['Male_Adult_10', 'm024'],
  pharmacist: ['Medical_Female_02', 'f153'],
  huddle: ['Business_Female_01', 'f014'],
};

/** name: [file, seconds to keep, frames per second] */
const MOVES = {
  m_idle: ['m_idle_breathe_01', 8, 15],
  m_look: ['m_idle_look_around_01', 10, 15],
  m_shift: ['m_idle_neutral_02', 10, 15],
  m_walk: ['m_walk_neutral', 99, 30],
  m_phone: ['m_cell_phone_talk_01', 14, 20],
  m_phone_listen: ['m_cell_phone_listen_01', 12, 15],
  m_talk: ['m_gestic_talk_neutral_01', 10, 20],
  m_nod: ['m_gestic_listen_accept_01', 6, 20],
  m_sit: ['m_sit_chair_idle_neutral_01', 12, 15],
  m_give: ['m_documents_take', 99, 24],
  m_wave: ['m_wave_01', 99, 24],
  m_bag: ['m_hold_bag_idle', 10, 15],
  f_idle: ['f_idle_breathe_01', 8, 15],
  f_look: ['f_idle_look_around_01', 10, 15],
  f_shift: ['f_idle_neutral_02', 10, 15],
  f_walk: ['f_walk_neutral', 99, 30],
  f_talk: ['f_gestic_talk_neutral_01', 10, 20],
  f_nod: ['f_gestic_listen_accept_01', 6, 20],
  f_give: ['f_documents_take', 99, 24],
  f_wave: ['f_wave_01', 99, 24],
};

/** Face shapes kept, each a sum of the original ones. */
const SHAPES = {
  jaw: ['AK_25_JawOpen'],
  aa: ['AA_VI_10_aa'],
  oh: ['AA_VI_13_O'],
  ee: ['AA_VI_12_I'],
  blink: ['AK_09_EyeBlinkLeft', 'AK_10_EyeBlinkRight'],
  smile: ['AK_44_MouthSmileLeft', 'AK_45_MouthSmileRight'],
  brow: ['AK_03_BrowInnerUp'],
};

const arrayBuffer = (file) => {
  const b = readFileSync(`${source}/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const fbx = (file) => new FBXLoader().parse(arrayBuffer(file), '');

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

async function texture(doc, file, size, quality) {
  const { data, width, height, flipY } = new TGALoader().parse(arrayBuffer(file));
  let image = sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } });
  // three.js samples from the bottom up, glTF from the top down.
  if (flipY === false) image = image.flip();
  const webp = await image.resize(size, size).webp({ quality, alphaQuality: 90 }).toBuffer();
  return doc.createTexture(file).setMimeType('image/webp').setImage(webp);
}

async function person(name, [file, code]) {
  const root = fbx(`${file}_facial.fbx`);
  root.updateMatrixWorld(true);
  let mesh;
  root.traverse((n) => {
    if (n.isSkinnedMesh) mesh = n;
  });
  const doc = new Document();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const armature = doc.createNode('person').setScale([0.01, 0.01, 0.01]);
  scene.addChild(armature);

  const nodes = new Map();
  // The top bone carries no skin of its own, but every move starts from it.
  const bones = [];
  root.traverse((n) => n.isBone && bones.push(n));
  for (const bone of bones) {
    const node = doc.createNode(bone.name).setTranslation(bone.position.toArray()).setRotation(bone.quaternion.toArray());
    nodes.set(bone, node);
    (nodes.get(bone.parent) ?? armature).addChild(node);
  }
  const inverse = new Float32Array(mesh.skeleton.boneInverses.flatMap((m) => m.clone().multiply(mesh.bindMatrix).toArray()));
  const skin = doc.createSkin().setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(inverse).setBuffer(buffer));
  mesh.skeleton.bones.forEach((b) => skin.addJoint(nodes.get(b)));

  const g = mesh.geometry;
  const materials = [].concat(mesh.material);
  for (const [index, { name: full }] of materials.entries()) {
    const part = full.split('_').pop();
    const groups = g.groups.filter((x) => x.materialIndex === index);
    const pick = [];
    for (const { start, count } of groups) for (let i = start; i < start + count; i++) pick.push(i);
    if (pick.length === 0) continue;
    const take = (attribute, Type, size = attribute.itemSize) => {
      const out = new Type(pick.length * size);
      pick.forEach((v, i) => {
        for (let k = 0; k < size; k++) out[i * size + k] = attribute.array[v * attribute.itemSize + k];
      });
      return out;
    };
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);

    const uv = take(g.attributes.uv, Float32Array);
    for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
    const primitive = doc
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', take(g.attributes.position, Float32Array)))
      .setAttribute('NORMAL', accessor('VEC3', take(g.attributes.normal, Float32Array)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', uv))
      .setAttribute('JOINTS_0', accessor('VEC4', take(g.attributes.skinIndex, Uint8Array)))
      .setAttribute('WEIGHTS_0', accessor('VEC4', take(g.attributes.skinWeight, Float32Array)));

    const material = doc.createMaterial(part).setRoughnessFactor(part === 'head' ? 0.62 : 0.82).setMetallicFactor(0);
    if (part === 'opacity') {
      material.setBaseColorTexture(await texture(doc, `${code}_opacity_color.tga`, 1024, 88)).setAlphaMode('MASK').setAlphaCutoff(0.35).setDoubleSided(true);
    } else {
      material
        .setBaseColorTexture(await texture(doc, `${code}_${part}_color.tga`, part === 'head' ? 2048 : 1024, 84))
        .setNormalTexture(await texture(doc, `${code}_${part}_normal.tga`, 1024, 84));
    }
    primitive.setMaterial(material);

    const out = doc.createMesh(part).addPrimitive(primitive);
    if (part !== 'body') {
      for (const keys of Object.values(SHAPES)) {
        const sum = new Float32Array(pick.length * 3);
        for (const key of keys) {
          const at = Object.entries(mesh.morphTargetDictionary).find(([k]) => k.endsWith(key))?.[1];
          if (at === undefined) throw new Error(`${file} has no ${key}`);
          take(g.morphAttributes.position[at], Float32Array, 3).forEach((v, i) => (sum[i] += v));
        }
        primitive.addTarget(doc.createPrimitiveTarget().setAttribute('POSITION', accessor('VEC3', sum)));
      }
      out.setWeights(Object.keys(SHAPES).map(() => 0)).setExtras({ targetNames: Object.keys(SHAPES) });
    }
    armature.addChild(doc.createNode(part).setMesh(out).setSkin(skin));
  }

  await doc.transform(weld(), dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16 }));
  await save(doc, `${name}.glb`);
}

const FACE = /Eye|Jaw|Lip|Mouth|Tongue|Masseter|Caninus|Cheek|brow|Nose|Footsteps|Nub/i;

async function moves() {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const nodes = new Map();
  const nodeFor = (bone) => {
    if (!nodes.has(bone)) {
      const node = doc.createNode(bone);
      scene.addChild(node);
      nodes.set(bone, node);
    }
    return nodes.get(bone);
  };
  for (const [name, [file, keep, fps]] of Object.entries(MOVES)) {
    const clip = fbx(`anim/${file}.max.fbx`).animations[0];
    const seconds = Math.min(clip.duration, keep);
    const frames = Math.round(seconds * fps);
    const times = new Float32Array(frames + 1).map((_, i) => (i * seconds) / frames);
    const input = doc.createAccessor().setType('SCALAR').setArray(times).setBuffer(buffer);
    const animation = doc.createAnimation(name);
    // A clip cut short is faded back into its own start, so it loops without a jump.
    const fade = seconds < clip.duration ? 1.2 : 0;

    for (const track of clip.tracks) {
      const [bone, property] = track.name.split('.');
      const isRotation = property === 'quaternion';
      if (FACE.test(bone) || (!isRotation && !(bone === 'Bip01' && property === 'position'))) continue;
      const size = isRotation ? 4 : 3;
      const read = track.createInterpolant(new Float32Array(size));
      const values = new Float32Array(times.length * size);
      const start = Array.from(read.evaluate(0));
      const end = Array.from(read.evaluate(clip.duration));
      times.forEach((t, i) => {
        let v = Array.from(read.evaluate(t));
        const k = fade ? THREE.MathUtils.smoothstep(t, seconds - fade, seconds) : 0;
        if (isRotation) {
          const q = new THREE.Quaternion(...v).normalize();
          if (k > 0) q.slerp(new THREE.Quaternion(...start), k);
          v = q.toArray();
          const before = i > 0 ? values.slice((i - 1) * 4, i * 4) : v;
          if (v.reduce((s, x, n) => s + x * before[n], 0) < 0) v = v.map((x) => -x);
        } else {
          // Walking moves the person through the world in code, so the steps stay on the spot.
          const p = t / clip.duration;
          v = v.map((x, n) => (n === 1 || seconds > 3 ? x : x - (end[n] - start[n]) * p) + (k > 0 ? (start[n] - x) * k : 0));
        }
        values.set(v, i * size);
      });
      if (!isRotation) console.log(name, seconds.toFixed(2) + 's', 'moves', end.map((x, n) => (x - start[n]).toFixed(0)).join(','), 'height', start[1].toFixed(0));
      const output = doc.createAccessor().setType(isRotation ? 'VEC4' : 'VEC3').setArray(values).setBuffer(buffer);
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
      animation
        .addSampler(sampler)
        .addChannel(doc.createAnimationChannel().setTargetNode(nodeFor(bone)).setTargetPath(isRotation ? 'rotation' : 'translation').setSampler(sampler));
    }
  }
  await doc.transform(resample({ tolerance: 3e-4 }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await save(doc, 'moves.glb');
}

async function save(doc, file) {
  const bytes = await io.writeBinary(doc);
  await import('node:fs/promises').then((fs) => fs.writeFile(new URL(file, OUT), bytes));
  console.log(file, (bytes.length / 1e6).toFixed(2), 'MB');
}

await moves();
for (const [name, files] of Object.entries(PEOPLE)) await person(name, files);
