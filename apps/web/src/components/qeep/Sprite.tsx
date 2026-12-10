/*
 * Ported from qeep-v2x1.html (lines 1118-1137) by a one-time HTML-to-JSX conversion.
 * Copy, structure, ids, and classes are kept identical to the approved prototype;
 * the runtime in src/demo/runtime.js drives them exactly as the prototype script did.
 */
export function Sprite() {
  return (
    <>
      <svg className="sprite" aria-hidden="true" focusable="false">
        <symbol id="i-arrow-right" viewBox="0 0 24 24">
          <path d="M4.5 12h15M13 5.5l6.5 6.5-6.5 6.5" />
        </symbol>
        <symbol id="i-arrow-left" viewBox="0 0 24 24">
          <path d="M19.5 12h-15M11 5.5 4.5 12l6.5 6.5" />
        </symbol>
        <symbol id="i-clock" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8.6" />
          <path d="M12 7.4V12l3.1 2" />
        </symbol>
        <symbol id="i-check" viewBox="0 0 24 24">
          <path d="m5 12.6 4.4 4.4L19 7.4" />
        </symbol>
        <symbol id="i-x" viewBox="0 0 24 24">
          <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
        </symbol>
        <symbol id="i-key" viewBox="0 0 24 24">
          <circle cx="8" cy="15.5" r="4" />
          <path d="m11 12.6 8.2-8.2M15.8 7.8l2.6 2.6M13.4 10.2l1.8 1.8" />
        </symbol>
        <symbol id="i-vault" viewBox="0 0 24 24">
          <rect x="3.5" y="4.5" width="17" height="14" rx="2.5" />
          <circle cx="12" cy="11.5" r="3" />
          <path d="M12 8.5v-1M7 18.5v1.5M17 18.5v1.5" />
        </symbol>
        <symbol id="i-in" viewBox="0 0 24 24">
          <path d="M12 3.5v11.5M7 10.5l5 5 5-5M5 20.5h14" />
        </symbol>
        <symbol id="i-out" viewBox="0 0 24 24">
          <path d="M12 20.5V9M7 13.5l5-5 5 5M5 3.5h14" />
        </symbol>
        <symbol id="i-shield" viewBox="0 0 24 24">
          <path d="M12 3 5 6v5.2c0 4.4 2.9 8.3 7 9.8 4.1-1.5 7-5.4 7-9.8V6l-7-3Z" />
        </symbol>
        <symbol id="i-copy" viewBox="0 0 24 24">
          <rect x="9" y="9" width="11" height="11" rx="2.2" />
          <path d="M5 15V6.2A2.2 2.2 0 0 1 7.2 4H15" />
        </symbol>
        <symbol id="i-plus" viewBox="0 0 24 24">
          <path d="M12 5v14M5 12h14" />
        </symbol>
        <symbol id="i-alert" viewBox="0 0 24 24">
          <path d="M12 4 21 19.5H3L12 4ZM12 10v4.4M12 17.2v.1" />
        </symbol>
        <symbol id="i-stop" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8.6" />
          <path d="M8.4 12h7.2" />
        </symbol>
        <symbol id="i-people" viewBox="0 0 24 24">
          <circle cx="9" cy="8.5" r="3.2" />
          <path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5M16.5 5.6a3 3 0 0 1 0 5.8M17.6 14.8c1.9.6 3.1 2.2 3.5 4.7" />
        </symbol>
        <symbol id="i-reset" viewBox="0 0 24 24">
          <path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3L19.5 9M19.5 4v5h-5M19.5 12a7.5 7.5 0 0 1-12.8 5.3L4.5 15M4.5 20v-5h5" />
        </symbol>
        <symbol id="i-new" viewBox="0 0 24 24">
          <rect x="4" y="4" width="16" height="16" rx="3.5" />
          <path d="M12 8.5v7M8.5 12h7" />
        </symbol>
        <symbol id="qlock" viewBox="-125 -178 250 300">
          <path d="M-44-74v-33a44 44 0 0 1 88 0v33" fill="none" stroke="#15243B" strokeWidth="27" />
          <circle r="66.5" fill="none" stroke="#15243B" strokeWidth="67" />
          <g transform="translate(47.6 55.7) rotate(49.3)">
            <rect x="-40" y="-15" width="80" height="30" rx="10" fill="#F4B544" />
          </g>
          <ellipse cx="-20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA" />
          <ellipse cx="20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA" />
          <ellipse cx="-19" cy="-60" rx="4.5" ry="5.6" fill="#101D32" />
          <ellipse cx="21" cy="-60" rx="4.5" ry="5.6" fill="#101D32" />
        </symbol>
      </svg>
    </>
  );
}
