/*
 * Ported from qeep-v2x1.html (lines 1143-1160) by a one-time HTML-to-JSX conversion.
 * Copy, structure, ids, and classes are kept identical to the approved prototype;
 * the runtime in src/demo/runtime.js drives them exactly as the prototype script did.
 */
export function Boot() {
  return (
    <>
      <div className="boot" id="boot" role="status" aria-label="Loading QEEP">
        <div className="boot__in">
          <div className="boot__stage" id="bootStage">
            <svg viewBox="-180 -200 360 360" aria-hidden="true">
              <circle className="boot__track" cx="0" cy="-22" r="166" />
              <circle className="boot__arc" id="bootArc" cx="0" cy="-22" r="166" pathLength="100" transform="rotate(-90 0 -22)" />
              <circle className="boot__face" cx="0" cy="-22" r="146" />
              <g className="boot__lock">
                <path d="M-44-74v-33a44 44 0 0 1 88 0v33" fill="none" stroke="#15243B" strokeWidth="27" />
                <circle r="66.5" fill="none" stroke="#15243B" strokeWidth="67" />
                <g transform="translate(47.6 55.7) rotate(49.3)">
                  <rect x="-40" y="-15" width="80" height="30" rx="10" fill="#F4B544" />
                </g>
                <g className="boot__eyes">
                  <ellipse cx="-20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA" />
                  <ellipse cx="20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA" />
                  <ellipse className="boot__pupil" cx="-19" cy="-60" rx="4.5" ry="5.6" fill="#101D32" />
                  <ellipse className="boot__pupil" cx="21" cy="-60" rx="4.5" ry="5.6" fill="#101D32" />
                </g>
              </g>
            </svg>
          </div>
          <p className="boot__meta">
            <span>
              Opening the vault
            </span>
            <b className="num" aria-hidden="true">
              <span id="bootPct">
                0
              </span>
              %
            </b>
          </p>
        </div>
      </div>
    </>
  );
}
