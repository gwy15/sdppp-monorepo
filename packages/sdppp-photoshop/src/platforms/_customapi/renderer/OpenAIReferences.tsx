import type { WidgetableImagesWidget } from '@sdppp/common/schemas/schemas';
import type { WidgetRenderer } from '@sdppp/widgetable-ui';
import { create } from 'zustand';
import { imageMaskWidgetRouter, WidgetablePhotoshopProvider } from '../../base/widgetable-photoshop';

// Keep the local resource until runOpenAIImage reads its original bytes.
// A selection change must never upload a reference to an external provider.
export async function captureReference(input: unknown) {
    if (!input || typeof input !== 'object' || !('type' in input) || input.type !== 'resource' ||
        !('resourceId' in input) || typeof input.resourceId !== 'string' || !input.resourceId.trim()) {
        throw new Error('Missing Photoshop reference image');
    }
    return input.resourceId.trim();
}

export const useReferenceTransfers = create<number>(() => 0);
export function beginReferenceTransfer() {
    useReferenceTransfers.setState(count => count + 1, true);
    return () => useReferenceTransfers.setState(count => count - 1, true);
}

interface ReferenceProps {
    maxCount: number;
    value?: string[];
    onChange?: (value: string[]) => void;
}

const ReferenceSlots: WidgetRenderer = imageMaskWidgetRouter;

export function OpenAIReferences({ maxCount, value, onChange }: ReferenceProps) {
    const widget: WidgetableImagesWidget = {
        name: 'images', outputType: 'images', uiWeight: 1, options: { maxCount, required: false },
    };
    // The shared selector can emit from a React state updater. Let it finish
    // rendering before notifying the Formily field.
    const updateField = (next: string[]) => queueMicrotask(() => onChange?.(next));
    return (
        <WidgetablePhotoshopProvider>
            <ReferenceSlots
                fieldInfo={{ id: 'openai-image-references', title: 'images', widgets: [widget], uiWeightSum: 1 }}
                widget={widget}
                widgetIndex={0}
                extraOptions={{ selectorKind: 'multi-image', preserveEmptySlots: true }}
                value={value ?? []}
                onValueChange={updateField}
            />
        </WidgetablePhotoshopProvider>
    );
}
