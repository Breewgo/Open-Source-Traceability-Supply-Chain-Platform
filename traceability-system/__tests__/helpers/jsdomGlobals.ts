// jsdom leaves out a few Node globals that fake-indexeddb and PGlite need.
import structuredClonePolyfill from "@ungap/structured-clone";
import { TextDecoder, TextEncoder } from "util";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T): T => structuredClonePolyfill(value);
}
if (typeof globalThis.TextEncoder === "undefined") {
  Object.assign(globalThis, { TextEncoder, TextDecoder });
}
