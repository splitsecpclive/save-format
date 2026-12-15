// Re-exports for tests, so a test file reads from one place.
export { child, children, hashKey, keyOf, nameOf, parseContainer, value, values } from '../src/container';
export const MAGIC_TRAILER_FOR_TESTS = 0xbadcadde;
