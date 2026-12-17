/* global __dirname */
// Encode generated artwork for the bundle; no creative edits or network access.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const imageRequire = createRequire(require.resolve('@expo/image-utils/package.json'));
const Jimp = imageRequire('jimp-compact');
const names = ['find', 'driver', 'payment'];

async function main() {
  const sources = process.argv.slice(2);
  if (sources.length !== 3) throw Error('Provide three generated PNGs: find, driver, payment.');
  const outputs = names.map(name => path.resolve(__dirname, `../assets/images/onboarding-${name}-kinshasa.jpg`));
  for (const target of outputs) if (fs.existsSync(target)) throw Error(`Refusing to overwrite ${target}`);
  for (let index = 0; index < sources.length; index++) {
    const image = await Jimp.read(sources[index]);
    await image.resize(1024, 1024).quality(85).writeAsync(outputs[index]);
    console.log(path.basename(outputs[index]), fs.statSync(outputs[index]).size, 'bytes; 1024 x 1024');
  }
}
void main().catch(error => { console.error(error.message); process.exitCode = 1; });
