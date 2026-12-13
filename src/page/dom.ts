/**
 * @file
 *
 * Small DOM helpers the screens share.
 */

/**
 * Makes a labelled checkbox.
 *
 * @param text - The label.
 * @param isOn - Whether it starts checked.
 * @param onChange - Called with the new state.
 * @returns The label, holding the checkbox.
 */
export function drawSwitch(text: string, isOn: boolean, onChange: (isOn: boolean) => void): HTMLElement {
  const label = element('label', '', 'switch');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = isOn;
  checkbox.addEventListener('change', () => {
    onChange(checkbox.checked);
  });
  label.append(checkbox, document.createTextNode(` ${text}`));
  return label;
}

/**
 * Makes an element with text, never markup.
 *
 * @param tag - The tag.
 * @param text - Its text.
 * @param className - Its classes, space-separated.
 * @returns The element.
 */
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className = ''): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.textContent = text;

  if (className) {
    created.className = className;
  }

  return created;
}
