// Embeds `engines/bridge.js` in each engine module (`npm run engines`). The
// modules live in their own repositories, checked out next to this one
// (or where SCRAWLEE_GODOT and SCRAWLEE_UNITY point):
// - Godot (github.com/Scrawlee/godot): `addons/scrawlee/bridge_js.gd`, a constant the autoload evaluates;
// - Unity (github.com/Scrawlee/unity): `Runtime/Plugins/WebGL/Scrawlee.jslib`, evaluated by `ScrawleeStart`.
// The bridge goes in as a string, so neither engine's JavaScript
// optimizer renames anything in it. Also writes the `.meta` file of every
// file and folder of the Unity package (Unity cannot write them into a
// package installed from git), with GUIDs derived from the path so they
// never change. `npm test` checks all of it is up to date.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = new URL('./', import.meta.url);
const sdk = fileURLToPath(new URL('../', here));
export const godot = resolve(process.env.SCRAWLEE_GODOT ?? join(sdk, '../godot'));
export const unity = resolve(process.env.SCRAWLEE_UNITY ?? join(sdk, '../unity'));
const source = readFileSync(new URL('bridge.js', here), 'utf8');
if (/[^\x00-\x7f]/.test(source)) throw new Error('engines/bridge.js must be ASCII only');
const literal = JSON.stringify(source);

const header = 'Generated from engines/bridge.js of the scrawlee package (github.com/Scrawlee/SDK, `npm run engines`): edit that file, not this one.';

/** Absolute path to expected text. */
export const outputs = {
	[join(godot, 'addons/scrawlee/bridge_js.gd')]: `extends RefCounted
## ${header}

const SOURCE := ${literal}
`,
	[join(unity, 'Runtime/Plugins/WebGL/Scrawlee.jslib')]: `// ${header}
mergeInto(LibraryManager.library, {
	ScrawleeStart: function (callback) {
		(0, eval)(${literal});
		globalThis['__scrawleeEngine']['start'](function (text) {
			var size = lengthBytesUTF8(text) + 1;
			var buffer = _malloc(size);
			stringToUTF8(text, buffer, size);
			{{{ makeDynCall('vi', 'callback') }}}(buffer);
			_free(buffer);
		});
	},
	ScrawleePost: function (text) {
		globalThis['__scrawleeEngine']['post'](UTF8ToString(text));
	}
});
`
};

// ------------------------------------------------------------ Unity .meta

const guid = (rel) => createHash('md5').update(`com.scrawlee.sdk/${rel}`).digest('hex');
const tail = '  userData: \n  assetBundleName: \n  assetBundleVariant: \n';
const importer = (name) =>
	`${name}:\n  externalObjects: {}\n` +
	(name === 'MonoImporter' ? '  serializedVersion: 2\n  defaultReferences: []\n  executionOrder: 0\n  icon: {instanceID: 0}\n' : '') +
	tail;
const plugin = `PluginImporter:
  externalObjects: {}
  serializedVersion: 2
  iconMap: {}
  executionOrder: {}
  defineConstraints: []
  isPreloaded: 0
  isOverridable: 0
  isExplicitlyReferenced: 0
  validateReferences: 1
  platformData:
  - first:
      Any: 
    second:
      enabled: 0
      settings: {}
  - first:
      Editor: Editor
    second:
      enabled: 0
      settings:
        DefaultValueInitialized: true
  - first:
      WebGL: WebGL
    second:
      enabled: 1
      settings: {}
${tail}`;

function meta(rel, folder) {
	const head = `fileFormatVersion: 2\nguid: ${guid(rel)}\n`;
	if (folder) return `${head}folderAsset: yes\n${importer('DefaultImporter')}`;
	if (rel.endsWith('package.json')) return head + importer('PackageManifestImporter');
	const ext = extname(rel);
	if (ext === '.cs') return head + importer('MonoImporter');
	if (ext === '.asmdef') return head + importer('AssemblyDefinitionImporter');
	if (ext === '.jslib') return head + plugin;
	return head + importer('TextScriptImporter');
}

function walk(dir) {
	for (const name of readdirSync(dir).sort()) {
		if (name.endsWith('.meta') || name.startsWith('.')) continue;
		const full = join(dir, name);
		const folder = statSync(full).isDirectory();
		outputs[full + '.meta'] = meta(relative(unity, full), folder);
		if (folder) walk(full);
	}
}
export const found = existsSync(godot) && existsSync(unity);
if (found) {
	walk(unity);
	// The jslib may not exist yet on the first run.
	outputs[join(unity, 'Runtime/Plugins/WebGL/Scrawlee.jslib.meta')] = meta('Runtime/Plugins/WebGL/Scrawlee.jslib', false);
}

if (import.meta.url === `file://${process.argv[1]}`) {
	if (!found) {
		console.error(`Check out Scrawlee/godot and Scrawlee/unity next to this repository (${godot}, ${unity}), or set SCRAWLEE_GODOT and SCRAWLEE_UNITY.`);
		process.exit(1);
	}
	for (const [path, text] of Object.entries(outputs)) writeFileSync(path, text);
}
