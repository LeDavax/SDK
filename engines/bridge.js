// The page side of the Scrawlee SDKs for game engines (Godot, Unity): a
// small relay between a game engine's web build and the `scrawlee` package.
// The engine sends JSON commands with `post(text)`; answers and events come
// back as JSON text through the function given to `start(send)`. Each part
// of the package has its own commands and events, prefixed with its name
// (`cloud.`), so other parts go next to it.
//
// `npm run engines` embeds this file as a string in each module
// (`engines/godot/addons/scrawlee/bridge_js.gd`, the Unity `.jslib`): the
// engine evaluates it in the page, so no build step of the engine renames
// anything in it. Plain ES2017, ASCII only.
//
// Commands: {id, op, ...}: `configure` (first), then the cloud's
// `cloud.<name>` (writes name theirs in `write`: set, add, delete). Every
// command gets {ev: 'result', id, ok, value} or
// {ev: 'result', id, ok: false, error: {code, message, details, retry_after}}.
// Cloud events: {ev: 'cloud.status', status}, {ev: 'cloud.access', me},
// {ev: 'cloud.erased'}, {ev: 'cloud.error', error},
// {ev: 'cloud.watch', w, value, change}, {ev: 'cloud.room', r, event, ...}.
(function () {
	if (globalThis.__scrawleeEngine) return;

	var send = function () {};
	var options = {};
	var loading = null;
	var watches = new Map();
	var rooms = new Map();
	var nextRoom = 1;

	function out(o) {
		var text;
		try {
			text = JSON.stringify(o, function (k, v) {
				return v === undefined ? null : v;
			});
		} catch (e) {
			console.error('[scrawlee] engine bridge: cannot encode', e);
			return;
		}
		try {
			send(text);
		} catch (e) {
			console.error(e);
		}
	}

	function wireError(e) {
		if (e && typeof e.code === 'string') {
			return { code: e.code, message: String(e.message), details: e.details || null, retry_after: e.retryAfter === undefined ? null : e.retryAfter };
		}
		return { code: 'unavailable', message: String((e && e.message) || e), details: null, retry_after: null };
	}

	function load() {
		if (loading) return loading;
		var site = String(options.site || 'https://www.scrawlee.com').replace(/\/+$/, '');
		var url = options.sdk || site + '/sdk/v1.js';
		loading = import(url).then(function (m) {
			var cloud = m.cloud;
			var o = {};
			['mode', 'site', 'scrawl', 'config', 'timeout'].forEach(function (k) {
				if (options[k] !== undefined && options[k] !== null && options[k] !== '') o[k] = options[k];
			});
			cloud.configure(o);
			cloud.on('status', function (s) {
				out({ ev: 'cloud.status', status: s });
			});
			cloud.on('access', function (me) {
				out({ ev: 'cloud.access', me: me });
			});
			cloud.on('erased', function () {
				out({ ev: 'cloud.erased' });
			});
			cloud.on('error', function (e) {
				out({ ev: 'cloud.error', error: wireError(e) });
			});
			return m;
		});
		loading.catch(function () {
			loading = null;
		});
		return loading;
	}

	function snapshot(r, room) {
		return { r: r, id: room.id, kind: room.kind, code: room.code, max_members: room.maxMembers, members: room.members, me: room.me, state: room.state.all() };
	}

	function follow(r, room) {
		rooms.set(r, room);
		['join', 'leave'].forEach(function (event) {
			room.on(event, function (member) {
				out({ ev: 'cloud.room', r: r, event: event, member: member, members: room.members });
			});
		});
		room.on('state', function (name, value) {
			out({ ev: 'cloud.room', r: r, event: 'state', name: name, value: value });
		});
		room.on('reset', function () {
			out({ ev: 'cloud.room', r: r, event: 'reset', room: snapshot(r, room) });
		});
		room.on('error', function (e) {
			out({ ev: 'cloud.room', r: r, event: 'error', error: wireError(e) });
		});
		room.on('message', function (type, data, from) {
			out({ ev: 'cloud.room', r: r, event: 'message', type: type, data: data, from: from });
		});
	}

	function roomOf(c) {
		var room = rooms.get(c.r);
		if (!room) {
			var e = new Error('this room was left');
			e.code = 'not_found';
			throw e;
		}
		return room;
	}

	var cloudOps = {
		ready: function (c) {
			return c.ready();
		},
		ask: function (c) {
			return c.ask();
		},
		me: function (c) {
			return c.me;
		},
		get: function (c, m) {
			var d = c.data(m.name);
			return d.get.apply(d, m.args || []);
		},
		write: function (c, m) {
			var d = c.data(m.name);
			var op = m.write === 'add' || m.write === 'delete' ? m.write : 'set';
			return d[op].apply(d, m.args || []);
		},
		entries: function (c, m) {
			return c.data(m.name).entries(m.options || {});
		},
		ranking: function (c, m) {
			return c.data(m.name).ranking(m.options || {});
		},
		watch: function (c, m) {
			var w = m.w;
			if (watches.has(w)) watches.get(w)();
			watches.set(
				w,
				c.data(m.name).watch(function (value, change) {
					out({ ev: 'cloud.watch', w: w, value: value, change: change || null });
				}, m.options || {})
			);
			return null;
		},
		unwatch: function (c, m) {
			var stop = watches.get(m.w);
			watches.delete(m.w);
			if (stop) stop();
			return null;
		},
		join: function (c, m) {
			var kind = c.room(m.kind);
			var p = m.code === undefined || m.code === null || m.code === '' ? kind.join() : kind.join(m.code);
			return p.then(function (room) {
				var r = nextRoom++;
				follow(r, room);
				return snapshot(r, room);
			});
		},
		send: function (c, m) {
			var o = {};
			if (m.to) o.to = m.to;
			roomOf(m).send(m.type, m.data === undefined ? null : m.data, o);
			return null;
		},
		leave: function (c, m) {
			var room = rooms.get(m.r);
			rooms.delete(m.r);
			if (room) room.leave();
			return null;
		},
		state: function (c, m) {
			var s = roomOf(m).state;
			if (m.write === 'add') return s.add(m.name, m.value);
			if (m.write === 'delete') return s.delete(m.name);
			return s.set(m.name, m.value);
		},
		reset_local: function (c) {
			return c.resetLocalData();
		}
	};

	function run(text) {
		var m;
		try {
			m = JSON.parse(text);
		} catch (e) {
			console.error('[scrawlee] engine bridge: not JSON', text);
			return;
		}
		var id = m.id;
		var answer = function (v) {
			out({ ev: 'result', id: id, ok: true, value: v === undefined ? null : v });
		};
		var fail = function (e) {
			out({ ev: 'result', id: id, ok: false, error: wireError(e) });
		};
		if (m.op === 'configure') {
			if (loading) return fail({ code: 'invalid', message: 'configure must come before every other call' });
			options = m.options || {};
			return answer(null);
		}
		var op = String(m.op || '');
		var f = op.indexOf('cloud.') === 0 && Object.prototype.hasOwnProperty.call(cloudOps, op.slice(6)) ? cloudOps[op.slice(6)] : null;
		if (!f) return fail({ code: 'invalid', message: 'unknown command ' + op });
		load()
			.then(function (m2) {
				return f(m2.cloud, m);
			})
			.then(answer, fail);
	}

	globalThis.__scrawleeEngine = {
		start: function (fn) {
			send = fn;
		},
		post: function (text) {
			run(String(text));
		}
	};
})();
