import { describe, expect, it } from 'vitest';
import { createDialogStack, tabTarget } from './dialog-focus';

const el = (name: string) => ({ name });

describe('tabTarget', () => {
  const container = el('janela');
  const [a, b, c] = [el('a'), el('b'), el('c')];

  it('leaves the browser alone while the focus is in the middle of the dialog', () => {
    expect(tabTarget([a, b, c], b, container, false)).toBeNull();
    expect(tabTarget([a, b, c], b, container, true)).toBeNull();
    expect(tabTarget([a, b, c], a, container, false)).toBeNull();
    expect(tabTarget([a, b, c], c, container, true)).toBeNull();
  });
  it('wraps Tab from the last control to the first, and Shift+Tab the other way', () => {
    expect(tabTarget([a, b, c], c, container, false)).toBe(a);
    expect(tabTarget([a, b, c], a, container, true)).toBe(c);
  });
  it('brings the focus back in when it is on the dialog itself or outside it', () => {
    expect(tabTarget([a, b, c], container, container, false)).toBe(a);
    expect(tabTarget([a, b, c], container, container, true)).toBe(c);
    expect(tabTarget([a, b, c], null, container, false)).toBe(a);
    expect(tabTarget([a, b, c], el('fora'), container, true)).toBe(c);
  });
  it('keeps the focus on the dialog when it has nothing focusable', () => {
    expect(tabTarget([], container, container, false)).toBe(container);
    expect(tabTarget([], null, container, true)).toBe(container);
  });
  it('wraps onto itself with a single control', () => {
    expect(tabTarget([a], a, container, false)).toBe(a);
    expect(tabTarget([a], a, container, true)).toBe(a);
  });
});

describe('createDialogStack', () => {
  it('only the most recently opened dialog is on top', () => {
    const stack = createDialogStack();
    const outer = Symbol('outer'); const inner = Symbol('inner');
    stack.push(outer);
    expect(stack.isTop(outer)).toBe(true);
    stack.push(inner);
    expect(stack.isTop(outer)).toBe(false);
    expect(stack.isTop(inner)).toBe(true);
    stack.remove(inner);
    expect(stack.isTop(outer)).toBe(true);
  });
  it('removing a dialog that is not on top keeps the order of the others', () => {
    const stack = createDialogStack();
    const [one, two, three] = [Symbol('1'), Symbol('2'), Symbol('3')];
    stack.push(one); stack.push(two); stack.push(three);
    stack.remove(two);
    expect(stack.isTop(three)).toBe(true);
    stack.remove(three);
    expect(stack.isTop(one)).toBe(true);
  });
  it('is not top when empty or unknown, and ignores removing twice', () => {
    const stack = createDialogStack();
    const id = Symbol('x');
    expect(stack.isTop(id)).toBe(false);
    stack.remove(id);
    stack.push(id); stack.remove(id); stack.remove(id);
    expect(stack.isTop(id)).toBe(false);
  });
});
