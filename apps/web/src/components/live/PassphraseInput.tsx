'use client';

import { useState } from 'react';

/** Passphrase field with a show/hide (eye) button. Hidden by default. */
export function PassphraseInput(props: Omit<React.ComponentProps<'input'>, 'type' | 'className'> & { id: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="passin">
      <input {...props} className="input" type={shown ? 'text' : 'password'} spellCheck={false} autoCapitalize="none" autoCorrect="off" />
      <button className="passin__eye" type="button" aria-label={shown ? 'Hide passphrase' : 'Show passphrase'} aria-controls={props.id} onClick={() => setShown(!shown)}>
        <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M4 20 20 4" />}
        </svg>
      </button>
    </div>
  );
}
