import { AppShell } from '@/components/qeep/AppShell';
import { Boot } from '@/components/qeep/Boot';
import { Dialogs } from '@/components/qeep/Dialogs';
import { Landing } from '@/components/qeep/Landing';
import { QeepRuntime } from '@/components/qeep/QeepRuntime';
import { LAUNCH_HREF } from '@/config/env';
import { landingHtml } from '@/demo/templates';

/*
 * The landing (/) and the demo vault (/demo/<view>) share one document, as in the approved prototype:
 * this layout stays mounted while the runtime switches between them, so the demo state, the Drip in
 * the island chip, and the scroll position on return all behave exactly as before.
 */
export default function QeepLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Boot />
      <Landing html={landingHtml()} launchHref={LAUNCH_HREF} />
      <AppShell />
      <Dialogs />
      {children}
      <QeepRuntime />
    </>
  );
}
