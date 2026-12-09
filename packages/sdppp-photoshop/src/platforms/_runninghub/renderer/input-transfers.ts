import { create } from 'zustand';

// Nested captures and concurrent image slots all belong to the RunningHub form.
export const usePendingInputTransfers = create<number>(() => 0);

export function beginInputTransfer(): () => void {
    usePendingInputTransfers.setState(count => count + 1, true);
    return () => usePendingInputTransfers.setState(count => count - 1, true);
}

export const inputsReady = () => usePendingInputTransfers.getState() === 0;
