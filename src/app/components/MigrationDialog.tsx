import { useEffect, useId, useRef, useState } from 'react';
import type { Finding } from '../../core/models.js';
import { findingName, planFileName } from '../format.js';
import type { Messages } from '../i18n.js';
import { PlanMarkdown } from '../markdown.js';

interface MigrationDialogProps {
  finding: Finding;
  m: Messages;
  onClose: () => void;
}

type ActionState = 'idle' | 'copied' | 'failed' | 'downloaded' | 'downloadFailed';

/**
 * A modal <dialog>. showModal() gives focus trapping, Escape to close and an
 * inert background natively; focus returns to the opening button on close.
 */
export function MigrationDialog({ finding, m, onClose }: MigrationDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState<ActionState>('idle');
  const fileName = planFileName(finding);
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
      setAction('copied');
    } catch {
      setAction('failed');
    }
  };

  /** Saves the same Markdown that Copy puts on the clipboard, as a .md file. */
  const downloadPlan = () => {
    try {
      const url = URL.createObjectURL(new Blob([finding.migrationPlan], { type: 'text/markdown;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.rel = 'noopener';
      // Inside the modal dialog, so the click is not blocked by the inert background.
      (dialog.current ?? document.body).appendChild(link);
      link.click();
      link.remove();
      // Revoke after the browser has started the download.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setAction('downloaded');
    } catch {
      setAction('downloadFailed');
    }
  };

  const statusText = {
    idle: '',
    copied: m.dialog.copied,
    failed: m.dialog.copyFailed,
    downloaded: m.dialog.downloaded(fileName),
    downloadFailed: m.dialog.downloadFailed,
  }[action];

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
          <button type="button" className="button" onClick={downloadPlan}>{m.dialog.download}</button>
          <button type="button" className="button button--primary" onClick={close}>{m.dialog.close}</button>
        </div>
        <p className="plan__copy-status" role="status">{statusText}</p>
      </div>
    </dialog>
  );
}
