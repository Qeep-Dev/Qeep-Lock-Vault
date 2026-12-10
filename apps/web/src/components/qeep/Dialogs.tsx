/*
 * Ported from qeep-v2x1.html (lines 1710-1712) by a one-time HTML-to-JSX conversion.
 * Copy, structure, ids, and classes are kept identical to the approved prototype;
 * the runtime in src/demo/runtime.js drives them exactly as the prototype script did.
 */
export function Dialogs() {
  return (
    <>
      <dialog className="dlg" id="authDialog" aria-labelledby="authTitle">
        <div className="dlg__in" id="authBody" />
      </dialog>
      <dialog className="dlg dlg--danger" id="spillDialog" aria-labelledby="spillTitle">
        <div className="dlg__in" id="spillBody" />
      </dialog>
      <dialog className="dlg" id="resultDialog" aria-labelledby="resultTitle">
        <div className="dlg__in" id="resultBody" />
      </dialog>
    </>
  );
}
