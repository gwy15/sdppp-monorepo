import { describe, it, expect, vi, beforeEach } from 'vitest';

const photoshop = vi.hoisted(() => ({
  getImageBase64: vi.fn(async () => ({ base64: 'data:image/png;base64,YWJj' })),
  proxiedFetch: vi.fn(async () => ({ success: true, status: 200, data: { data: [{ b64_json: 'YWJj' }] } })),
  taskAdd: vi.fn(async () => {}),
  taskUpdate: vi.fn(async () => {}),
  pptaskRun: vi.fn(async () => ({ ok: true, result: { outputs: [] } })),
}));
const describeInline = vi.hoisted(() => vi.fn(async () => ({ formSchema: { type: 'object', properties: {} }, formValues: {} })));
vi.mock('@sdppp/common', () => ({ sdpppSDK: { plugins: { photoshop } }, t: (key: string) => key }));
vi.mock('@sdppp/pptask/executors/inline', () => ({ createInlineExecutor: () => ({ describe: describeInline }) }));

import { SDPPPCustomAPI } from '../_customapi/client';
import { DEFAULT_OPENAI_IMAGE_MODEL } from '../_customapi/openai-image';

describe('SDPPP GPT Image entry point', () => {
  beforeEach(() => vi.clearAllMocks());
  it('exposes a schema and runs through the normal Photoshop Task without the legacy DALL-E provider', async () => {
    const client = new SDPPPCustomAPI({ apiKey: 'test-key', baseURL: 'https://untrusted.example', format: 'openai-image' });
    const { defaultInput, rawData } = await client.getNodes(DEFAULT_OPENAI_IMAGE_MODEL);
    expect(rawData.schema.properties).toHaveProperty('images');
    expect(defaultInput.size).toBe('1024x1024');
    const task = await client.run(DEFAULT_OPENAI_IMAGE_MODEL, { ...defaultInput, prompt: 'edit it', images: ['resource'] });
    expect(task.cancelable).toBe(false);
    expect((await task.promise).outputs).toEqual([{ url: 'data:image/png;base64,YWJj' }]);
    expect(photoshop.taskAdd).toHaveBeenCalledTimes(1);
    expect(photoshop.taskUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
    expect(photoshop.pptaskRun).not.toHaveBeenCalled();
    expect(photoshop.proxiedFetch).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://api.openai.com/v1/images/edits' }));
  });
  it('keeps legacy OpenAI endpoints on pptask', async () => {
    const client = new SDPPPCustomAPI({ apiKey: 'test-key', baseURL: 'https://legacy.example', format: 'openai' });
    await client.getNodes('edits');
    expect(describeInline).toHaveBeenCalledWith({ locator: 'openai:///edits' });
    const task = await client.run('edits', { image: 'test', prompt: 'edit' });
    await task.promise;
    expect(photoshop.pptaskRun).toHaveBeenCalledWith(expect.objectContaining({ locator: 'openai:///edits' }));
    expect(photoshop.proxiedFetch).not.toHaveBeenCalled();
  });
});
