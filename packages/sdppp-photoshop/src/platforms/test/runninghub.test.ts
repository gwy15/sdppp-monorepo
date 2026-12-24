import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { describeApp, pptaskRun, request } = vi.hoisted(() => ({
    describeApp: vi.fn(), pptaskRun: vi.fn(), request: vi.fn(),
}));
vi.mock('@sdppp/common', async () => {
    const core = await import('@sdppp/common/i18n/core');
    core.changeLanguage('zh-CN');
    return {
        ...core,
        sdpppSDK: {
            logger: { extend: () => vi.fn() },
            plugins: {
                fetchProxy: { registerProxyDomains: vi.fn() },
                photoshop: {
                    getStorage: async () => ({ value: '' }), setStorage: vi.fn(),
                    taskAdd: vi.fn(), taskUpdate: vi.fn(), pptaskRun,
                },
            },
        },
    };
});
vi.mock('@sdppp/pptask/executors/inline', () => ({ createInlineExecutor: () => ({ describe: describeApp }) }));
vi.mock('@sdppp/formily-widgetable-adapter', () => ({
    adaptFormilySchemaToWidgetable: () => ({ nodes: [], defaultValues: {} }),
}));
vi.mock('../_sdppp_sponsor/views/auth/authStore', () => ({ sponsorAuthStore: { getState: () => ({}) } }));
vi.mock('../../tsx/App.store', async () => {
    const { create } = await import('zustand');
    return { MainStore: create(() => ({ provider: 'RunningHub' })) };
});

import { MainStore } from '../../tsx/App.store';
import { SDPPPRunningHub } from '../_runninghub/client';
import { runninghubStore as store } from '../_runninghub/renderer/runninghub.store';

const reply = (data: unknown) => ({ ok: true, json: async () => data });
const good = reply({ code: 0, data: { remainCoins: 1037, remainPoint: 842.6, currentTaskCounts: 1 } });
const missing = reply({ code: 806, msg: 'APIKEY_USER_NOT_FOUND', data: null });
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', request);
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    store.getState().setApiKey('');
    store.getState().setRunningTasks([]);
    store.getState().setUseSponsorDeduction(false);
    store.getState().setSite('cn');
    MainStore.setState({ provider: 'RunningHub' });
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetAllMocks();
});

it.each([false, true])('clears stale balance and task count, then recovers (busy=%s)', async busy => {
    request.mockResolvedValueOnce(good).mockResolvedValueOnce(missing).mockResolvedValueOnce(good);
    store.getState().setApiKey('test');
    await tick();
    expect(store.getState().accountStatus).toMatchObject({ remainCoins: 1037, remainPoint: 842.6 });
    if (busy) store.getState().setRunningTasks([{} as any]);
    const delay = busy ? 5000 : 30000;
    await tick(delay);
    expect(store.getState().accountStatus).toBeNull();
    expect(store.getState().accountError).toMatch(/余额.*806.*账号/);
    await tick(delay);
    expect(store.getState().accountStatus?.remainCoins).toBe(1037);
    expect(store.getState().accountError).toBe('');
    expect(request).toHaveBeenCalledTimes(3);
});

it('retries a failed first refresh and clears the balance on a later network failure', async () => {
    request.mockResolvedValueOnce(missing).mockResolvedValueOnce(good).mockRejectedValueOnce(new Error('offline'));
    store.getState().setApiKey('test');
    await tick();
    expect(store.getState().accountError).toContain('806');
    await tick(30000);
    expect(store.getState().accountStatus?.remainPoint).toBe(842.6);
    await tick(30000);
    expect(store.getState().accountStatus).toBeNull();
    expect(store.getState().accountError).toContain('自动重试');
});

it('ignores a late reply after a key change and pauses outside direct RunningHub mode', async () => {
    let finish!: (value: typeof good) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
        .mockResolvedValueOnce(missing).mockResolvedValue(good);
    store.getState().setApiKey('old');
    await tick(30000);
    expect(request).toHaveBeenCalledTimes(1);
    store.getState().setApiKey('new');
    await tick();
    finish(good);
    await tick();
    expect(store.getState().accountStatus).toBeNull();
    expect(store.getState().accountError).toContain('806');
    MainStore.setState({ provider: 'CustomAPI' });
    await tick(60000);
    expect(request).toHaveBeenCalledTimes(2);
    MainStore.setState({ provider: 'RunningHub' });
    await tick();
    expect(store.getState().accountStatus?.remainCoins).toBe(1037);
    store.getState().setUseSponsorDeduction(true);
    await tick(60000);
    expect(store.getState().accountStatus).toBeNull();
    expect(request).toHaveBeenCalledTimes(3);
    store.getState().setUseSponsorDeduction(false);
    await tick();
    store.getState().setSite('ai');
    await tick(60000);
    expect(store.getState().accountStatus).toBeNull();
    expect(request).toHaveBeenCalledTimes(4);
});

it('explains 332 when loading the form and keeps the diagnostic payload', async () => {
    const client = new SDPPPRunningHub({ apiKey: 'test' });
    const payload = { code: 332, msg: 'USER_DOES_NOT_EXIST' };
    describeApp.mockRejectedValueOnce(Object.assign(new Error(payload.msg), { payload }));
    await expect(client.getNodes('123')).rejects.toMatchObject({
        message: expect.stringMatching(/应用参数.*332.*账号.*站点/), payload,
    });
    const other = new Error('unrelated');
    describeApp.mockRejectedValueOnce(other);
    await expect(client.getNodes('123')).rejects.toBe(other);
});

it.each([true, false])('explains the Photoshop run failure (payload=%s)', async withPayload => {
    const client = new SDPPPRunningHub({ apiKey: 'test' });
    describeApp.mockResolvedValueOnce({ formSchema: {} });
    pptaskRun.mockResolvedValueOnce({ ok: false, error: {
        message: 'RunningHub getNodes failed; code=332; msg=USER_DOES_NOT_EXIST',
        payload: withPayload ? { code: '332' } : undefined,
    } });
    const task = await client.run('123', {});
    await expect(task.promise).rejects.toThrow(/应用参数.*332.*账号.*站点/);
});
