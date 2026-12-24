// Browser checks of the engine bridge (`engines/bridge.js`), the part the
// Godot and Unity modules share: run `npm run build` first, then
// `node test/engines.mjs`. Two tabs drive the bridge with the JSON commands
// an engine sends, against the local mode of the built package.
// Needs Playwright with Chromium installed (not a dependency).

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const dist = new URL('../dist/cdn/', import.meta.url);
const bridge = readFileSync(new URL('../engines/bridge.js', import.meta.url), 'utf8');
const yml = readFileSync(new URL('fixtures/example.yml', import.meta.url), 'utf8');

// The page an engine build would be: it evaluates the bridge as the modules
// do (a string), then talks JSON to it like the engine would.
const html = `<!doctype html><body><script>
(0, eval)(${JSON.stringify(bridge)});
window.events = [];
window.__scrawleeEngine.start(function (text) { events.push(JSON.parse(text)); });
let next = 1;
window.call = function (cmd) {
	const id = next++;
	__scrawleeEngine.post(JSON.stringify(Object.assign({ id }, cmd)));
	return new Promise(function (resolve) {
		const t = setInterval(function () {
			const r = events.find(function (e) { return e.ev === 'result' && e.id === id; });
			if (r) { clearInterval(t); resolve(r); }
		}, 10);
	});
};
window.post = function (cmd) { __scrawleeEngine.post(JSON.stringify(Object.assign({ id: 0 }, cmd))); };
</script></body>`;

const server = createServer((req, res) => {
	const path = new URL(req.url, 'http://x').pathname;
	if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(html);
	if (path === '/scrawlee.yml') return res.writeHead(200, { 'content-type': 'text/yaml' }).end(yml);
	if (path.startsWith('/sdk/')) {
		try {
			const body = readFileSync(new URL(path.slice(5), dist));
			return res.writeHead(200, { 'content-type': 'text/javascript' }).end(body);
		} catch {}
	}
	res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const site = `http://localhost:${server.address().port}`;

const browser = await chromium.launch();
const ctx = await browser.newContext();
const a = await ctx.newPage();
const b = await ctx.newPage();
const errors = [];
for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));
for (const p of [a, b]) {
	await p.goto(`${site}/`);
	// The package from this server, not www.scrawlee.com.
	await p.evaluate((site) => post({ op: 'configure', options: { site, sdk: `${site}/sdk/v1.js` } }), site);
}

const ok = async (p, cmd) => {
	const r = await p.evaluate((c) => call(c), cmd);
	assert.equal(r.ok, true, `${cmd.op}: ${JSON.stringify(r.error)}`);
	return r.value;
};
const fails = async (p, cmd) => {
	const r = await p.evaluate((c) => call(c), cmd);
	assert.equal(r.ok, false, `${cmd.op} should fail`);
	return r.error;
};

// ready: the local mode, with the config read from scrawlee.yml.
let me = await ok(a, { op: 'cloud.ready' });
assert.equal(me.mode, 'local');
assert.equal(me.access, null);
assert.equal(me.config.data.counter.value.write, 'add');
await ok(b, { op: 'cloud.ready' });

// configure after the first call is refused.
assert.equal((await fails(a, { op: 'configure', options: {} })).code, 'invalid');
assert.equal((await fails(a, { op: 'cloud.nope' })).code, 'invalid');

// b follows the counter; a's first write opens the consent panel.
await b.evaluate(() => post({ op: 'cloud.watch', w: 7, name: 'counter', options: {} }));
const added = a.evaluate(() => call({ op: 'cloud.write', name: 'counter', write: 'add', args: [1] }));
await a.locator('[data-scrawlee-local] >> text=Continue').click();
const r = await added;
assert.equal(r.ok, true);
assert.equal(r.value, 1);
await a.waitForFunction(() => events.some((e) => e.ev === 'cloud.access' && e.me.access === 'write'));
await b.waitForFunction(() => events.some((e) => e.ev === 'cloud.watch' && e.w === 7 && e.value === 1));

// Rules and errors come back as codes.
const step = await fails(a, { op: 'cloud.write', name: 'counter', write: 'add', args: [2] });
assert.equal(step.code, 'rule');
assert.equal(step.details.rule, 'step_max');
assert.equal((await fails(a, { op: 'cloud.get', name: 'nope', args: [] })).code, 'unknown_variable');
assert.equal((await fails(a, { op: 'cloud.write', name: 'grid', write: 'set', args: ['1,2', 'q'] })).code, 'invalid');

// Maps, gets, entries, deletes.
assert.equal(await ok(a, { op: 'cloud.write', name: 'grid', write: 'set', args: ['1,2', 'x'] }), 'x');
assert.equal(await ok(a, { op: 'cloud.get', name: 'grid', args: [{ key: '1,2' }] }), 'x');
assert.deepEqual(await ok(a, { op: 'cloud.entries', name: 'grid', options: {} }), { entries: [{ key: '1,2', value: 'x' }], next: null });
await ok(a, { op: 'cloud.write', name: 'grid', write: 'delete', args: ['1,2'] });
assert.deepEqual((await ok(a, { op: 'cloud.entries', name: 'grid', options: {} })).entries, []);

// Own values, objects.
const profile = { level: 3, items: ['a', 'b'] };
assert.deepEqual(await ok(a, { op: 'cloud.write', name: 'profile', write: 'set', args: [profile] }), profile);
assert.deepEqual(await ok(a, { op: 'cloud.get', name: 'profile', args: [] }), profile);

// A ranking; b answers its own consent panel first.
await ok(a, { op: 'cloud.write', name: 'score', write: 'set', args: [50] });
const bScore = b.evaluate(() => call({ op: 'cloud.write', name: 'score', write: 'set', args: [80] }));
await b.locator('[data-scrawlee-local] >> text=Continue').click();
assert.equal((await bScore).ok, true);
const ranking = await ok(a, { op: 'cloud.ranking', name: 'score', options: { limit: 10 } });
assert.deepEqual(
	ranking.entries.map((e) => e.value),
	[80, 50]
);
assert.equal(ranking.me.rank, 2);
assert.equal((await fails(a, { op: 'cloud.write', name: 'score', write: 'set', args: [10] })).details.rule, 'increase');

// unwatch: b stops getting the counter.
await b.evaluate(() => post({ op: 'cloud.unwatch', w: 7 }));
await b.evaluate(() => (events = []));
await ok(a, { op: 'cloud.write', name: 'counter', write: 'add', args: [1] });
await new Promise((r) => setTimeout(r, 300));
assert.equal(await b.evaluate(() => events.filter((e) => e.ev === 'cloud.watch').length), 0);

// A room: join by code, members, state, messages, leave.
const ra = await ok(a, { op: 'cloud.join', kind: 'match', code: 'friends-42' });
assert.equal(ra.code, 'friends-42');
assert.equal(ra.max_members, 4);
assert.equal(ra.members.length, 1);
assert.deepEqual(ra.state, { phase: 0 });
const rb = await ok(b, { op: 'cloud.join', kind: 'match', code: 'friends-42' });
assert.equal(rb.members.length, 2);
await a.waitForFunction((r) => events.some((e) => e.ev === 'cloud.room' && e.r === r && e.event === 'join' && e.members.length === 2), ra.r);

assert.equal(await ok(a, { op: 'cloud.state', r: ra.r, write: 'set', name: 'phase', value: 2 }), 2);
await b.waitForFunction((r) => events.some((e) => e.ev === 'cloud.room' && e.r === r && e.event === 'state' && e.name === 'phase' && e.value === 2), rb.r);
assert.equal((await fails(a, { op: 'cloud.state', r: ra.r, write: 'set', name: 'phase', value: 11 })).code, 'invalid');

await ok(a, { op: 'cloud.send', r: ra.r, type: 'update', data: { a: 1, b: 2.5 } });
await b.waitForFunction(
	(r) => events.some((e) => e.ev === 'cloud.room' && e.r === r && e.event === 'message' && e.type === 'update' && e.data.b === 2.5 && e.from.id),
	rb.r
);
assert.equal((await fails(a, { op: 'cloud.send', r: ra.r, type: 'nope', data: null })).code, 'unknown_message');
assert.equal((await fails(a, { op: 'cloud.send', r: ra.r, type: 'update', data: { a: 'x' } })).code, 'invalid');

await ok(b, { op: 'cloud.leave', r: rb.r });
await a.waitForFunction((r) => events.some((e) => e.ev === 'cloud.room' && e.r === r && e.event === 'leave' && e.members.length === 1), ra.r);
assert.equal((await fails(b, { op: 'cloud.send', r: rb.r, type: 'update', data: { a: 1, b: 1 } })).code, 'not_found');

// The page part, without a Scrawlee page around: settings are accepted, actions are not.
const state = await ok(a, { op: 'page.ready' });
assert.deepEqual(state, { inside: false, fullscreen: false, hud: 'scrawlee', device: 'desktop' });
for (const [what, value] of [['theme', { background: '#fff' }], ['layout', { view: 'wide' }], ['buttons', [{ id: 'go', label: 'Go' }]], ['hud', false], ['title', 'x']]) {
	await ok(a, { op: 'page.set', what, value });
	await ok(a, { op: 'page.set', what, value: null });
}
await ok(a, { op: 'page.block', name: 'b', value: { content: 'text' } });
await ok(a, { op: 'page.reset' });
assert.equal((await fails(a, { op: 'page.set', what: 'configure', value: {} })).code, 'invalid');
assert.equal((await fails(a, { op: 'page.share', text: 'x' })).code, 'unavailable');
assert.equal((await fails(a, { op: 'page.nope' })).code, 'invalid');
await ok(a, { op: 'page.fullscreen' });
await a.waitForFunction(() => events.some((e) => e.ev === 'page.change' && e.state.fullscreen));
await ok(a, { op: 'page.exit_fullscreen' });

// reset_local erases every tab's data.
await ok(a, { op: 'cloud.reset_local' });
assert.equal(await ok(a, { op: 'cloud.get', name: 'counter', args: [] }), 0);

assert.deepEqual(errors, []);
await browser.close();
server.close();
console.log('engine bridge: all checks passed');
