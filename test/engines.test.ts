// The engine modules (Scrawlee/godot, Scrawlee/unity, checked out next to
// this repository) embed engines/bridge.js, and the Unity package needs a
// .meta per file: `npm run engines` writes them, this checks it was run.
// Skipped when the two repositories are not there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore: a plain script, without types
import { found, outputs } from '../engines/build.mjs';

test('engine modules are up to date with engines/bridge.js (npm run engines)', { skip: !found && 'Scrawlee/godot and Scrawlee/unity are not checked out next to this repository' }, () => {
	for (const [path, text] of Object.entries(outputs as Record<string, string>)) {
		let current = '';
		try {
			current = readFileSync(path, 'utf8');
		} catch {}
		assert.equal(current, text, `${path} is stale: run npm run engines`);
	}
});
