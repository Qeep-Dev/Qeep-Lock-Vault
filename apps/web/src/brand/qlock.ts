/*
 * The QEEP padlock-Q mascot as a standalone SVG string (from the prototype's #qlock symbol).
 * Used for the share image and the app icons. Shape, colors, and proportions are never altered
 * (DESIGN_SYSTEM.md section 9).
 */
export const QLOCK_INNER =
  '<path d="M-44-74v-33a44 44 0 0 1 88 0v33" fill="none" stroke="#15243B" stroke-width="27"/>' +
  '<circle r="66.5" fill="none" stroke="#15243B" stroke-width="67"/>' +
  '<g transform="translate(47.6 55.7) rotate(49.3)"><rect x="-40" y="-15" width="80" height="30" rx="10" fill="#F4B544"/></g>' +
  '<ellipse cx="-20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA"/><ellipse cx="20" cy="-59" rx="9.3" ry="16.5" fill="#FBF6EA"/>' +
  '<ellipse cx="-19" cy="-60" rx="4.5" ry="5.6" fill="#101D32"/><ellipse cx="21" cy="-60" rx="4.5" ry="5.6" fill="#101D32"/>';

export const qlockSvg = (w: number, h: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-125 -178 250 300" width="${w}" height="${h}">${QLOCK_INNER}</svg>`;
