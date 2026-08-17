import { installLocalStorageStub } from '@/mode/test-local-storage.js';
import '@testing-library/jest-dom/vitest';

// ── jsdom / Node interop: give every test a real `localStorage` ─────────
//
// Node 22+ defines its own `globalThis.localStorage`, which is inert unless
// the process was started with `--localstorage-file`. It is installed before
// jsdom populates its globals, so jsdom's own Storage never lands and the
// bare identifier `localStorage` resolves to `undefined` in this suite —
// which is neither what a browser does nor what any test means.
//
// Installing the stub once, here, restores browser behaviour for every test
// file. Production code stays defensive about storage regardless (a real
// browser can refuse it in private mode or at quota), so this changes what
// tests can assert, not what the app relies on.
installLocalStorageStub();
