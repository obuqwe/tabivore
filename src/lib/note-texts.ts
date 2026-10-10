import type { NoteTexts } from './messages';
import { submitKeyLabel } from './platform';
import { t } from './t';

/** The note dialog's texts in the current language. */
export const noteTexts = (): NoteTexts => ({
  title: t('note.title'),
  placeholder: t('note.placeholder'),
  label: t('note.label'),
  hint: t('note.hint', submitKeyLabel()),
  cancel: t('common.cancel'),
  stash: t('note.stash'),
  saved: t('note.saved'),
  noReply: t('err.noReply'),
  failed: t('err.stashFailed'),
  discard: t('note.discard'),
});
