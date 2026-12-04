/**
 * @file
 *
 * The early preview page: sends a pasted link to `/api/expand` and shows where it leads.
 */

interface ExpandAnswer {
  readonly error?: string;
  readonly stop?: string;
  readonly url?: string;
}

const form = document.querySelector<HTMLFormElement>('#expand-form');
const input = document.querySelector<HTMLInputElement>('#link');
const output = document.querySelector<HTMLOutputElement>('#result');

if (form && input && output) {
  form.addEventListener('submit', (submitEvent) => {
    submitEvent.preventDefault();
    output.textContent = 'Expanding...';
    // eslint-disable-next-line unicorn/prefer-await -- A submit listener cannot be awaited, so the promise is ended here.
    showExpanded(input.value, output).catch(console.error);
  });
}

async function showExpanded(link: string, target: HTMLOutputElement): Promise<void> {
  try {
    const response = await fetch('/api/expand', {
      body: JSON.stringify({ url: link }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const answer = await response.json() as ExpandAnswer;
    target.textContent = answer.error ?? `${answer.url ?? ''} (${answer.stop ?? ''})`;
  } catch {
    target.textContent = 'The helper could not be reached.';
  }
}
