const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');

function fixture(sizes, original = false) {
  const log = { deleted: [], released: [], quality: [] };
  let loaded = false;
  const source = { width: 1800, height: 1200, release: () => log.released.push('source') };
  const { prepareDocumentPhoto } = loader({
    'expo-image': { Image: { loadAsync: async (uri, bounds) => {
      assert.equal(uri, 'original');
      assert.deepEqual(bounds, {maxWidth:1800, maxHeight:1800});
      loaded = true;
      return source;
    } } },
    'expo-modules-core': { Platform: { OS: 'ios' }, requireOptionalNativeModule: () => true },
    'expo-image-manipulator': { SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: image => {
      assert.equal(image, source);
      return {
        release: () => log.released.push('context'),
        renderAsync: async () => ({
          release: () => log.released.push('image'),
          saveAsync: async opts => {
            log.quality.push(opts.compress);
            return {uri: original ? 'original' : 'copy' + log.quality.length};
          },
        }),
      };
    } } },
    'expo-file-system/legacy': {
      getInfoAsync: async () => ({exists:true, size:sizes.shift()}),
      deleteAsync: async uri => log.deleted.push(uri),
    },
  })('features/pro-services/documentPhoto.ts');
  return { log, run: current => prepareDocumentPhoto('original', undefined, current), loaded: () => loaded };
}

test('closing a document after decode skips rendering and releases the sampled source', async () => {
  const f = fixture([42]);
  assert.equal(await f.run(() => !f.loaded()), null);
  assert.deepEqual(f.log, { deleted: [], released: ['source'], quality: [] });
});

test('closing during encoding discards only the late JPEG and skips any second pass', async () => {
  for (const size of [42, 3 * 1024 * 1024]) {
    const f = fixture([size, 42]);
    assert.equal(await f.run(() => !f.log.quality.length), null);
    assert.deepEqual(f.log, { deleted: ['copy1'], released: ['image','context','source'], quality: [0.8] });
  }
});

test('document JPEG sampled at decode, compressed once more if necessary and never over the server limit', async () => {
  const max = 2 * 1024 * 1024;
  const f = fixture([max+1, max]);
  assert.equal(await f.run(), 'copy2');
  assert.deepEqual(f.log, { deleted:['copy1'], released:['image','context','source'], quality:[0.8,0.6] });
  const large = fixture([max+1,max+1]);
  assert.equal(await large.run(), null);
  assert.deepEqual(large.log.deleted, ['copy1','copy2']);
  assert.equal(large.log.released.length, 3);
});

test('a missing image manipulator is detected before loading either image wrapper', async () => {
  let loaded = false;
  const { prepareDocumentPhoto } = loader({
    'expo-modules-core': { Platform: { OS: 'ios' }, requireOptionalNativeModule: name => name !== 'ExpoImageManipulator' },
    get 'expo-image'() { loaded = true; return {}; },
  })('features/pro-services/documentPhoto.ts');
  await assert.rejects(prepareDocumentPhoto('original'), /Mettez Zwanga à jour/);
  assert.equal(loaded, false);
});

test('unreadable encodings are cleaned up without deleting the original', async () => {
  for (const original of [true,false]) {
    const f = fixture([],original);
    await assert.rejects(f.run());
    assert.deepEqual(f.log.deleted,original ? [] : ['copy1']);
    assert.equal(f.log.released.length,3);
  }
});

test('Android never presents a pending document or signup image as the authenticated profile', async () => {
  let marker, reads = 0;
  const storage = { getItem:async()=>marker, removeItem:async()=>{marker=null;} };
  const {claimPendingProfileImageUri} = loader({
    'react-native': {Platform:{OS:'android'}},
    '@react-native-async-storage/async-storage': storage,
    'expo-image-picker': {getPendingResultAsync:async()=>{ reads++; return {assets:[{uri:'photo'}]}; }},
  })('features/profile/profilePhotoRecovery.ts');
  for (const value of [null, {scope:'signup',at:Date.now()}, {scope:'profile',at:0}]) {
    marker = value && JSON.stringify(value);
    assert.equal(await claimPendingProfileImageUri(),null);
  }
  assert.equal(reads,0);
  marker = JSON.stringify({scope:'profile',at:Date.now()});
  assert.equal(await claimPendingProfileImageUri(),'photo');
  assert.equal(await claimPendingProfileImageUri(),null);
  assert.equal(reads,1);
});
