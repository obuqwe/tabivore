import { afterEach, expect, it, vi } from 'vitest';
import { hasUnsavedInput } from '../src/lib/unsaved-input';

afterEach(() => vi.unstubAllGlobals());

const doc = (field: unknown) => ({ querySelectorAll: () => [field], activeElement: null }) as unknown as Document;

it('uses the first enabled option as the initial selection', () => {
  class Select {
    options = [true, false, false].map((disabled) => ({ disabled, defaultSelected: false, closest: () => null }));
    multiple = false;
    size = 1;
    selectedIndex = 1;
  }
  vi.stubGlobal('HTMLSelectElement', Select);
  const select = new Select();
  expect(hasUnsavedInput(doc(select))).toBe(false);
  select.selectedIndex = 2;
  expect(hasUnsavedInput(doc(select))).toBe(true);
});

it.each([['range', '50', '75'], ['color', '#000000', '#ffffff']])('recognizes the initial and edited %s value', (type, initial, changed) => {
  class Input {
    type = type;
    value = initial;
    defaultValue = '';
    hasAttribute() { return false; }
    cloneNode() { return { set value(_value: string) {}, get value() { return initial; } }; }
  }
  vi.stubGlobal('HTMLSelectElement', class {});
  vi.stubGlobal('HTMLInputElement', Input);
  const input = new Input();
  expect(hasUnsavedInput(doc(input))).toBe(false);
  input.value = changed;
  expect(hasUnsavedInput(doc(input))).toBe(true);
});

it.each([['range', '50', '75'], ['color', '#000000', '#ffffff']])('treats an empty value attribute on %s as the browser default', (type, initial, changed) => {
  class Input {
    type = type;
    value = initial;
    defaultValue = '';
    hasAttribute(name: string) { return name === 'value'; }
    cloneNode() { return { set value(_value: string) {}, get value() { return initial; } }; }
  }
  vi.stubGlobal('HTMLSelectElement', class {});
  vi.stubGlobal('HTMLInputElement', Input);
  const input = new Input();
  expect(hasUnsavedInput(doc(input))).toBe(false);
  input.value = changed;
  expect(hasUnsavedInput(doc(input))).toBe(true);
});
