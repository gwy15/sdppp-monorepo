import { describe, it, expect, vi } from 'vitest';
import { describeOpenAIImage, OPENAI_IMAGE_BASE_URL, OPENAI_IMAGE_MODELS, runOpenAIImage, validateOpenAIImageSize } from '../_customapi/openai-image';

const model = OPENAI_IMAGE_MODELS[0].value;
const dataUrl = 'data:image/png;base64,aGVsbG8=';
function mockHost() {
  return {
    getImageBase64: vi.fn(async (_params: { token: string }) => ({ base64: dataUrl })),
    proxiedFetch: vi.fn(async (_params: unknown) => ({ success: true, status: 200, data: { data: [{ b64_json: 'aGVsbG8=' }], usage: { output_tokens: 3336 } } })),
  };
}

describe('GPT Image 2.6 official API', () => {
  it('offers optional references, all quality settings and both 4K presets', () => {
    const { schema, values } = describeOpenAIImage(model);
    expect(schema.properties.images['x-component']).toBe('OpenAIReferences');
    expect(values.images).toEqual([]);
    expect(schema.properties.images.required).not.toBe(true);
    expect(schema.properties.images['x-component-props'].maxCount).toBe(16);
    expect(schema.properties.quality.enum.map((item: {value: string}) => item.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(schema.properties.size.enum.map((item: {value: string}) => item.value)).toEqual(expect.arrayContaining(['3840x2160', '2160x3840']));
    expect(values.n).toBe(1);
  });

  it('routes text-to-image straight to the official generation endpoint and yields Photoshop preview data', async () => {
    const host = mockHost();
    const result = await runOpenAIImage(host, 'test-key', model, { prompt: 'A mountain', images: [], size: '3840x2160', quality: 'high' });
    expect(host.getImageBase64).not.toHaveBeenCalled();
    expect(host.proxiedFetch).toHaveBeenCalledTimes(1);
    expect(host.proxiedFetch).toHaveBeenCalledWith({
      url: `${OPENAI_IMAGE_BASE_URL}/images/generations`, method: 'POST', bodyType: 'json',
      headers: { Authorization: 'Bearer test-key', 'Content-Type': 'application/json' },
      body: { model, prompt: 'A mountain', size: '3840x2160', quality: 'high', n: 1, output_format: 'png' },
    });
    expect(result).toEqual({ status: 'succeeded', outputs: [{ url: dataUrl }], usage: { output_tokens: 3336 } });
  });

  it('materializes Photoshop resource IDs, preserves reference order and opts out of saved edits', async () => {
    const host = mockHost();
    const flare = OPENAI_IMAGE_MODELS[1].value;
    const second = 'data:image/jpeg;base64,YWJj';
    await runOpenAIImage(host, 'test-key', flare, { prompt: 'Edit', images: ['uxp://resource/example', second], size: '2160x3840', quality: 'max', n: 2, baseURL: 'https://untrusted.example' });
    expect(host.getImageBase64).toHaveBeenCalledTimes(1);
    expect(host.getImageBase64).toHaveBeenCalledWith({ token: 'uxp://resource/example' });
    expect(host.proxiedFetch).toHaveBeenCalledTimes(1);
    expect(host.proxiedFetch).toHaveBeenCalledWith(expect.objectContaining({
      url: `${OPENAI_IMAGE_BASE_URL}/images/edits`,
      body: { model: flare, prompt: 'Edit', size: '2160x3840', quality: 'max', n: 2, output_format: 'png', images: [{ image_url: dataUrl }, { image_url: second }], store: false },
    }));
  });

  it('validates actual API dimension and aspect-ratio limits', () => {
    for (const size of ['auto', '1024x1024', '3840x2160', '2160x3840', '1536x864']) expect(() => validateOpenAIImageSize(size)).not.toThrow();
    for (const size of ['4096x2160', '3840x3840', '3840x512', '1023x1024', '512x512', '0x3840']) expect(() => validateOpenAIImageSize(size)).toThrow();
  });

  it.each([{}, { prompt: 'x', n: 11 }, { prompt: 'x', quality: 'ultra' }, { prompt: 'x', images: [false] }, { prompt: 'x', images: Array(17).fill('resource') }])('rejects invalid input before billing: %j', async (input) => {
    const host = mockHost();
    await expect(runOpenAIImage(host, 'test-key', model, input)).rejects.toThrow();
    expect(host.proxiedFetch).not.toHaveBeenCalled();
  });

  it('does not silently turn unreadable references into a paid generation', async () => {
    const host = mockHost();
    host.getImageBase64.mockRejectedValueOnce(new Error('Resource not found'));
    await expect(runOpenAIImage(host, 'test-key', model, { prompt: 'edit', images: ['resource'] })).rejects.toThrow('Resource not found');
    expect(host.proxiedFetch).not.toHaveBeenCalled();
  });

  it('does not send a request if cancelled before billing', async () => {
    const host = mockHost();
    const controller = new AbortController(); controller.abort();
    await expect(runOpenAIImage(host, 'test-key', model, { prompt: 'edit' }, controller.signal)).rejects.toThrow('aborted');
    expect(host.proxiedFetch).not.toHaveBeenCalled();
  });

  it('redacts keys from error messages and does not retry failed requests', async () => {
    const host = mockHost();
    const failure = { success: true, status: 429, data: { error: { message: 'test-key: rate limited' } } };
    host.proxiedFetch.mockResolvedValueOnce(failure as never);
    await expect(runOpenAIImage(host, 'test-key', model, { prompt: 'edit' })).rejects.toThrow('OpenAI 429: [redacted]: rate limited');
    expect(host.proxiedFetch).toHaveBeenCalledTimes(1);
  });

  it('rejects successful HTTP responses without actual images', async () => {
    const host = mockHost();
    host.proxiedFetch.mockResolvedValueOnce({ success: true, status: 200, data: { data: [] } } as never);
    await expect(runOpenAIImage(host, 'test-key', model, { prompt: 'edit' })).rejects.toThrow('no valid PNG');
  });
});
