/**
 * Regenerates the README screenshots from the real app.
 *
 * Expects: the web build served at http://127.0.0.1:8090 and a way to start the
 * mock-mode server (server/dist must be built). Used by .github/workflows/screenshots.yml.
 *
 *   node scripts/screenshots.mjs
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';

const OUT = 'docs/screenshots';
const APP_URL = 'http://127.0.0.1:8090/';

function startServer(tokenDelayMs) {
  const proc = spawn('node', ['server/dist/index.js'], {
    env: { ...process.env, PORT: '8799', LOG_LEVEL: 'warn', MOCK_TOKEN_DELAY_MS: String(tokenDelayMs) },
    stdio: 'inherit',
  });
  return sleep(1500).then(() => proc);
}

async function save(page, name) {
  const png = await page.screenshot();
  await sharp(png).resize({ width: 300 }).webp({ quality: 62, effort: 6 }).toFile(`${OUT}/${name}.webp`);
  console.log(`saved ${name}.webp`);
}

await mkdir(OUT, { recursive: true });
let server = await startServer(15);

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  permissions: ['microphone'],
});
const page = await context.newPage();

try {
  await page.goto(APP_URL);
  await page.waitForSelector('text=Connected', { timeout: 20_000 });
  await page.waitForTimeout(800);
  await save(page, '01-home');

  // Voice path with Chromium's fake microphone.
  const box = await page.getByLabel('Hold to talk').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await save(page, '02-listening');
  await page.mouse.up();
  await page.waitForSelector('text=Hello VoxAI, what can you do?', { timeout: 20_000 });
  await page.waitForTimeout(350);
  await save(page, '03-speaking');
  await page.waitForSelector('text=speech-to-text', { timeout: 20_000 });

  // Barge-in, with the mock model slowed down so there is time to interrupt.
  server.kill();
  server = await startServer(140);
  await page.reload();
  await page.waitForSelector('text=Connected', { timeout: 20_000 });
  const input = page.getByPlaceholder('…or type a message');
  await input.fill('Tell me a long story about Hyderabad');
  await input.press('Enter');
  await page.waitForSelector('[aria-label="Tap to interrupt"]', { timeout: 8_000 });
  await page.waitForTimeout(2600);
  await page.getByLabel('Tap to interrupt').click();
  await page.waitForSelector('text=Interrupted', { timeout: 8_000 });
  await page.waitForTimeout(400);
  await save(page, '05-interrupted');
} finally {
  await browser.close();
  server.kill();
}
