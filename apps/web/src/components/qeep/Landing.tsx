import type { LandingHtml } from '@/demo/templates';
import { Band, Faq, Footer, ForWhom, Honest, Island, Outro, Portal, Roadmap, Roles, Safeguards, Tech, Walkthrough, Why } from './LandingSections';

/* The landing page, in the approved section order (DESIGN_SYSTEM.md section 12.1). */
export function Landing({ html, launchHref }: { html: LandingHtml; launchHref: string }) {
  return (
    <div id="site">
      <div className="fxlayer" id="fxLayer" aria-hidden="true">
        <canvas className="mcanvas" id="mascotCanvas" data-mode="fixed" />
      </div>
      <Island launchHref={launchHref} />
      <main id="main" tabIndex={-1}>
        <Portal html={html} />
        <Roles />
        <Why />
        <ForWhom />
        <Safeguards html={html} />
        <Walkthrough html={html} />
        <Band />
        <Tech />
        <Honest />
        <Roadmap />
        <Faq />
        <Outro launchHref={launchHref} />
      </main>
      <Footer html={html} />
    </div>
  );
}
