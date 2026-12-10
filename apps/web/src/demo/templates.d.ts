/* Types for the template module ported from the prototype (templates.js). */

export interface LandingHtml {
  heroCard: string;
  panel: string;
  preview: string;
  walkScreen: string;
  walkNote: string;
  rosette: string;
  keys: string;
  dialTicks: string;
  social: string;
}

/** Initial landing markup for server rendering (AC-34). */
export function landingHtml(): LandingHtml;
export function heroCardHtml(): string;
export function panelHtml(): string;
export function previewHtml(): string;
export function dialTicksHtml(): string;
export function rosetteHtml(): string;
export function keysHtml(): string;
export function socialHtml(): string;
export function vaultChipHtml(): string;
