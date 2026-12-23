import { useTranslation } from '@sdppp/common';
import { FormProvider, createSchemaField } from '@formily/react';
import {
    FormItem as FormilyFormItem,
    type FormItemProps as FormilyFormItemProps,
    Input as FormilyInput,
    NumberPicker,
    Select as FormilySelect,
    Switch,
    ArrayItems,
    FormLayout,
} from '@formily/antd-v5';
import type { ISchema } from '@formily/json-schema';
import {
    SdpppWidgetDeferredUploadSelector,
    SdpppWidgetUploadSelectorRouter,
} from '@sdppp/formily-widgets';
import { Alert, Flex, Input, Select, Spin } from 'antd';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { UploadPassProvider, useUploadPasses } from '../../base/upload-pass-context';
import { OpenAIReferences, beginReferenceTransfer, captureReference, useReferenceTransfers } from './OpenAIReferences';
import { useTaskExecutionStore } from '../../base/taskExecutionStore';
import { useTaskExecutor } from '../../base/useTaskExecutor';
import './customapi.less';
import { OPENAI_IMAGE_MODELS } from '../openai-image';
import { createTask, customapiStore } from './customapi.store';
import type { WorkflowStatusDescriptor } from '@sdppp/ui-library';
import { SimpleWorkflowControlPanel } from '../../_comfy_frontend/renderer/components/workflow-detail/components/SimpleWorkflowControlPanel';
import '../../base/styles/workflow-controls.less';
import { WrappedSdpppWidgetProvider } from '../../base/widgetable-photoshop';
import { customapiFormStore } from './customapi.formStore';
import { customapiSchemaStore } from './customapi.schemaStore';
import { useCustomApiSchemaForm } from './useCustomApiSchemaForm';

const { Password } = Input;

const FormItem = (props: FormilyFormItemProps & { hidden?: boolean }) => {
    const { description: _description, extra: _extra, hidden, ...rest } = props;
    if (hidden) {
        return (
            <div
                style={{
                    position: 'absolute',
                    left: '-9999px',
                    width: '10px',
                    height: '10px',
                    opacity: 0.01,
                    pointerEvents: 'none',
                }}
            >
                <FormilyFormItem {...rest} />
            </div>
        );
    }
    return <FormilyFormItem {...rest} />;
};

const SchemaField = createSchemaField({
    components: {
        FormItem,
        Input: FormilyInput,
        NumberPicker,
        InputNumber: NumberPicker,
        Select: FormilySelect,
        Switch,
        ArrayItems,
        'Input.TextArea': FormilyInput.TextArea,
        FormLayout,
        OpenAIReferences,
        Upload: SdpppWidgetUploadSelectorRouter,
        UploadSelector: SdpppWidgetUploadSelectorRouter,
        DeferredUploadSelector: SdpppWidgetDeferredUploadSelector,
    },
});

const EMPTY_SCHEMA: ISchema = { type: 'object', properties: {} };

export default function CustomAPIRenderer({ showingPreview }: { showingPreview: boolean }) {
    const uploadResource = useCallback(async (resourceId: string) => {
        return resourceId;
    }, []);

    return (
        <UploadPassProvider isolated uploader={captureReference} beginInputTransfer={beginReferenceTransfer}>
            <WrappedSdpppWidgetProvider uploadResource={uploadResource}>
                <CustomApiContent showingPreview={showingPreview} />
            </WrappedSdpppWidgetProvider>
        </UploadPassProvider>
    );
}

function CustomApiContent({ showingPreview }: { showingPreview: boolean }) {
    const { t } = useTranslation();
    const { apiKey, setApiKey, baseURL, setBaseURL, format, setFormat, selectedModel, setSelectedModel, openaiImageApiKey, setOpenAIImageApiKey } = customapiStore();
    const client = customapiStore(state => state.client);
    const hasClient = Boolean(client);
    const { loadSchema } = useCustomApiSchemaForm();
    const lastSchemaKeyRef = useRef<string>('');

    useEffect(() => {
        const model = selectedModel.trim();
        if (!client || !model) { lastSchemaKeyRef.current = ''; return; }
        const schemaKey = `${format}:${model}`;
        if (lastSchemaKeyRef.current === schemaKey) return;
        lastSchemaKeyRef.current = schemaKey;
        void loadSchema(model);
    }, [client, format, loadSchema, selectedModel]);

    return (
        <Flex className="customapi-renderer" vertical gap={8}>
            {!showingPreview ? (
                <Flex gap={8} vertical>
                    <Flex gap={8}>
                        <Select
                            value={format}
                            onChange={(v) => setFormat(v as any)}
                            options={[
                                { label: 'Google format', value: 'google' },
                                { label: 'OpenAI format (legacy)', value: 'openai' },
                                { label: 'OpenAI GPT Image 2.6', value: 'openai-image' },
                            ]}
                            style={{ flex: format === 'openai-image' ? 1 : 3 }}
                        />
                        {format !== 'openai-image' && <Input
                            placeholder={t('google.baseurl_placeholder', 'Base URL')}
                            value={baseURL ?? ''}
                            onChange={(e) => setBaseURL((e?.target?.value ?? '').toString())}
                            style={{ flex: 7 }}
                        />}
                    </Flex>
                    <Password
                        placeholder={format === 'google' ? t('google.apikey_placeholder', 'Enter Google API Key') : 'Enter OpenAI API Key'}
                        value={format === 'openai-image' ? openaiImageApiKey : apiKey ?? ''}
                        onChange={(e) => (format === 'openai-image' ? setOpenAIImageApiKey : setApiKey)((e?.target?.value ?? '').toString())}
                    />
                    {format === 'openai-image' ? (
                        <Select value={selectedModel} onChange={setSelectedModel} options={[...OPENAI_IMAGE_MODELS]} />
                    ) : <Input
                        placeholder={format === 'google' ? 'gemini-2.5-flash-image-preview' : 'edits / generations / variations'}
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                    />}
                </Flex>
            ) : null}

            <Flex gap={8} vertical>
                {hasClient && <CustomApiFormPanel />}
            </Flex>
        </Flex>
    );
}

function CustomApiFormPanel() {
    const { t } = useTranslation();
    const { format, selectedModel } = customapiStore();
    const { waitAllUploadPasses } = useUploadPasses();
    const capturing = useReferenceTransfers(count => count > 0);
    const runningTasks = customapiStore((state) => state.runningTasks);
    const form = customapiFormStore(state => state.form);
    const currentValues = customapiFormStore(state => state.currentValues);
    const schema = customapiSchemaStore(state => state.schema);
    const schemaError = customapiSchemaStore(state => state.schemaError);
    const schemaMetadata = customapiSchemaStore(state => state.metadata);
    const loadingSchema = customapiSchemaStore(state => state.loadingSchema);
    const progressMessage = useTaskExecutionStore(state => state.progressMessage);
    const runError = useTaskExecutionStore(state => state.runError);

    const normalizeOpenAiInputs = useCallback((values: Record<string, any>) => {
        const nextValues = { ...values };
        ['image', 'mask'].forEach((key) => {
            const raw = nextValues[key];
            if (Array.isArray(raw)) {
                nextValues[key] = raw[0] ?? '';
            }
        });
        return nextValues;
    }, []);

    const { handleRun, handleCancel, isRunning, canCancel } = useTaskExecutor({
        selectedModel: selectedModel,
        currentValues,
        getCurrentValues: () => customapiFormStore.getState().currentValues,
        createTask,
        runningTasks,
        beforeCreateTaskHook: (values) => {
            // Keep empty slots in the UI so later references do not move on clear.
            if (format === 'openai-image' && Array.isArray(values.images)) {
                return { ...values, images: values.images.filter((image: unknown) => image !== '') };
            }
            if (format === 'openai') {
                return normalizeOpenAiInputs(values);
            }
            return values;
        },
        templateCancelable: false,
        canSubmit: () => {
            const current = customapiStore.getState();
            const schemaState = customapiSchemaStore.getState();
            if (format === 'openai-image' && useReferenceTransfers.getState() > 0) return false;
            return current.format === format && current.selectedModel === selectedModel && !!current.client &&
                !schemaState.loadingSchema && !!schemaState.schema && !schemaState.schemaError &&
                schemaState.metadata?.model === selectedModel.trim() && schemaState.metadata?.format === format;
        },
    });

    const handleRunWithSubmit = useCallback(async () => {
        if (!selectedModel) return;
        try {
            if (format === 'openai-image') {
                if (useReferenceTransfers.getState() > 0) return;
                await waitAllUploadPasses();
            }
            const submitResult = await form.submit();
            if (submitResult === false) {
                return;
            }
            const submittedValues =
                submitResult && typeof submitResult === 'object'
                    ? (submitResult as Record<string, any>)
                    : { ...form.values };
            form.setValues(submittedValues);
            customapiFormStore.getState().setCurrentValues(submittedValues);
            customapiStore.getState().setCurrentValues(submittedValues);
            await handleRun();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            useTaskExecutionStore.getState().setRunError(message);
        }
    }, [form, format, handleRun, selectedModel, waitAllUploadPasses]);

    const translate = t as unknown as (key: string, options?: Record<string, unknown>) => string;

    const status = useMemo<WorkflowStatusDescriptor>(() => {
        if (runError) return { type: 'error', message: runError };
        if (progressMessage) return { type: 'uploading', message: progressMessage };
        if (loadingSchema) return { type: 'uploading', message: translate('google.loading', { defaultMessage: 'Loading...' }) };
        if (schemaError) return { type: 'error', message: schemaError };
        if (isRunning) return { type: 'uploading', message: translate('google.generating', { defaultMessage: 'Generating...' }) };
        return { type: 'empty' };
    }, [isRunning, loadingSchema, progressMessage, runError, schemaError, translate]);

    return (
        <>
            <SimpleWorkflowControlPanel
                headerCenter={format === 'openai-image' ? undefined : (
                    <Flex align="center" justify="center" style={{ width: '100%', color: 'var(--sdppp-host-text-color-secondary)', fontSize: 12 }}>
                        <span style={{ fontWeight: 500, marginRight: 6 }}>{translate('google.model_label', { defaultMessage: 'Model' })}:</span>
                        <span style={{ color: 'var(--sdppp-host-text-color)', fontWeight: 600 }}>
                            {selectedModel || translate('google.model_placeholder', { defaultMessage: 'Select a model' })}
                        </span>
                    </Flex>
                )}
                runTooltip={translate('google.generate', { defaultMessage: 'Generate' })}
                runDisabled={(format === 'openai-image' && capturing) || isRunning || !selectedModel || loadingSchema || !schema || !!schemaError || schemaMetadata?.model !== selectedModel.trim() || schemaMetadata?.format !== format}
                onRun={handleRunWithSubmit}
                status={status}
            />
            <CustomApiForm />
        </>
    );
}

function CustomApiForm() {
    const { t } = useTranslation();
    const form = customapiFormStore(state => state.form);
    const schema = customapiSchemaStore(state => state.schema);
    const loadingSchema = customapiSchemaStore(state => state.loadingSchema);
    const schemaError = customapiSchemaStore(state => state.schemaError);

    if (loadingSchema) {
        return (
            <Flex align="center" justify="center" style={{ minHeight: 160 }}>
                <Spin tip={t('common.loading', { defaultValue: 'Loading...' })} />
            </Flex>
        );
    }

    if (schemaError) {
        return (
            <Alert
                message={t('common.error')}
                description={schemaError}
                type="error"
                showIcon
            />
        );
    }

    if (!schema) {
        return (
            <Alert
                message={t('taskrouter.no_schema', { defaultValue: 'Please select a model first' })}
                type="info"
                showIcon
            />
        );
    }

    return (
        <div style={{ overflow: 'auto', paddingRight: 4 }}>
            <FormProvider form={form}>
                <FormLayout layout="vertical" labelAlign="left" feedbackLayout="terse" colon={false}>
                    <SchemaField schema={schema ?? EMPTY_SCHEMA} />
                </FormLayout>
            </FormProvider>
        </div>
    );
}
