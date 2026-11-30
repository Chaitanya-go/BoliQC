import { beforeEach, describe, expect, it, vi } from 'vitest';

// no audio, speech or extension bridge in the test runner
vi.mock('./voice/feedback', () => ({ playEarcon: () => {}, speak: () => {} }));
vi.mock('./sheetsLink', () => ({ sendRowToSheets: () => {} }));

import { handleUtterance } from './controller';
import { currentRows, useStore } from './store';

const rowById = (id: string) => currentRows(useStore.getState()).find((r) => r.id === id);

describe('open confirmation question', () => {
  beforeEach(() => {
    useStore.getState().clearSheet();
    useStore.getState().setCtx({ machine: 'CNC-03', lot: 'B409' });
  });

  it('chatter keeps the held reading and the question; "haan" then logs it', () => {
    handleUtterance('bore char sau bees point teen', 'demo');
    const held = useStore.getState().pending;
    expect(held?.result.status).toBe('NEEDS_CONFIRMATION');
    expect(rowById(held!.rowId)?.cells.status).toBe('CONFIRM?');

    handleUtterance('chai le aao yaar', 'demo');
    expect(useStore.getState().pending?.rowId).toBe(held!.rowId);
    expect(rowById(held!.rowId)?.cells.status).toBe('CONFIRM?');
    expect(useStore.getState().heard?.status).toBe('IGNORED');

    handleUtterance('haan', 'demo');
    expect(useStore.getState().pending).toBeNull();
    expect(rowById(held!.rowId)?.cells).toMatchObject({ machine: 'CNC-03', lot: 'B409', actual: '42.03' });
  });

  it('a new reading instead of an answer still drops the held one', () => {
    handleUtterance('bore char sau bees point teen', 'demo');
    const held = useStore.getState().pending!;
    handleUtterance('OD 30.01', 'demo');
    expect(rowById(held.rowId)).toBeUndefined();
    expect(useStore.getState().pending).toBeNull();
  });

  it('"nahi" still discards the held reading', () => {
    handleUtterance('bore char sau bees point teen', 'demo');
    const held = useStore.getState().pending!;
    handleUtterance('nahi', 'demo');
    expect(rowById(held.rowId)).toBeUndefined();
    expect(useStore.getState().heard?.status).toBe('CANCELLED');
  });
});
