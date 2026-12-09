import { readFileSync } from 'node:fs';

// Keep the endpoint metadata and offline defaults of the matching release.
export function releaseConfig(htmlPath) {
    const html = readFileSync(htmlPath, 'utf8');
    const script = html.match(/<script>\s*window\.__VITE_REMOTE_CONFIG_META__[\s\S]*?<\/script>/)?.[0];
    if (!script || !script.includes('window.__VITE_REMOTE_CONFIG_FALLBACK__')) {
        throw new Error('Missing release configuration');
    }
    return {
        name: 'pinned-release-config',
        transformIndexHtml: { order: 'post', handler: page => page.replace('<head>', '<head>' + script) },
    };
}
