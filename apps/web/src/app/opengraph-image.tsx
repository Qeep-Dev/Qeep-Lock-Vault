import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { qlockSvg } from '@/brand/qlock';

/* Open Graph / X share image (DESIGN_SYSTEM.md section 12.3): 1200x630, navy, no Robinhood marks. */
export const alt = 'QEEP: Qeep it. Even from quantum. A navy padlock shaped like the letter Q.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const font = (p: string) => readFile(path.join(process.cwd(), 'node_modules', p));

export default async function OpengraphImage() {
  const [display, sans] = await Promise.all([
    font('@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-800-normal.woff'),
    font('@fontsource/dm-sans/files/dm-sans-latin-500-normal.woff'),
  ]);
  const mascot = 'data:image/svg+xml;utf8,' + encodeURIComponent(qlockSvg(300, 360));
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', background: '#101D32', padding: '0 80px', fontFamily: 'DM Sans' }}>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ display: 'flex', fontFamily: 'Bricolage', fontSize: 40, color: '#F7F4ED', letterSpacing: '-0.02em', marginBottom: 40 }}>QEEP</div>
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'Bricolage', fontSize: 92, lineHeight: 0.95, color: '#F7F4ED', letterSpacing: '-0.04em' }}>
            <span>Qeep it.</span>
            <span>Even from</span>
            <span style={{ display: 'flex', alignSelf: 'flex-start', borderBottom: '10px solid #F4B544', paddingBottom: 4 }}>quantum.</span>
          </div>
          <div style={{ display: 'flex', marginTop: 40, fontSize: 30, color: '#BCC5D6', maxWidth: 600 }}>
            Hash-based authorization. A withdrawal delay you control.
          </div>
        </div>
        <div style={{ display: 'flex', width: 400, height: 400, borderRadius: 200, background: '#F4B544', alignItems: 'center', justifyContent: 'center' }}>
          <img src={mascot} width={250} height={300} alt="" />
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Bricolage', data: display, weight: 800, style: 'normal' },
        { name: 'DM Sans', data: sans, weight: 500, style: 'normal' },
      ],
    },
  );
}
