/** Open dialogs, topmost last. Only the topmost one reacts to the keyboard. */
const stack: HTMLElement[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard behaviour for a dialog: focus moves in, Tab stays inside, Escape
 * closes the topmost dialog only, and focus returns to where it was.
 */
export function modal(node: HTMLElement, onClose: () => void) {
  const opener = document.activeElement as HTMLElement | null;
  let close = onClose;
  stack.push(node);
  if (!node.hasAttribute('tabindex')) node.tabIndex = -1;
  node.style.outline = 'none';
  if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });

  function onKeyDown(event: KeyboardEvent) {
    if (stack[stack.length - 1] !== node) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
      return;
    }
    if (event.key !== 'Tab') return;

    const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const outside = !node.contains(active) || active === node;
    if (event.shiftKey && (active === first || outside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || outside)) {
      event.preventDefault();
      first.focus();
    }
  }

  window.addEventListener('keydown', onKeyDown, true);

  return {
    update(next: () => void) {
      close = next;
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown, true);
      stack.splice(stack.indexOf(node), 1);
      opener?.focus?.({ preventScroll: true });
    }
  };
}
