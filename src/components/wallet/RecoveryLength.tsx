import React from 'react';

export type PhraseStrength = 128 | 256;

/** Choose before generation. Existing wallets always use their original words. */
export default function RecoveryLength({ strength, onChange, disabled }: {
  strength: PhraseStrength;
  onChange: (strength: PhraseStrength) => void;
  disabled: boolean;
}) {
  return (
    <fieldset style={{ marginBlock: 12, padding: 12, minWidth: 0 }}>
      <legend>Recovery phrase length</legend>
      <label>
        <input type="radio" name="phrase-length" checked={strength === 256}
          disabled={disabled} onChange={() => onChange(256)} /> 24 words (recommended)
      </label>
      <label style={{ display: 'block', marginTop: 8 }}>
        <input type="radio" name="phrase-length" checked={strength === 128}
          disabled={disabled} onChange={() => onChange(128)} /> Use 12 words instead
      </label>
    </fieldset>
  );
}
