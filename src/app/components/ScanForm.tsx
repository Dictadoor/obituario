import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Messages } from '../i18n.js';
import type { LocalFile } from '../types.js';

interface ScanFormProps {
  m: Messages;
  busy: boolean;
  onGitHub: (url: string) => void;
  onZip: (file: LocalFile) => void;
  onFolder: (files: LocalFile[]) => void;
  onDemo: () => void;
  /** Prefills the repository field, for example from a ?repo= deep link. */
  initialUrl?: string;
}

export function ScanForm({ m, busy, onGitHub, onZip, onFolder, onDemo, initialUrl = '' }: ScanFormProps) {
  const [url, setUrl] = useState(initialUrl);
  const folderInput = useRef<HTMLInputElement>(null);
  const ids = { url: useId(), urlHint: useId(), zip: useId(), folder: useId(), localHint: useId(), demoHint: useId() };

  // React has no typed prop for webkitdirectory; set the attribute directly.
  useEffect(() => {
    folderInput.current?.setAttribute('webkitdirectory', '');
    folderInput.current?.setAttribute('directory', '');
  }, []);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!busy && url.trim() !== '') onGitHub(url.trim());
  };

  const pickZip = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file !== undefined) onZip(file);
  };

  const pickFolder = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length > 0) onFolder(files);
  };

  return (
    <section className="intake" aria-labelledby="intake-heading">
      <h2 id="intake-heading" className="section-title">{m.form.heading}</h2>

      <form className="intake__github" onSubmit={submit} noValidate>
        <label htmlFor={ids.url} className="field-label">{m.form.githubLabel}</label>
        <div className="intake__row intake__row--github">
          <input
            id={ids.url}
            name="repository"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={m.form.githubPlaceholder}
            aria-describedby={ids.urlHint}
            value={url}
            onChange={event => setUrl(event.currentTarget.value)}
            disabled={busy}
          />
          <button type="submit" className="button button--primary" disabled={busy || url.trim() === ''}>
            {m.form.githubSubmit}
          </button>
        </div>
        <p id={ids.urlHint} className="hint">{m.form.githubHint}</p>
      </form>

      <div className="intake__demo">
        <button type="button" className="button" onClick={onDemo} disabled={busy} aria-describedby={ids.demoHint}>
          {m.form.demo}
        </button>
        <p id={ids.demoHint} className="hint">{m.form.demoHint}</p>
      </div>

      <fieldset className="intake__local" disabled={busy}>
        <legend className="field-label">{m.form.localHeading}</legend>
        <div className="intake__row intake__row--files">
          {/* Each hidden input comes right before its visible label, so the CSS
              rule ".visually-hidden-file:focus-visible + .button" draws the focus
              ring on that input's own label. */}
          <input
            id={ids.zip}
            className="visually-hidden-file"
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            aria-describedby={ids.localHint}
            onChange={pickZip}
          />
          <label htmlFor={ids.zip} className="button button--file">{m.form.zipLabel}</label>
          <input
            id={ids.folder}
            ref={folderInput}
            className="visually-hidden-file"
            type="file"
            multiple
            aria-describedby={ids.localHint}
            onChange={pickFolder}
          />
          <label htmlFor={ids.folder} className="button button--file">{m.form.folderLabel}</label>
        </div>
        <p id={ids.localHint} className="hint">{m.form.localHint}</p>
      </fieldset>
    </section>
  );
}
