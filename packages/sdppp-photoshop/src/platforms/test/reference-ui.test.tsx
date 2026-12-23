// @vitest-environment jsdom
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createForm } from '@formily/core';
import { createSchemaField, FormProvider } from '@formily/react';
import { expect, it, vi } from 'vitest';
import { UploadPassProvider } from '../base/upload-pass-context';
import { OpenAIReferences, beginReferenceTransfer, captureReference, useReferenceTransfers } from '../_customapi/renderer/OpenAIReferences';
import { describeOpenAIImage, DEFAULT_OPENAI_IMAGE_MODEL } from '../_customapi/openai-image';

const mock = vi.hoisted(() => {
    const t = (key: string, opts?: any) => opts?.defaultValue ?? key;
    const listeners = new Set<() => void>();
    const state = { activeDocumentID: 17, selectionBoundary: null as any };
    const mask = vi.fn(async () => ({ resource: 'uxp://file/mask' }));
    let serial = 0;
    const combine = vi.fn(async (params: any) => ({ resource: params.thumbnail ? 'uxp://file/preview' : 'uxp://file/result-' + (++serial) }));
    return { t, state, listeners, mask, combine };
});
vi.mock('@sdppp/common', () => ({
    t: mock.t, useTranslation: () => ({ t: mock.t }),
    sdpppSDK: {
        stores: { PhotoshopStore: {
            getState: () => mock.state,
            subscribe: (fn: () => void) => { mock.listeners.add(fn); return () => mock.listeners.delete(fn); },
        } },
        plugins: { photoshop: { 'fileResource.thumbnail': async () => ({ thumbnail: 'data:image/png;base64,YWJj' }) } },
    },
}));
vi.mock('@sdppp/common/i18n/react', () => ({ useTranslation: () => ({ t: mock.t }) }));
vi.mock('../base/widgetable-photoshop/work-boundary', () => ({ resolveWorkBoundaryContext: () => ({ boundaryParam: 'canvas', imageSize: 2048 }) }));
vi.mock('@sdppp/widgetable-ui', () => ({ useWidgetRenderMeta: () => null }));
vi.mock('@sdppp/formily-widgets', () => ({ SdpppWidgetProvider: React.Fragment }));
vi.mock('@sdppp/resourcing/src/@mainweb/realtime-thumbnail', () => ({ subscribeToRealtimeChanges: () => () => {} }));
vi.mock('@sdppp/resourcing/src/@mainweb/resource-handles', () => ({ mainwebResourceHandleRegistry: { acquire: () => null } }));
vi.mock('@sdppp/resourcing/src/@mainweb/file-resource-actions', () => ({
    createFileResourceByContent: async () => ({ resource: 'uxp://file/canvas' }),
    createFileResourceByMask: mock.mask,
    combineFileResourceByCBM: mock.combine,
}));

it('uses the live Photoshop selection for mask and boundary captures in separate GPT Image slots', async () => {
    window.matchMedia = (() => ({ matches: false, addListener() {}, removeListener() {} })) as any;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const div = document.body.appendChild(document.createElement('div'));
    const root = createRoot(div);
    const form = createForm({ initialValues: { images: [] } });
    const Field = createSchemaField({ components: { OpenAIReferences } });
    const { schema } = describeOpenAIImage(DEFAULT_OPENAI_IMAGE_MODEL);
    const { 'x-decorator': _, ...images } = schema.properties.images;
    const captures = () => mock.combine.mock.calls.map(([args]) => args).filter(args => !args.thumbnail);
    const find = (name: string) => div.querySelectorAll<HTMLButtonElement>('button[aria-label="' + name + '"]');
    try {
        root.render(<UploadPassProvider isolated uploader={captureReference} beginInputTransfer={beginReferenceTransfer}>
            <FormProvider form={form}><Field schema={{type: 'object', properties: { images }}} /></FormProvider>
        </UploadPassProvider>);
        await vi.waitFor(() => expect(find('Add Slot')).toHaveLength(1));
        expect(find('Crop')).toHaveLength(0);
        expect(form.values.images).toEqual([]);
        mock.state.selectionBoundary = { leftDistance: 10, topDistance: 20, rightDistance: 30, bottomDistance: 40, width: 80, height: 90 };
        mock.listeners.forEach(fn => fn());
        await vi.waitFor(() => expect(find('Crop')).toHaveLength(1));
        expect(find('Scan')).toHaveLength(1);
        expect(find('Crop')[0].querySelector('svg.lucide-scissors')).toBeTruthy();
        expect(find('Scan')[0].querySelector('svg.lucide-crop')).toBeTruthy();
        find('Crop')[0].click();
        expect(useReferenceTransfers.getState()).toBeGreaterThan(0);
        await vi.waitFor(() => expect(form.values.images).toEqual(['uxp://file/result-1']));
        expect(mock.mask).toHaveBeenCalledWith(expect.objectContaining({ maskUri: 'uxp://mask/17/selection' }));
        expect(captures()[0].maskUri).toContain('uxp://file/mask');
        find('Add Slot')[0].click();
        await vi.waitFor(() => expect(find('Scan')).toHaveLength(2));
        find('Scan')[1].click();
        await vi.waitFor(() => expect(form.values.images).toEqual(['uxp://file/result-1','uxp://file/result-2']));
        const boundary = new URL(captures()[1].boundaryUri);
        expect(boundary.pathname).toBe('/17/rect');
        for (const [key, value] of Object.entries(mock.state.selectionBoundary)) {
            expect(boundary.searchParams.get(key)).toBe(String(value));
        }
        expect(useReferenceTransfers.getState()).toBe(0);
        mock.state.selectionBoundary = null;
        mock.listeners.forEach(fn => fn());
        await vi.waitFor(() => expect(find('Scan')).toHaveLength(0));
        find('Remove Slot')[0].click();
        await vi.waitFor(() => expect(form.values.images).toEqual(['uxp://file/result-1']));
    } finally {
        root.unmount();
        div.remove();
        vi.unstubAllGlobals();
    }
});
