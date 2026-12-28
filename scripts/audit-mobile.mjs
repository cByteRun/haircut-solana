import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.env.MOBILE_AUDIT_URL ?? 'http://127.0.0.1:5173';
const output = process.env.MOBILE_AUDIT_OUTPUT ?? '.audit/mobile-after';
const routes = process.env.MOBILE_AUDIT_ROUTES?.split(',') ?? ['cases', 'case', 'wallet', 'method'];
const sizes = process.env.MOBILE_AUDIT_SIZES?.split(',').map((size) => size.split('x').map(Number)) ?? [[360, 800], [390, 844], [1440, 900]];
const profile = await mkdtemp(join(tmpdir(), 'haircut-mobile-'));
const chrome = spawn(process.env.CHROME_BIN ?? 'google-chrome', [
  '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
let socket;

async function until(read, message) {
  for (let i = 0; i < 120; i++) {
    const value = await read();
    if (value) return value;
    await sleep(250);
  }
  throw new Error(message);
}

function inspect() {
  const clipping = [];
  const small = [];
  const fixed = [];
  const wide = [];
  const verticalScroll = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const styles = new Map();
  function style(element) {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.textContent.trim();
    if (!value) continue;
    const element = node.parentElement;
    if (element.closest('script,style,title,desc,[aria-hidden="true"],.sr-only')) continue;
    if (style(element).visibility !== 'visible') continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()].filter(({ width, height }) => width > 1 && height > 1);
    if (!boxes.length) continue;
    let contained = false;
    let clippedText = false;
    for (let ancestor = element; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
      const computed = style(ancestor);
      if (['auto', 'scroll'].includes(computed.overflowX) && ancestor.scrollWidth > ancestor.clientWidth) {
        const bounds = ancestor.getBoundingClientRect();
        contained ||= bounds.left >= -1 && bounds.right <= innerWidth + 1;
      }
      if (computed.textOverflow === 'ellipsis' || (parseInt(computed.webkitLineClamp, 10) > 0)) clippedText = true;
    }
    const label = { text: value.slice(0, 80), element: element.className.baseVal ?? element.className };
    const svg = element.closest('svg');
    const matrix = svg && element instanceof SVGGraphicsElement ? element.getScreenCTM() : null;
    const scale = matrix ? Math.hypot(matrix.c, matrix.d) : 1;
    const font = parseFloat(style(element).fontSize) * scale;
    if (font < 10.95) small.push({ ...label, font: Math.round(font * 10) / 10 });
    if (!contained && !clippedText && boxes.some(({ left, right }) => left < -1 || right > innerWidth + 1)) clipping.push(label);
  }
  for (const element of document.querySelectorAll('body *')) {
    const computed = style(element);
    const bounds = element.getBoundingClientRect();
    if (bounds.width && bounds.right > innerWidth + 1 && !element.closest('nav, [data-slot=table-container], .overflow-x-auto, [aria-hidden=true]')) {
      wide.push({ class: element.className.baseVal ?? element.className, right: Math.round(bounds.right), text: element.textContent.trim().slice(0, 55) });
    }
    if (element.closest('main') && ['auto', 'scroll'].includes(computed.overflowY) && element.scrollHeight > element.clientHeight + 1 && bounds.width && bounds.height) {
      verticalScroll.push({ class: element.className.baseVal ?? element.className, text: element.textContent.trim().slice(0, 55) });
    }
    if (computed.position !== 'fixed' || computed.bottom === 'auto') continue;
    const rect = element.getBoundingClientRect();
    if (rect.width && rect.height && rect.top >= innerHeight / 2 && rect.bottom >= innerHeight - 2) fixed.push(element.className);
  }
  return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
    clippingCount: clipping.length, smallCount: small.length, clipping: clipping.slice(0, 15), small: small.slice(0, 12), wide: wide.slice(0, 12), fixed, verticalScroll };
}

try {
  const active = await until(() => readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => null), 'Chrome did not start');
  const port = active.split('\n')[0];
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
  socket = new WebSocket(targets.find((entry) => entry.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  let id = 0;
  let onRequestPaused;
  socket.onmessage = ({ data }) => {
    const response = JSON.parse(data);
    if (response.method === 'Fetch.requestPaused') {
      if (onRequestPaused) void onRequestPaused(response.params);
      return;
    }
    const callbacks = pending.get(response.id);
    if (!callbacks) return;
    pending.delete(response.id);
    if (response.error) callbacks.reject(new Error(response.error.message));
    else callbacks.resolve(response.result);
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? expression);
    return result.value;
  }
  await mkdir(output, { recursive: true });
  await cdp('Page.enable');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const report = [];
  for (const route of routes) {
    for (const [width, height] of sizes) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, mobile: width < 1024, deviceScaleFactor: 1 });
      const { errorText } = await cdp('Page.navigate', { url: `${base}/${route}` });
      if (errorText) throw new Error(errorText);
      const name = route.split(/[/?]/)[0];
      await until(() => evaluate(`location.pathname.startsWith('/${name}') && !!document.querySelector('main h1') && !document.querySelector('main [aria-busy=true]')`).catch(() => false),
        `Screen did not load: ${route}`);
      await evaluate('document.fonts.ready.then(() => true)');
      await sleep(900);
      if (name === 'wallet' && process.env.MOBILE_AUDIT_SAMPLE_WALLET === '1') {
        await evaluate("[...document.querySelectorAll('main button')].find((button) => button.textContent.includes('$DOOM')).click()");
        await until(() => evaluate("!!document.querySelector('main ul.panel')"), 'The sample wallet did not load');
        await sleep(1500);
      }
      const entry = { route, viewport: `${width}x${height}`, ...await evaluate(`(${inspect})()`) };
      const { cssContentSize } = await cdp('Page.getLayoutMetrics');
      const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: process.env.MOBILE_AUDIT_FIRST_SCREEN ? height : Math.min(cssContentSize.height, 6000), scale: 1 } });
      await writeFile(join(output, `${name}-${entry.viewport}.png`), Buffer.from(shot.data, 'base64'));
      report.push(entry);
      console.log(route, entry.viewport, `scroll ${entry.scrollWidth}`, `clipped ${entry.clippingCount}`, `small text ${entry.smallCount}`);
    }
  }
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  if (report.some((entry) => entry.scrollWidth > entry.width || entry.clippingCount)) process.exitCode = 1;
} finally {
  socket?.close();
  if (chrome.kill()) await new Promise((resolve) => chrome.once('exit', resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
