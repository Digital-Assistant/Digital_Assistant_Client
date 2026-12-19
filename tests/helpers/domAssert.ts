// Cheap assertions for DOM elements.
//
// `assert.equal(element, null)` and `assert.equal(a, b)` on two rendered elements pass cheaply, but
// when they FAIL node inspects both values and diffs them: a DOM element of React Testing Library
// carries its React fiber tree, so the diff takes more than 12 GB of memory and the real message is
// lost. These helpers compare by identity and put only a short description of the element in the
// message. Use them for every element in a failing-prone comparison.
import { AssertionError } from 'node:assert';

/** A short description of an element: tag, role, aria-label and the first 40 characters of text. */
export function describeElement(value: unknown): string {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (typeof value !== 'object') return String(value);
    const node = value as Partial<Element> & { nodeType?: number };
    if (node.nodeType !== 1 || typeof node.tagName !== 'string') {
        return `[${Object.prototype.toString.call(value).slice(8, -1)}]`;
    }
    const parts = [node.tagName.toLowerCase()];
    const role = node.getAttribute?.('role');
    if (role) parts.push(`role="${role}"`);
    const label = node.getAttribute?.('aria-label');
    if (label) parts.push(`aria-label="${label}"`);
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) {
        parts.push(`text="${text.slice(0, 40)}${text.length > 40 ? '…' : ''}"`);
    }
    return `<${parts.join(' ')}>`;
}

/** Asserts that a `queryBy...` found nothing. On failure the message names the element it found. */
export function assertAbsent(element: unknown, message?: string): void {
    if (element === null || element === undefined) return;
    throw new AssertionError({
        message: `${message ? message + ': ' : ''}expected no element, found ${describeElement(element)}`,
        // Plain strings: node must not inspect or diff the element.
        actual: describeElement(element),
        expected: 'null',
        operator: 'assertAbsent',
    });
}

/** Asserts that two values are the same element (identity). The message describes both in short. */
export function assertSameElement(
    actual: unknown,
    expected: unknown,
    message?: string,
): void {
    if (actual === expected) return;
    throw new AssertionError({
        message: `${message ? message + ': ' : ''}expected ${describeElement(expected)}, got ${describeElement(actual)}`,
        actual: describeElement(actual),
        expected: describeElement(expected),
        operator: 'assertSameElement',
    });
}
