import { SDPPPCustomAPI, type CustomAPIFormat } from "../client";
import { DEFAULT_OPENAI_IMAGE_MODEL, OPENAI_IMAGE_BASE_URL, OPENAI_IMAGE_MODELS } from "../openai-image";
import { BaseStoreState, createBaseStore, createTask as createBaseTask } from "../../base/BaseStore";

// CustomAPI（Google/OpenAI）特有的状态接口
interface CustomAPIStoreState extends BaseStoreState<SDPPPCustomAPI> {
    format: CustomAPIFormat
    apiKey: string
    openaiImageApiKey: string
    baseURL: string
    setFormat: (format: CustomAPIFormat) => void
    setApiKey: (apiKey: string) => void
    setOpenAIImageApiKey: (apiKey: string) => void
    setBaseURL: (baseURL: string) => void
}

// UXP image handles cannot survive a Photoshop restart. Preserve the rest of
// each model's form while keeping live references intact in the current session.
function withoutSessionImages(values: CustomAPIStoreState['allValues']) {
    let result = values;
    for (const { value: model } of OPENAI_IMAGE_MODELS) {
        const fields = values[model];
        if (!Array.isArray(fields?.images) || !fields.images.length) continue;
        if (result === values) result = { ...values };
        result[model] = { ...fields, images: [] };
    }
    return result;
}

// 创建CustomAPI store
export const customapiStore = createBaseStore<SDPPPCustomAPI, CustomAPIStoreState>(
    'customapi-store',
    'gemini-2.5-flash-image-preview',
    {
        format: 'google',
        apiKey: '',
        openaiImageApiKey: '',
        baseURL: '',
        setFormat: (format) => {
            const previous = customapiStore.getState();
            if (format === previous.format) return;
            const selectedModel = format === 'openai-image' ? DEFAULT_OPENAI_IMAGE_MODEL
                : format === 'openai' ? 'edits' : 'gemini-2.5-flash-image-preview';
            customapiStore.setState({ format, selectedModel });
        },
        setOpenAIImageApiKey: (apiKey) => customapiStore.setState({ openaiImageApiKey: apiKey ?? '' }),
        setApiKey: (apiKey) => customapiStore.setState({ apiKey: (apiKey ?? '').toString() }),
        setBaseURL: (baseURL) => customapiStore.setState({ baseURL: (baseURL ?? '').toString() }),
    },
    (state) => ({
        format: state.format,
        apiKey: state.apiKey,
        openaiImageApiKey: state.openaiImageApiKey.trim(),
        baseURL: state.baseURL,
        selectedModel: state.selectedModel,
        allValues: withoutSessionImages(state.allValues),
    })
);

// 客户端重置逻辑
async function resetClient(state: CustomAPIStoreState, prevState: CustomAPIStoreState) {
    const changed = (
        state.apiKey !== prevState.apiKey ||
        state.openaiImageApiKey !== prevState.openaiImageApiKey ||
        state.baseURL !== prevState.baseURL ||
        state.format !== prevState.format
    );
    if (changed) {
        if (state.format === 'openai-image') {
            const apiKey = state.openaiImageApiKey.trim();
            customapiStore.setState({ client: apiKey ? new SDPPPCustomAPI({ apiKey, baseURL: OPENAI_IMAGE_BASE_URL, format: state.format }) : null });
            return;
        }
        const hasKey = typeof state.apiKey === 'string' && state.apiKey.trim().length > 0;
        const hasBase = typeof state.baseURL === 'string' && state.baseURL.trim().length > 0;
        if (hasKey && hasBase) {
            // sdpppSDK.plugins.fetchProxy.registerProxyDomains(state.baseURL.split('/').filter(Boolean)[1]);
            // sdpppSDK.logger('registerProxyDomains', state.baseURL.split('/').filter(Boolean)[1]);
            const client = new SDPPPCustomAPI({ apiKey: state.apiKey, baseURL: state.baseURL, format: state.format });
            customapiStore.setState({ client });
        } else if (state.client) {
            // Avoid writing empty defaults while Photoshop is still reading storage.
            customapiStore.setState({ client: null });
        }
    }
}
// Remove stale handles saved by previous releases on the first load.
customapiStore.persist.onFinishHydration(state => {
    const cleaned = withoutSessionImages(state.allValues);
    if (cleaned !== state.allValues) state.setAllValues(cleaned);
});
customapiStore.subscribe(resetClient);
resetClient(customapiStore.getState(), {} as any);

export async function createTask(model: string, input: Record<string, any>) {
    return createBaseTask(customapiStore, model, input);
}
