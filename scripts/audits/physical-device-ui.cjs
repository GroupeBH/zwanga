/* global __dirname */
// Only the two explicitly authorized test phones and the Zwanga package.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const serials = { tecno: '105781538O004708', vivo: '25aa6d35' };
const device = process.argv[2], action = process.argv[3];
if (!serials[device]) throw Error('Explicit test device required');
const run = (...args) => execFileSync('adb', ['-s', serials[device], ...args], { timeout: 20000, windowsHide: true });
if (action === 'capture') {
  const target = path.resolve(__dirname, `../../.expo/physical-e2e-2026-12-08-${device}.png`);
  fs.writeFileSync(target, run('exec-out', 'screencap', '-p'));
  console.log(JSON.stringify({device,capture:target}));
} else if (action === 'nodes') {
  const remote = '/sdcard/zwanga-physical-audit.xml';
  try {
    run('shell', 'uiautomator', 'dump', remote);
    const xml = run('shell', 'cat', remote).toString('utf8');
    const nodes = [...xml.matchAll(/<node\b[^>]*>/g)].map(m => Object.fromEntries(
      [...m[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(a=>[a[1],a[2]])))
      .filter(n=>n.package==='com.zwanga'&&(n.text||n['content-desc']||n.class==='android.widget.EditText'));
    console.log(JSON.stringify(nodes.map(n=>({text:n.text,label:n['content-desc'],bounds:n.bounds,clickable:n.clickable,enabled:n.enabled})),null,2));
  } finally { run('shell','rm','-f',remote); }
} else throw Error('Use capture or nodes');
