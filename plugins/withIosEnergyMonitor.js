const { withPodfile } = require('@expo/config-plugins');

const declaration = "  pod 'ZwangaEnergy', :path => '../native/ios/energy'";
function applyEnergyPod(source) {
  const content = source.replace(/\r\n/g, '\n');
  const existing = content.match(/^.*pod ['"]ZwangaEnergy['"].*$/gm) || [];
  if (existing.length) {
    if (existing.length !== 1 || existing[0] !== declaration) throw new Error('Review conflicting ZwangaEnergy pod declaration.');
    return content;
  }
  const anchor = /^([ \t]*)use_expo_modules!\s*$/gm;
  if ([...content.matchAll(anchor)].length !== 1) throw new Error('Expected one Expo app target for ZwangaEnergy.');
  return content.replace(anchor, match => `${match}\n${declaration}`);
}
module.exports = config => withPodfile(config, mod => {
  mod.modResults.contents = applyEnergyPod(mod.modResults.contents);
  return mod;
});
module.exports.applyEnergyPod = applyEnergyPod;
