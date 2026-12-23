import type { FormilySchema } from '@sdppp/pptask';

export const OPENAI_IMAGE_BASE_URL = 'https://api.openai.com/v1';
export const OPENAI_IMAGE_MODELS = [
  { label: 'GPT-Image-2.6 Sunburst', value: 'gpt-image-2.6-sunburst' },
  { label: 'GPT-Image-2.6 Flare', value: 'gpt-image-2.6-flare' },
] as const;
export const DEFAULT_OPENAI_IMAGE_MODEL = OPENAI_IMAGE_MODELS[0].value;
const QUALITIES = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
const SIZES = [
  { label: 'Auto', value: 'auto' },
  { label: '1024 × 1024', value: '1024x1024' },
  { label: '1536 × 1024', value: '1536x1024' },
  { label: '1024 × 1536', value: '1024x1536' },
  { label: '2K square (2048 × 2048)', value: '2048x2048' },
  { label: '2K landscape (2048 × 1152)', value: '2048x1152' },
  { label: '2K portrait (1152 × 2048)', value: '1152x2048' },
  { label: '4K landscape (3840 × 2160)', value: '3840x2160' },
  { label: '4K portrait (2160 × 3840)', value: '2160x3840' },
];
export const OPENAI_IMAGE_DEFAULTS = { images: [], prompt: '', quality: 'high', size: '1024x1024', n: 1 };

export function describeOpenAIImage(model: string) {
  validateModel(model);
  const schema: FormilySchema = {
    type: 'object',
    properties: {
      images: {
        type: 'array', title: 'Reference images (optional)', 'x-decorator': 'FormItem',
        'x-component': 'Upload', 'x-component-props': { variant: 'nomask', maxCount: 16 },
      },
      prompt: {
        type: 'string', title: 'Prompt', required: true, 'x-decorator': 'FormItem',
        'x-component': 'Input.TextArea', 'x-component-props': { rows: 4 },
      },
      size: {
        type: 'string', title: 'Size', 'x-decorator': 'FormItem', 'x-component': 'Select',
        enum: SIZES, default: OPENAI_IMAGE_DEFAULTS.size,
      },
      quality: {
        type: 'string', title: 'Quality', 'x-decorator': 'FormItem', 'x-component': 'Select',
        enum: QUALITIES.map(value => ({ label: value, value })), default: OPENAI_IMAGE_DEFAULTS.quality,
      },
      n: {
        type: 'number', title: 'Number of images', 'x-decorator': 'FormItem', 'x-component': 'InputNumber',
        'x-component-props': { min: 1, max: 10, precision: 0 }, default: 1,
      },
    },
  };
  return { schema, values: { ...OPENAI_IMAGE_DEFAULTS, images: [] } };
}

function validateModel(model: string) {
  if (!OPENAI_IMAGE_MODELS.some(item => item.value === model)) throw new Error('Unsupported GPT Image model');
}

export function validateOpenAIImageSize(size: string) {
  if (size === 'auto') return;
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) throw new Error('Image size must be auto or WIDTHxHEIGHT');
  const [width, height] = match.slice(1).map(Number);
  const pixels = width * height;
  if (!width || !height || width % 16 || height % 16 || Math.max(width, height) > 3840 ||
      Math.max(width, height) / Math.min(width, height) > 3 || pixels < 655360 || pixels > 8294400) {
    throw new Error('Image size must use multiples of 16, at most 3840px per edge, aspect ratio 1:3–3:1, and 655360–8294400 pixels');
  }
}

export interface OpenAIImageHost {
  getImageBase64(params: { token: string }): Promise<{ base64?: string; mimeType?: string; error?: string }>;
  proxiedFetch(params: {
    url: string; method: 'POST'; headers: Record<string, string>; bodyType: 'json'; body: Record<string, unknown>;
  }): Promise<{ success: boolean; status?: number; statusText?: string; data?: unknown; error?: string }>;
}

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Task creation aborted', 'AbortError');
}

async function imageDataUrl(host: OpenAIImageHost, image: string) {
  const result = image.startsWith('data:') ? { base64: image } : await host.getImageBase64({ token: image });
  if (!result.base64) throw new Error(result.error || 'Unable to read reference image');
  const url = result.base64;
  if (!/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(url)) {
    throw new Error('Reference images must be PNG, JPEG or WebP');
  }
  if (url.length > 20971520) throw new Error('Reference image is too large for the JSON API; use a smaller PNG, JPEG or WebP');
  return url.replace(/^data:image\/jpg;/i, 'data:image/jpeg;');
}

/** Requests go through the existing Photoshop UXP host, never a user-supplied URL. */
export async function runOpenAIImage(host: OpenAIImageHost, apiKey: string, model: string,
    input: Record<string, unknown>, signal?: AbortSignal) {
  assertNotAborted(signal);
  validateModel(model);
  if (!apiKey.trim()) throw new Error('Enter an OpenAI API key');
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!prompt || prompt.length > 32000) throw new Error('Prompt must contain 1–32000 characters');
  const size = input.size ?? OPENAI_IMAGE_DEFAULTS.size;
  if (typeof size !== 'string') throw new Error('Invalid image size');
  validateOpenAIImageSize(size);
  const quality = input.quality ?? OPENAI_IMAGE_DEFAULTS.quality;
  if (!QUALITIES.some(value => value === quality)) throw new Error('Invalid image quality');
  const n = input.n ?? 1;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 10) throw new Error('Number of images must be 1–10');
  const images = input.images ?? [];
  if (!Array.isArray(images) || images.length > 16 || images.some(value => typeof value !== 'string' || !value.trim())) {
    throw new Error('Provide up to 16 valid reference images');
  }
  const body: Record<string, unknown> = { model, prompt, size, quality, n, output_format: 'png' };
  const endpoint = images.length ? 'edits' : 'generations';
  if (images.length) {
    // Preserve image order; read original Photoshop resources, not thumbnails.
    const references: Array<{ image_url: string }> = [];
    for (const image of images) {
      assertNotAborted(signal);
      references.push({ image_url: await imageDataUrl(host, image) });
    }
    body.images = references;
    body.store = false;
  }
  assertNotAborted(signal);
  // No automatic retry: duplicate generations may incur another charge.
  const redact = (message: unknown) => String(message).split(apiKey.trim()).join('[redacted]');
  let response: Awaited<ReturnType<OpenAIImageHost['proxiedFetch']>>;
  try {
    response = await host.proxiedFetch({
      url: `${OPENAI_IMAGE_BASE_URL}/images/${endpoint}`, method: 'POST', bodyType: 'json',
      headers: { Authorization: `Bearer ${apiKey.trim()}`, 'Content-Type': 'application/json' }, body,
    });
  } catch (error) {
    throw new Error(`OpenAI request: ${redact(error instanceof Error ? error.message : error)}`);
  }
  const data = response.data as { data?: Array<{ b64_json?: string }>; error?: { message?: string }; usage?: unknown } | undefined;
  if (!response.success || !response.status || response.status < 200 || response.status >= 300) {
    const detail = data?.error?.message || response.error || response.statusText || 'Request failed';
    // A proxy/server error must never expose the API key.
    throw new Error(`OpenAI ${response.status ?? 'request'}: ${redact(detail)}`);
  }
  if (!Array.isArray(data?.data) || !data.data.length || data.data.some(item => typeof item.b64_json !== 'string' || !item.b64_json)) {
    throw new Error('OpenAI returned no valid PNG image');
  }
  return { status: 'succeeded', outputs: data.data.map(item => ({ url: `data:image/png;base64,${item.b64_json}` })), usage: data.usage };
}
