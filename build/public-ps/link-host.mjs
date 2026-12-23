import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const fromPanel = createRequire(new URL('../../packages/sdppp-photoshop/package.json', import.meta.url));
const ts = fromPanel('typescript');
const hostFile = process.argv[2];
let host = readFileSync(hostFile, 'utf8');
if (createHash('sha256').update(host).digest('hex') !== '26c4fd872212916357bc9bb3e2a6ce01cc6cbcdaba7b906f9bec5e82d0aa9a94') {
    throw new Error('Expected the pinned 2.0.1 Photoshop host');
}

// The private UXP entry is unavailable. Compile the public pixel reader and bind
// its two runtime dependencies from the same host that owns its callers.
const readerFile = new URL('../../capabilities/resourcing/src/ps-adapter/tools/get-image.ts', import.meta.url);
const ast = ts.createSourceFile('get-image.ts', readFileSync(readerFile, 'utf8'), ts.ScriptTarget.Latest, true);
const reader = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'getPixelsData');
if (!reader) throw new Error('Missing public pixel reader');
const { outputText } = ts.transpileModule(reader.getText(ast), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
});
const linked = 'const getPixelsData = ((imaging, createPerfTracker) => {\n' + outputText
    + '\nreturn getPixelsData;\n})(photoshop.imaging, createPerfTracker$1);\n';
const start = host.indexOf('async function getPixelsData(');
const end = host.indexOf('async function getMaskData(', start);
if (start < 0 || end <= start) throw new Error('Missing UXP pixel reader slot');
host = host.slice(0, start) + linked + host.slice(end);

// The placement implementation itself only ships in the release host.
const entry = 'async function importImageImpl(';
const placement = 'await photoshop.action.batchPlay([placeEventParams], { synchronousExecution: true });';
if (host.split(entry).length !== 2 || host.split(placement).length !== 2) throw new Error('Unexpected placement implementation');
const helper = readFileSync(new URL('./place-managed.js', import.meta.url), 'utf8');
host = host.replace(placement, 'await placeColorManagedImage(document2, fileEntry, placeEventParams);')
    .replace(entry, () => helper + '\n' + entry);

// Selection composites only have metadata in resourceMap. Their full pixels
// live in the Jimp cache, separate from both file bytes and preview thumbnails.
const missingToken = '      return { error: "Invalid image token" };';
const base64Start = host.indexOf('mcpMesh.implementAction("getImageBase64"');
const base64End = host.indexOf('mcpMesh.implementAction("proxiedFetch"', base64Start);
const fallback = host.indexOf(missingToken, base64Start);
if (base64Start < 0 || fallback < base64Start || fallback >= base64End) {
    throw new Error('Unexpected getImageBase64 implementation');
}
host = host.slice(0, fallback) + `      const cached = getJimpForResource(params.token);
      if (cached && cached.image) {
        const png = await cached.image.getBuffer(JimpMime.png);
        return { base64: "data:image/png;base64," + Buffer.from(png).toString("base64"), mimeType: JimpMime.png };
      }
` + host.slice(fallback);
writeFileSync(hostFile, host);
