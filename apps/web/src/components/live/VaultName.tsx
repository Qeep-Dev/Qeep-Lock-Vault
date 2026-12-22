'use client';

import { useEffect, useRef, useState } from 'react';
import { getAddress } from 'viem';
import { MAX_NAME, nameHolder, readName, saveName, useVaultName } from '@/vault/names';
import { short } from './kit';

/** The vault's name, or its short address. `prefix` puts "Vault" before the address in running text. */
export function VaultName({ address, prefix }: { address: string; prefix?: boolean }) {
  const name = useVaultName(address);
  if (name) return <>{name}</>;
  return (
    <>
      {prefix && 'Vault '}
      <span className="num">{short(getAddress(address))}</span>
    </>
  );
}

/** Why a name cannot be used, or an empty string. */
export function nameProblem(raw: string, vault?: string): string {
  const holder = nameHolder(raw, vault);
  return holder ? `Vault ${short(getAddress(holder))} already uses this name. Choose another one.` : '';
}

/** Page title of a vault with "Rename" beside it. Enter saves, Escape cancels, an empty name removes it. */
export function VaultTitle({ address }: { address: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const editing = draft !== null;
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) input.current?.select();
    else if (wasEditing.current) pencil.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  function save(e: React.FormEvent) {
    e.preventDefault();
    const taken = nameProblem(draft ?? '', address);
    if (taken) return setErr(taken);
    if (!saveName(address, draft ?? '')) return setErr('This browser did not save the name. Check that site storage is allowed.');
    setErr('');
    setDraft(null);
  }

  return (
    <>
      <div className="vtitle" hidden={editing}>
        <h1 id="viewTitle" tabIndex={-1}>
          <VaultName address={address} prefix />
        </h1>
        <button ref={pencil} className="vtitle__edit" type="button" onClick={() => setDraft(readName(address))} aria-label="Rename vault" title="Rename vault">
          <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4.5 19.5 5.6 15 16 4.6a1.8 1.8 0 0 1 2.5 0l.9.9a1.8 1.8 0 0 1 0 2.5L9 18.4l-4.5 1.1ZM14 6.6l3.4 3.4" />
          </svg>
        </button>
      </div>
      {editing && (
        <form
          className="vtitle__form"
          onSubmit={save}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            setErr('');
            setDraft(null);
          }}
        >
          <label className="field__label" htmlFor="vaultName">
            Vault name
          </label>
          <div className="vtitle__row">
            <input ref={input} className="input" id="vaultName" maxLength={MAX_NAME} autoComplete="off" placeholder="For example, Savings" value={draft} onChange={(e) => (setErr(''), setDraft(e.target.value))} aria-invalid={err ? true : undefined} aria-describedby={err ? 'vaultNameE' : 'vaultNameH'} />
            <button className="btn btn--navy btn--sm" type="submit">
              Save
            </button>
            <button className="btn btn--quiet btn--sm" type="button" onClick={() => (setErr(''), setDraft(null))}>
              Cancel
            </button>
          </div>
          <p className="field__help" id="vaultNameH">
            Only on this device. Leave it empty to show the address.
          </p>
          {err && (
            <p className="field__error" id="vaultNameE" role="alert">
              {err}
            </p>
          )}
        </form>
      )}
    </>
  );
}
