// Makes the trees (ez-tree, MIT) and shrinks the Poly Haven surfaces (CC0) for the web.
//   node tools/nature.mjs <folder with <name>_diff.jpg, _nor.jpg and _arm.jpg>
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };
const { Tree, TreePreset } = await import('@dgreenheck/ez-tree');

const surfaces = process.argv[2];
const OUT = new URL('../public/world/', import.meta.url);
const ASSETS = new URL('../node_modules/@dgreenheck/ez-tree/src/lib/assets/', import.meta.url);

const TREES = {
  ash: { preset: 'Ash Medium', seed: 4127, height: 8.5, leaf: 'ash', bark: 'oak', tint: [0.8, 0.95, 0.68] },
  oak: { preset: 'Oak Medium', seed: 911, height: 7.2, leaf: 'oak', bark: 'oak', tint: [0.66, 0.85, 0.55] },
  bush: { preset: 'Bush 1', seed: 37, height: 1.1, leaf: 'ash', bark: 'oak', tint: [0.75, 0.95, 0.6] },
};

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

for (const [name, { preset, seed, height, leaf, bark, tint }] of Object.entries(TREES)) {
  const tree = new Tree();
  tree.loadPreset(preset);
  tree.options.seed = seed;
  tree.generate();
  const doc = new Document();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  tree.branchesMesh.geometry.computeBoundingBox();
  tree.leavesMesh.geometry.computeBoundingBox();
  const scale = height / tree.leavesMesh.geometry.boundingBox.max.y;
  const image = async (file, size) => doc.createTexture(file).setMimeType('image/webp').setImage(await sharp(readFileSync(new URL(file, ASSETS))).resize(size, size).webp({ quality: 85, alphaQuality: 95 }).toBuffer());

  for (const [part, mesh] of [['bark', tree.branchesMesh], ['leaves', tree.leavesMesh]]) {
    const g = mesh.geometry;
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const material = doc.createMaterial(part).setMetallicFactor(0).setRoughnessFactor(part === 'bark' ? 0.95 : 0.7);
    if (part === 'bark') material.setBaseColorTexture(await image(`bark/${bark}_color_1k.jpg`, 512)).setNormalTexture(await image(`bark/${bark}_normal_1k.jpg`, 512));
    else material.setBaseColorTexture(await image(`leaves/${leaf}_color.png`, 512)).setBaseColorFactor([...tint, 1]).setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true);
    const primitive = doc
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', Float32Array.from(g.attributes.position.array, (v) => v * scale)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(g.attributes.normal.array)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', Float32Array.from(g.attributes.uv.array, (v, i) => (i % 2 ? 1 - v : v))))
      .setIndices(accessor('SCALAR', new Uint32Array(g.index.array)))
      .setMaterial(material);
    scene.addChild(doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(primitive)));
    const b = g.boundingBox;
    console.log(name, part, g.index.count / 3, 'triangles', [b.min, b.max].map((v) => v.toArray().map((x) => (x * scale).toFixed(1)).join(',')).join(' to '));
  }
  await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const bytes = await io.writeBinary(doc);
  writeFileSync(new URL(`${name}.glb`, OUT), bytes);
  console.log(name, (bytes.length / 1e6).toFixed(2), 'MB');
}

if (surfaces) {
  mkdirSync(new URL('surfaces/', OUT), { recursive: true });
  let total = 0;
  for (const file of readdirSync(surfaces)) {
    const [, name, kind] = /^(.*)_(diff|nor|arm)\.jpg$/.exec(file);
    const { size } = await sharp(`${surfaces}/${file}`)
      .resize(kind === 'arm' ? 512 : 1024)
      .webp({ quality: kind === 'diff' ? 80 : 78 })
      .toFile(new URL(`surfaces/${name}_${kind}.webp`, OUT).pathname.slice(1));
    total += size;
    if (kind === 'diff') {
      const { channels } = await sharp(`${surfaces}/${file}`).stats();
      console.log(name, channels.slice(0, 3).map((c) => ((c.mean / 255) ** 2.2).toFixed(2)).join(','));
    }
  }
  console.log('surfaces', (total / 1e6).toFixed(1), 'MB');
}
