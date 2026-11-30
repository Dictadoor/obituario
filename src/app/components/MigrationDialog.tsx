import { useEffect, useId, useRef, useState } from 'react';
import type { Finding } from '../../core/models.js';
import { findingName } from '../format.js';
import type { Messages } from '../i18n.js';
import { PlanMarkdown } from '../markdown.js';

interface MigrationDialogProps {
  finding: Finding;
  m: Messages;
  onClose: () => void;
}

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * A modal <dialog>. showModal() gives focus trapping, Escape to close and an
 * inert background natively; focus returns to the opening button on close.
 */
export function MigrationDialog({ finding, m, onClose }: MigrationDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copy, setCopy] = useState<CopyState>('idle');
  const titleId = useId();
  const noteId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return undefined;
    const handleClose = () => closeRef.current();
    element.addEventListener('close', handleClose);
    try {
      if (!element.open) element.showModal();
    } catch {
      // showModal missing or unimplemented: fall back to a non-modal open dialog.
      element.setAttribute('open', '');
    }
    return () => element.removeEventListener('close', handleClose);
  }, []);

  const close = () => {
    const element = dialog.current;
    try {
      // Fires the native "close" event, which calls onClose.
      if (element !== null && element.open) {
        element.close();
        return;
      }
    } catch {
      // close() unimplemented: fall through.
    }
    closeRef.current();
  };

  const copyPlan = async () => {
    try {
      await navigator.clipboard.writeText(finding.migrationPlan);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  };

  return (
    <dialog ref={dialog} className="plan" aria-labelledby={titleId} aria-describedby={noteId}>
      <div className="plan__sheet">
        <h2 id={titleId} className="plan__title">{m.dialog.title(findingName(finding))}</h2>
        <p id={noteId} className="hint">{m.dialog.note}</p>
        <div className="plan__body" lang="en">
          <PlanMarkdown markdown={finding.migrationPlan} />
        </div>
        <div className="plan__actions">
          <button type="button" className="button" onClick={() => void copyPlan()}>{m.dialog.copy}</button>
          <button type="button" className="button button--primary" onClick={close}>{m.dialog.close}</button>
        </div>
        <p className="plan__copy-status" role="status">
          {copy === 'copied' ? m.dialog.copied : copy === 'failed' ? m.dialog.copyFailed : ''}
        </p>
      </div>
    </dialog>
  );
}
