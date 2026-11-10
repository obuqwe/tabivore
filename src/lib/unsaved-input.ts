/** Fields whose value says nothing the user typed. */
const NOT_TYPED = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

/**
 * Has the user changed a field on this page that is not saved anywhere yet (a draft, a half-filled form)?
 * Auto-archive asks before it closes a tab, because the browser does not tell which tabs are busy.
 * Only the document itself is looked at: fields in other frames cannot be reached from here.
 */
export function hasUnsavedInput(doc: Document = document): boolean {
  for (const field of doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')) {
    if (field.disabled) continue;
    if (field instanceof HTMLSelectElement) {
      if ([...field.options].some((option) => option.selected !== option.defaultSelected)) return true;
      continue;
    }
    if (field instanceof HTMLInputElement) {
      if (NOT_TYPED.has(field.type)) continue;
      if (field.type === 'checkbox' || field.type === 'radio') {
        if (field.checked !== field.defaultChecked) return true;
        continue;
      }
      if (field.type === 'file') {
        if ((field.files?.length ?? 0) > 0) return true;
        continue;
      }
    }
    if (field.value !== field.defaultValue && field.value.trim() !== '') return true;
  }
  // A rich text editor the user is typing into right now.
  const active = doc.activeElement as HTMLElement | null;
  return !!active?.isContentEditable && (active.textContent ?? '').trim() !== '';
}
