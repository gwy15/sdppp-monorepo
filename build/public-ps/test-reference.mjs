// Run against the extracted CCX: node build/public-ps/test-reference.mjs path/to/sdppp/photoshop.js
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { DEFAULT_OPENAI_IMAGE_MODEL, runOpenAIImage } from '../../packages/sdppp-photoshop/src/platforms/_customapi/openai-image.ts';

const require = createRequire(new URL('../../capabilities/resourcing/package.json', import.meta.url));
const { Jimp, JimpMime } = require('jimp');
const host = readFileSync(process.argv[2], 'utf8');
function section(start, end) {
    const from = host.indexOf(start);
    const to = host.indexOf(end, from);
    assert.ok(from >= 0 && to > from, 'Missing host section: ' + start);
    return host.slice(from, to);
}

// Run the release host's resource registry, capture action and base64 reader.
// Only the Photoshop pixel source and network transport are substituted.
const actions = {};
const mcpMesh = { implementAction(name, fn) { actions[name] = fn; } };
const sample = new Jimp({ width: 320, height: 153, color: 0x123456ff });
sample.setPixelColor(0xab12cd42, 319, 152);
const context = {
    mcpMesh, Buffer, bufferExports: { Buffer }, Uint8Array, JimpMime, v4: randomUUID, PNG_MIME$2: JimpMime.png,
    createPerfTracker: () => () => {},
    materializers: { combineCBM: async () => ({ image: sample, mime: JimpMime.png }) },
};
const registry = runInNewContext([
    section('const RESOURCE_SCHEME = "uxp://";', 'async function ensureResourceTempFile('),
    section('const normalizeCombineParams =', 'const boundaryRectToSDPPP ='),
    section('async function persistMaterializedPayload(', 'function registerCreateByContentAction('),
    section('function registerCombineByCbmAction(', 'async function materializeCombineByCbm('),
    section('mcpMesh.implementAction("getImageBase64"', 'mcpMesh.implementAction("proxiedFetch"'),
    'registerCombineByCbmAction({ mcpMesh, materializers });',
    '({ createResource, deleteResource, resolveResource, setResourceThumbnail })',
].join('\n'), context);
const { resource } = await actions['fileResource.combineByCBM']({
    contentUri: 'uxp://file/canvas', boundaryUri: 'uxp://boundary/17/rect', maskUri: 'uxp://file/mask',
});
assert.ok(resource && !registry.resolveResource(resource).data.buffer);
const tiny = new Jimp({ width: 1, height: 1, color: 0xffffffFF });
registry.setResourceThumbnail(resource, { buffer: await tiny.getBuffer(JimpMime.png), width: 1, height: 1 });
const jpeg = await tiny.getBuffer(JimpMime.jpeg);
const local = registry.createResource({ type: 'file', data: { buffer: jpeg, mime: JimpMime.jpeg } });
let requests = 0;
const api = {
    getImageBase64: actions.getImageBase64,
    async proxiedFetch({ url, body }) {
        requests++;
        assert.equal(url, 'https://api.openai.com/v1/images/edits');
        assert.equal(body.images.length, 2);
        const png = body.images[0].image_url;
        assert.ok(png.startsWith('data:image/png;base64,'));
        const decoded = await Jimp.read(Buffer.from(png.split(',')[1], 'base64'));
        assert.equal(decoded.width, 320);
        assert.equal(decoded.height, 153);
        assert.equal(decoded.getPixelColor(319, 152), 0xab12cd42);
        assert.equal(body.images[1].image_url, 'data:image/jpeg;base64,' + jpeg.toString('base64'));
        return { success: true, status: 200, data: { data: [{ b64_json: 'YWJj' }] } };
    },
};
const edit = () => runOpenAIImage(api, 'dummy', DEFAULT_OPENAI_IMAGE_MODEL, { prompt: 'test', images: [resource, local] });
await edit();
assert.equal(requests, 1);
registry.deleteResource(resource);
await assert.rejects(edit(), /Invalid image token|expired|失效/);
assert.equal(requests, 1);
console.log('PASS: full-resolution cached PNG, alpha pixel, local JPEG, reference order, expired-token rejection without request');
