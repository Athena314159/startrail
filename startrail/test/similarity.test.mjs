import test from 'node:test';
import assert from 'node:assert/strict';
import { differenceHash, enrichBatch, findSimilar } from '../src/ui/similarity.js';

function raster(shift=0) {
  const pixels = new Uint8Array(9 * 8 * 4);
  for (let i=0; i<72; i++) {
    const value=(i%2 ? 25 : 200) + shift;
    pixels.set([value,value,value,255],4*i);
  }
  return pixels;
}
test('dHash preserves brightness shifts, ignores low-information tiles', () => {
  assert.equal(differenceHash(raster()),'aa55aa55aa55aa55');
  assert.equal(differenceHash(raster(35)),differenceHash(raster()));
  assert.equal(differenceHash(new Uint8Array(288)),null);
  assert.equal(differenceHash([]),null);
});

test('near-duplicate review matches up to four differences without changing any selection', () => {
  const trend=(id,hash)=>({id,state:'入选',posts:[{perceptualHash:hash}]});
  const trends=[
    trend('T-001','aa55aa55aa55aa55'),
    trend('T-002','ba54aa45aa45aa55'),
    trend('T-003','aa55aa55aa55aa4a'),
    trend('T-004','invalid'),
  ];
  const before=structuredClone(trends);
  assert.deepEqual(findSimilar(trends),[{left:'T-001',right:'T-002',distance:4}]);
  assert.deepEqual(trends,before);
  trends[1].state='已移除';
  assert.deepEqual(findSimilar(trends),[]);
});

test('all original image links are compared, excluded posts skipped, best pair wins', () => {
  const posts=[{images:['https://example.org/a','https://example.org/b']},{images:['https://example.org/b']}];
  const trends=[{id:'T-009',posts},{id:'T-001',posts:[{images:['https://example.org/b']}]},{id:'T-002',posts:[{excluded:true,images:['https://example.org/a']}]}];
  assert.deepEqual(findSimilar(trends),[{left:'T-001',right:'T-009',distance:0}]);
});

test('thumbnail metadata is stripped even when missing or malformed, old hash normalized',async () => {
  const batch={posts:[
    {thumbnail:'data:image/jpeg;base64,broken!',perceptualHash:'AAAA5555AAAA5555'},
    {thumbnail:'https://example.org/remote.jpg',perceptualHash:'bad'},
    {images:['https://example.org/remote.jpg']},null,
  ]};
  assert.equal(await enrichBatch(batch),batch);
  assert.deepEqual(batch.posts,[{perceptualHash:'aaaa5555aaaa5555'},{},{images:['https://example.org/remote.jpg']},null]);
});
