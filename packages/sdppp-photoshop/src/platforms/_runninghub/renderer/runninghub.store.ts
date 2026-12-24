import { getCurrentLanguage, t } from "@sdppp/common";
import { RunningHubAccountError, SDPPPRunningHub } from "../client";
import type { RunningHubSite } from "../client";
import { BaseStoreState, createBaseStore, AsyncOperationManager, createTask as createBaseTask } from "../../base/BaseStore";
import { MainStore } from "../../../tsx/App.store";
import { sponsorAuthStore } from "../../_sdppp_sponsor/views/auth/authStore";

type WebappHistoryItem = { webappId: string; appName: string }

// 每个站点独立保存的数据（密钥 / 已用应用 / 各应用输入值）
interface RunningHubSiteSnapshot {
    apiKey: string
    webappHistory: WebappHistoryItem[]
    allValues: Record<string, Record<string, any>>
}

function createEmptySiteSnapshot(): RunningHubSiteSnapshot {
    return { apiKey: '', webappHistory: [], allValues: {} };
}

function createInitialSiteSnapshots(): Record<RunningHubSite, RunningHubSiteSnapshot> {
    return {
        cn: createEmptySiteSnapshot(),
        ai: createEmptySiteSnapshot(),
    };
}

// 默认站点保持原有行为：界面语言为英文时使用海外站，否则使用国内站
const defaultSite: RunningHubSite = getCurrentLanguage() === 'en-US' ? 'ai' : 'cn';

// RunningHub特有的状态接口
interface RunningHubStoreState extends BaseStoreState<SDPPPRunningHub> {
    apiKey: string
    site: RunningHubSite
    siteSnapshots: Record<RunningHubSite, RunningHubSiteSnapshot>
    useSponsorDeduction: boolean
    webappId: string
    currentNodeInfoList: any[]
    accountError: string
    accountStatus: {
        remainCoins: number
        remainPoint?: number | null
        hasRemainPoint?: boolean
        currentTaskCounts: number
    } | null
    appName: string
    webappHistory: WebappHistoryItem[]
    setApiKey: (apiKey: string) => void
    setSite: (site: RunningHubSite) => void
    setUseSponsorDeduction: (useSponsorDeduction: boolean) => void
    setWebappId: (webappId: string) => void
    setAppName: (appName: string) => void
    addWebappHistory: (webappId: string, appName: string) => void
    removeWebappHistory: (webappId: string) => void
}

// 创建RunningHub store
export const runninghubStore = createBaseStore<SDPPPRunningHub, RunningHubStoreState>(
    'runninghub-store',
    '',
    {
        apiKey: '',
        site: defaultSite,
        siteSnapshots: createInitialSiteSnapshots(),
        useSponsorDeduction: false,
        webappId: '',
        currentNodeInfoList: [],
        accountStatus: null,
        accountError: '',
        appName: '',
        webappHistory: [],
        setApiKey: (apiKey) => {
            const state = runninghubStore.getState();
            const currentSnapshot = state.siteSnapshots[state.site] ?? createEmptySiteSnapshot();
            runninghubStore.setState({
                apiKey,
                siteSnapshots: {
                    ...state.siteSnapshots,
                    [state.site]: { ...currentSnapshot, apiKey },
                },
            });
        },
        setSite: (site) => {
            const state = runninghubStore.getState();
            if (state.site === site) return;

            // 先把当前站点的数据快照下来，再加载目标站点的数据
            const siteSnapshots: Record<RunningHubSite, RunningHubSiteSnapshot> = {
                ...state.siteSnapshots,
                [state.site]: {
                    apiKey: state.apiKey,
                    webappHistory: state.webappHistory,
                    allValues: state.allValues,
                },
            };
            const target = siteSnapshots[site] ?? createEmptySiteSnapshot();

            runninghubStore.setState({
                site,
                siteSnapshots,
                apiKey: target.apiKey,
                webappHistory: target.webappHistory,
                allValues: target.allValues,
                // 切换站点时清空当前应用选择，避免用另一站的应用 ID 加载
                webappId: '',
                appName: '',
                selectedModel: '',
                currentValues: {},
                currentNodes: [],
                currentNodeInfoList: [],
                accountStatus: null,
                accountError: '',
            });
        },
        setUseSponsorDeduction: (useSponsorDeduction) => runninghubStore.setState({ useSponsorDeduction }),
        setWebappId: (webappId) => runninghubStore.setState({ webappId }),
        setAppName: (appName) => runninghubStore.setState({ appName }),
        addWebappHistory: (webappId, appName) => {
            const state = runninghubStore.getState();
            const existing = state.webappHistory.find(item => item.webappId === webappId);
            if (!existing) {
                const newHistory = [...state.webappHistory, { webappId, appName }];
                runninghubStore.setState({ webappHistory: newHistory });
                return;
            }
            if (existing.appName !== appName && appName) {
                const newHistory = state.webappHistory.map(item =>
                    item.webappId === webappId ? { ...item, appName } : item
                );
                runninghubStore.setState({ webappHistory: newHistory });
            }
        },
        removeWebappHistory: (webappId) => {
            const state = runninghubStore.getState();
            const newHistory = state.webappHistory.filter(item => item.webappId !== webappId);
            runninghubStore.setState({ webappHistory: newHistory });
        },
    },
    (state) => ({
        apiKey: state.apiKey,
        site: state.site,
        siteSnapshots: state.siteSnapshots,
        useSponsorDeduction: state.useSponsorDeduction,
        webappId: state.webappId,
        selectedModel: state.selectedModel,
        allValues: state.allValues,
        webappHistory: state.webappHistory,
    })
);

const asyncManager = new AsyncOperationManager();
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let accountGeneration = 0;

function nextDelay() {
    return runninghubStore.getState().runningTasks.length ? 5000 : 30000;
}

// Schedule after completion so slow requests cannot overlap or overwrite a newer balance.
function scheduleRefresh(delay: number) {
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
    const { client, useSponsorDeduction } = runninghubStore.getState();
    if (!client || useSponsorDeduction || MainStore.getState().provider !== 'RunningHub') return;

    const generation = accountGeneration;
    refreshTimer = setTimeout(async () => {
        refreshTimer = undefined;
        try {
            const accountStatus = await client.getAccountStatus();
            if (generation !== accountGeneration) return;
            runninghubStore.setState({ accountStatus, accountError: '' });
        } catch (error) {
            if (generation !== accountGeneration) return;
            runninghubStore.setState({
                accountStatus: null,
                accountError: error instanceof RunningHubAccountError
                    ? error.message
                    : t('runninghub.error.balance_unavailable'),
            });
        }
        if (generation === accountGeneration) scheduleRefresh(nextDelay());
    }, delay);
}

function restartAccountRefresh(client: SDPPPRunningHub | null) {
    ++accountGeneration;
    runninghubStore.setState({ client, accountStatus: null, accountError: '' });
    scheduleRefresh(0);
}

function resetClient(state: RunningHubStoreState, prevState = state) {
    const sponsorChanged = state.useSponsorDeduction !== prevState.useSponsorDeduction;
    const needsClient = !!state.apiKey || state.useSponsorDeduction;
    if (state.apiKey === prevState.apiKey && !sponsorChanged &&
        state.site === prevState.site && !!state.client === needsClient) return;

    const client = needsClient ? new SDPPPRunningHub({
        apiKey: state.apiKey,
        site: state.site,
        useSponsorDeduction: () => runninghubStore.getState().useSponsorDeduction,
        getSponsorServices: () => sponsorAuthStore.getState().services,
        getSponsorTenantId: () => sponsorAuthStore.getState().tenantId,
    }) : null;
    restartAccountRefresh(client);
}

runninghubStore.subscribe(resetClient);
resetClient(runninghubStore.getState());

MainStore.subscribe((state, prevState) => {
    const { client } = runninghubStore.getState();
    if (client && (state.provider === 'RunningHub') !== (prevState.provider === 'RunningHub')) {
        restartAccountRefresh(client);
    }
});

runninghubStore.subscribe((state, prevState) => {
    if (refreshTimer !== undefined && !!state.runningTasks.length !== !!prevState.runningTasks.length) {
        scheduleRefresh(nextDelay());
    }
    if (state.useSponsorDeduction !== prevState.useSponsorDeduction && state.webappId) {
        void changeSelectedModel(state.webappId, { previousValues: state.currentValues });
    }
});

// RunningHub特有的changeSelectedModel实现（这里实际上是changeWebApp）
export async function changeSelectedModel(webappId: string, options?: { previousValues?: Record<string, any> }) {
    await asyncManager.executeWithAbort(async (abortController) => {
        const client = runninghubStore.getState().client;
        if (!client) {
            return;
        }

        const nodeResult = await client.getNodes(webappId);

        if (abortController.signal.aborted) {
            return;
        }

        const currentValues = options?.previousValues ?? runninghubStore.getState().allValues[webappId];
        const values = mergeValues(nodeResult.defaultInput, currentValues);
        const metaTitle =
            typeof nodeResult.rawData?.metadata?.title === 'string' &&
            nodeResult.rawData.metadata.title !== webappId
                ? nodeResult.rawData.metadata.title
                : '';
        const appName =
            nodeResult.rawData?.data?.webappName ||
            nodeResult.rawData?.metadata?.rawData?.data?.webappName ||
            nodeResult.rawData?.metadata?.rawData?.data?.webAppName ||
            nodeResult.rawData?.metadata?.rawData?.data?.name ||
            nodeResult.rawData?.metadata?.webappName ||
            nodeResult.rawData?.metadata?.providerMetadata?.runninghub?.webappName ||
            metaTitle ||
            (runninghubStore.getState().webappId === webappId ? runninghubStore.getState().appName : '') ||
            '';

        const nodeInfoList =
            nodeResult.rawData?.data?.nodeInfoList ||
            nodeResult.rawData?.metadata?.rawData?.data?.nodeInfoList ||
            [];

        runninghubStore.setState({
            currentValues: values,
            currentNodes: nodeResult.widgetableNodes,
            currentNodeInfoList: nodeInfoList,
            selectedModel: webappId,
            webappId: webappId,
            appName: appName
        });

        // 添加到历史记录
        if (appName) {
            const { addWebappHistory } = runninghubStore.getState();
            addWebappHistory(webappId, appName);
        }
    });
}

function mergeValues(defaultInput: Record<string, any>, previousValues?: Record<string, any>) {
    if (!previousValues) {
        return defaultInput;
    }

    const merged: Record<string, any> = {};
    Object.keys(defaultInput).forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(previousValues, key) && previousValues[key] !== undefined) {
            merged[key] = previousValues[key];
        } else {
            merged[key] = defaultInput[key];
        }
    });
    return merged;
}

export function isChangingModel(): boolean {
    return asyncManager.isExecuting();
}

export async function createTask(webappId: string, input: Record<string, any>) {
    return createBaseTask(runninghubStore, webappId, input);
}
