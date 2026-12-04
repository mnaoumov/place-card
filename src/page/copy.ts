/**
 * @file
 *
 * Copy buttons: "Copied" replaces the button text for two seconds, and the copy is announced to screen readers
 * (`docs/design.md` section 8 points 1 and 2).
 */

/**
 * How long a button says "Copied", in milliseconds.
 */
export const COPIED_MS = 2000;

/**
 * Parameters for {@link makeCopyButton}.
 */
export interface MakeCopyButtonParams {
  /**
   * The button's text, such as "Copy".
   */
  readonly caption: string;
  /**
   * Gives the text to copy at the moment of the click.
   */
  readonly getText: () => string;
  /**
   * What is copied, for the screen-reader announcement and the button's accessible name, such as "City".
   */
  readonly what: string;
}

/**
 * The live region copies are announced in.
 */
class Announcer {
  private element: HTMLElement | null = null;

  public announce(message: string): void {
    const { element } = this;

    if (!element) {
      return;
    }

    // Emptying first makes a repeated message announced again.
    element.textContent = '';
    requestAnimationFrame(() => {
      element.textContent = message;
    });
  }

  public setElement(element: HTMLElement): void {
    this.element = element;
  }
}

/**
 * Remembers the timer that puts a button's caption back.
 */
class CaptionTimer {
  private id: null | ReturnType<typeof setTimeout> = null;

  public restart(callback: () => void, delayMs: number): void {
    if (this.id !== null) {
      clearTimeout(this.id);
    }

    this.id = setTimeout(callback, delayMs);
  }
}

const announcer = new Announcer();

/**
 * Announces a message to screen readers.
 *
 * @param message - The message.
 */
export function announce(message: string): void {
  announcer.announce(message);
}

/**
 * Makes a copy button.
 *
 * @param params - What it copies and says.
 * @returns The button.
 */
export function makeCopyButton(params: MakeCopyButtonParams): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy';
  button.textContent = params.caption;
  if (!params.caption.includes(params.what)) {
    button.setAttribute('aria-label', `${params.caption}: ${params.what}`);
  }
  const timer = new CaptionTimer();

  async function copy(): Promise<void> {
    const text = params.getText().trim();

    if (!text) {
      announce(`${params.what} is empty, nothing was copied.`);
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      announce('The browser did not allow copying. Select the text and copy it by hand.');
      return;
    }

    button.textContent = 'Copied ✓';
    button.classList.add('copied');
    announce(`Copied ${params.what}: ${text}`);

    timer.restart(() => {
      button.textContent = params.caption;
      button.classList.remove('copied');
    }, COPIED_MS);
  }

  button.addEventListener('click', () => {
    // eslint-disable-next-line unicorn/prefer-await -- A click listener cannot be awaited, so the promise is ended here.
    copy().catch(console.error);
  });

  return button;
}

/**
 * Sets the live region copies are announced in.
 *
 * @param element - A `role="status"` element.
 */
export function setAnnouncer(element: HTMLElement): void {
  announcer.setElement(element);
}
