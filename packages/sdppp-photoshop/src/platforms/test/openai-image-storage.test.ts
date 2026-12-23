import { beforeEach, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => {
    const storage = new Map<string, string>();
    return {
        storage,
        photoshop: {
            getStorage: vi.fn(async ({ key }: { key: string }) => {
                // The Photoshop bridge resolves asynchronously on panel startup.
                await Promise.resolve();
                return { value: storage.get(key) ?? '' };
            }),
            setStorage: vi.fn(async ({ key, value }: { key: string; value: string }) => {
                storage.set(key, value);
            }),
        },
    };
});

vi.mock('@sdppp/common', () => ({ sdpppSDK: { plugins: { photoshop: host.photoshop } } }));
vi.mock('@sdppp/pptask/executors/inline', () => ({ createInlineExecutor: () => ({}) }));

async function reopenPanel() {
    vi.resetModules();
    const { customapiStore } = await import('../_customapi/renderer/customapi.store');
    await vi.waitFor(() => expect(customapiStore.persist.hasHydrated()).toBe(true));
    return customapiStore;
}

beforeEach(() => {
    host.storage.clear();
    vi.clearAllMocks();
});

it('restores the dedicated GPT Image key and client without sending the key to the legacy endpoint', async () => {
    const store = await reopenPanel();
    store.getState().setBaseURL('https://legacy.example');
    store.getState().setApiKey('legacy-test-key');
    store.getState().setFormat('openai-image');
    store.getState().setOpenAIImageApiKey('  image-test-key  ');
    const restored = await reopenPanel();
    expect(restored.getState().openaiImageApiKey).toBe('image-test-key');
    expect(restored.getState().client).toMatchObject({ config: {
        apiKey: 'image-test-key', format: 'openai-image', baseURL: 'https://api.openai.com/v1',
    } });
    restored.getState().setFormat('openai');
    const legacy = await reopenPanel();
    expect(legacy.getState().client).toMatchObject({ config: {
        apiKey: 'legacy-test-key', format: 'openai', baseURL: 'https://legacy.example',
    } });
    legacy.getState().setFormat('openai-image');
    expect(legacy.getState().client).toMatchObject({ config: { apiKey: 'image-test-key' } });
});

it('keeps a replacement across reloads and forgets the key when the field is cleared', async () => {
    const store = await reopenPanel();
    store.getState().setFormat('openai-image');
    store.getState().setOpenAIImageApiKey('first-test-key');
    store.getState().setOpenAIImageApiKey('second-test-key');
    const restored = await reopenPanel();
    expect(restored.getState().openaiImageApiKey).toBe('second-test-key');
    restored.getState().setOpenAIImageApiKey('');
    expect(restored.getState().client).toBeNull();
    expect(host.storage.get('customapi-store')).not.toContain('test-key');
    const cleared = await reopenPanel();
    expect(cleared.getState().openaiImageApiKey).toBe('');
    expect(cleared.getState().client).toBeNull();
});

it('opens older settings without reusing a different API key or overwriting settings before hydration', async () => {
    host.storage.set('customapi-store', JSON.stringify({ version: 0, state: {
        format: 'openai-image', apiKey: 'legacy-test-key', baseURL: 'https://legacy.example',
    } }));
    const store = await reopenPanel();
    expect(store.getState().format).toBe('openai-image');
    expect(store.getState().openaiImageApiKey).toBe('');
    expect(store.getState().client).toBeNull();
    expect(store.getState().apiKey).toBe('legacy-test-key');
});

it('keeps references live in the panel but never restores expired UXP tokens on restart', async () => {
    const name = 'gpt-image-2.6-sunburst';
    const fields = { prompt: 'test', size: 'auto', images: ['uxp://file/previous'] };
    host.storage.set('customapi-store', JSON.stringify({ version: 0, state: {
        format: 'openai-image', selectedModel: name, openaiImageApiKey: 'test',
        allValues: { [name]: fields, other: { images: ['unchanged'] } },
    } }));
    const store = await reopenPanel();
    expect(store.getState().allValues[name]).toEqual({ ...fields, images: [] });
    store.getState().setCurrentValues({ ...fields, images: ['uxp://file/fresh'] });
    expect(store.getState().allValues[name].images).toEqual(['uxp://file/fresh']);
    expect(host.storage.get('customapi-store')).not.toContain('uxp://file/');
    const restored = (await reopenPanel()).getState();
    expect(restored.allValues[name]).toEqual({ ...fields, images: [] });
    expect(restored.allValues.other.images).toEqual(['unchanged']);
    expect(restored.openaiImageApiKey).toBe('test');
});
