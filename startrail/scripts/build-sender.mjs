import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
if (process.platform === 'darwin') {
  mkdirSync('desktop-dist', { recursive: true });
  const diagnostic =
    process.env.STARTRAIL_TEST_HANDOFF === '1' && !!process.env.STARTRAIL_DESKTOP_HOME;
  execFileSync(
    'swiftc',
    [
      '-O',
      ...(diagnostic ? ['-D', 'HANDOFF_TEST'] : []),
      'desktop/skydive.swift',
      '-o',
      'desktop-dist/startrail-skydive',
    ],
    { stdio: 'inherit' },
  );
}
