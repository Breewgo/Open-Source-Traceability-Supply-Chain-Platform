/**
 * @jest-environment jsdom
 */

import structuredClonePolyfill from '@ungap/structured-clone';

if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = <T>(
    value: T,
    options?: StructuredSerializeOptions
  ): T => {
    void options;
    return structuredClonePolyfill(value);
  };
}

import 'fake-indexeddb/auto';
import { addTrace } from '../../lib/database.js';

describe('IndexedDB trace storage', () => {
  test('adds a trace successfully', async () => {
    const trace = {
      id: 'test-trace-1',
      productId: 'product-123',
      timestamp: new Date().toISOString(),
    };

    const key = await addTrace(trace);

    expect(key).toBe('test-trace-1');
  });

  test('rejects a trace with a duplicate ID', async () => {
    const trace = {
      id: 'duplicate-trace',
      productId: 'product-123',
      timestamp: new Date().toISOString(),
    };

    await addTrace(trace);

    await expect(addTrace(trace)).rejects.toBeDefined();
  });
});