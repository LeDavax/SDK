// Browser checks of the `page` part (run `npm run build` first, then
// `node test/page.mjs`): the app in an iframe talking to a stand-in for the
// Scrawl page, then alone. Needs Playwright with Chromium installed (not a
// dependency).

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const v1 = readFileSync(new URL('../dist/cdn/v1.js', import.meta.url));

function serve(html) {
	const server = createServer((req, res) => {
		const path = new URL(req.url, 'http://x').pathname;
		if (path === '/v1.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(v1);
		if (path === '/icon.svg') return res.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg"/>');
		if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><body><script type="module">${html}</script></body>`);
		res.writeHead(404).end();
	});
	return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

const app = await serve(`
	import { page } from '/v1.js';
	const site = new URLSearchParams(location.search).get('site');
	if (site) page.configure({ site });
	window.page = page;
`);
const appOrigin = `http://localhost:${app.address().port}`;
const site = await serve(`
	const app = ${JSON.stringify(appOrigin)};
	const frame = document.createElement('iframe');
	const state = { inside: true, fullscreen: false, hud: 'scrawlee', device: 'desktop' };
	window.got = [];
	window.post = (m) => frame.contentWindow.postMessage({ ...m, scrawlee: 'page' }, app);
	window.ready = new Promise((r) => (window.open_ = r));
	addEventListener('message', async (e) => {
		if (e.source !== frame.contentWindow || e.origin !== app || e.data?.scrawlee !== 'page') return;
		await ready; // the page may listen late
		const d = e.data;
		if (d.images) d.images = d.images.map(([n, b]) => [n, b.type]);
		got.push(d);
		if (d.t === 'hello') post({ t: 'hello', state });
		else if (d.t === 'share') post({ t: 'error', id: d.id, error: { code: 'not_allowed', message: 'click first' } });
		else if (d.id) post({ t: 'ok', id: d.id });
	});
	frame.src = app + '/?site=' + encodeURIComponent(location.origin);
	document.body.append(frame);
`);

const browser = await chromium.launch();
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(`http://localhost:${site.address().port}/`);
await p.waitForFunction(() => document.querySelector('iframe'));
const f = await (await p.$('iframe')).contentFrame();
await f.waitForFunction(() => window.page);
const sets = () => p.evaluate(() => got.filter((m) => m.t === 'set'));

// Importing it sends nothing; what is asked before the page answers is kept, and goes at once.
await p.waitForTimeout(200);
assert.equal(await p.evaluate(() => got.length), 0);
await f.evaluate(() => {
	window.log = [];
	page.theme({ background: 'rebeccapurple', accent: 'rgb(255 0 0)', image: '/icon.svg' });
	page.layout({ view: 'wide' });
	page.block('a', { title: 'A', content: 'first' });
	page.block('a', { title: 'A', content: [{ type: 'list', items: [{ label: 'x', image: '/icon.svg', onPress: () => log.push('row') }] }] });
	page.buttons([{ label: 'Go', onPress: () => log.push('go') }, { id: 'mine', label: 'Mine' }]);
	page.hud({ background: 'none', right: [{ type: 'button', label: 'Pause', onPress: () => log.push('pause') }] });
	page.on('press', (id) => log.push(id));
});
assert.equal((await sets()).length, 0);
await p.evaluate(() => open_());
await p.waitForFunction(() => got.some((m) => m.t === 'set'));
let [set] = await sets();
assert.deepEqual(set.theme, { background: '#663399', accent: '#ff0000', image: 1 });
assert.deepEqual(set.images, [[1, 'image/svg+xml']], 'an image used twice is sent once');
assert.deepEqual(set.layout, { view: 'wide' });
assert.equal(set.blocks.length, 1);
assert.deepEqual(set.blocks[0].content[0].items[0], { id: 'blocks:0', label: 'x', image: 1 });
assert.deepEqual(set.buttons.map((b) => b.id), ['buttons:0', 'mine']);
assert.equal(set.hud.background, 'none');
assert.equal((await sets()).length, 1, 'changes made together go together');

// Presses reach their function and the event.
await p.evaluate((ids) => ids.forEach((id) => post({ t: 'press', id })), ['buttons:0', 'mine', 'blocks:0', set.hud.right[0].id]);
await f.waitForFunction(() => log.length >= 7);
assert.deepEqual(await f.evaluate(() => log), ['go', 'buttons:0', 'mine', 'row', 'blocks:0', 'pause', set.hud.right[0].id]);

// Only what changed is sent again; images already sent are not.
await f.evaluate(() => page.theme({ background: '#000', image: '/icon.svg' }));
await p.waitForFunction(() => got.filter((m) => m.t === 'set').length === 2);
[, set] = await sets();
assert.deepEqual(set, { scrawlee: 'page', t: 'set', theme: { background: '#000000', image: 1 } });

// Actions: resolved, refused, and full screen after the bar it shows.
await f.evaluate(() => { page.hud(false); return page.fullscreen(); });
const last = await p.evaluate(() => got.slice(-2));
assert.deepEqual([last[0].t, last[0].hud, last[1].t, last[1].hud], ['set', false, 'fullscreen', true]);
assert.equal(await f.evaluate(() => page.share({ text: 'hi' }).catch((e) => `${e.name}:${e.code}`)), 'PageError:not_allowed');
const changed = f.evaluate(() => new Promise((r) => page.on('change', r)));
await p.waitForTimeout(100);
await p.evaluate(() => post({ t: 'state', state: { inside: true, fullscreen: true, hud: 'none', device: 'desktop' } }));
assert.equal((await changed).hud, 'none');
assert.equal(await f.evaluate(() => page.state.fullscreen), true);

// reset gives everything back.
await f.evaluate(() => page.reset());
await p.waitForFunction(() => got.at(-1).t === 'set' && 'title' in got.at(-1));
assert.deepEqual(await p.evaluate(() => got.at(-1)), { scrawlee: 'page', t: 'set', theme: null, layout: null, blocks: null, buttons: null, hud: null, title: null });

// Alone: nothing to change, full screen aside.
await p.goto(`${appOrigin}/`);
await p.waitForFunction(() => window.page);
assert.equal((await p.evaluate(() => page.ready())).inside, false);
assert.equal(await p.evaluate(() => page.toast('x').catch((e) => e.code)), 'unavailable');
await p.evaluate(() => page.theme({ background: '#fff' }));
await p.mouse.click(10, 10);
await p.evaluate(() => page.fullscreen());
await p.waitForFunction(() => page.state.fullscreen);
await p.evaluate(() => page.exitFullscreen());

assert.deepEqual(errors, []);
await browser.close();
app.close();
site.close();
console.log('page: ok');
