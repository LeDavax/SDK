// What a Scrawl can show around itself on its Scrawlee page. Scrawlee draws
// all of it from these descriptions: a Scrawl never adds its own HTML there.

/** Icons Scrawlee draws. */
export type PageIcon =
	| 'home' | 'plus' | 'close' | 'check' | 'refresh' | 'list' | 'grid' | 'sort' | 'filter'
	| 'arrowLeft' | 'arrowRight' | 'chevronUp' | 'chevronDown' | 'chevronLeft' | 'chevronRight'
	| 'play' | 'pause' | 'stop' | 'volume' | 'mute' | 'gamepad' | 'tool' | 'music' | 'palette' | 'puzzle'
	| 'upload' | 'download' | 'image' | 'file' | 'folder' | 'history' | 'pencil' | 'copy' | 'trash'
	| 'heart' | 'star' | 'share' | 'link' | 'chat' | 'user' | 'users' | 'settings' | 'lock' | 'key' | 'shield' | 'eye' | 'eyeOff'
	| 'flag' | 'pin' | 'globe' | 'cloud' | 'sun' | 'moon' | 'bolt' | 'coin' | 'info' | 'help' | 'bulb' | 'sparkle'
	| 'gauge' | 'clock' | 'calendar' | 'analytics' | 'trophy' | 'medal' | 'flask' | 'text';

/** An image: a URL the Scrawl can fetch (a file of its own), or a Blob. */
export type PageImage = string | URL | Blob;

export interface Theme {
	/** The page's background, any CSS color. Everything else follows from it. */
	background: string;
	/** Text. Scrawlee picks a readable one when it is missing or hard to read. */
	text?: string;
	/** Blocks. */
	surface?: string;
	/** Main buttons, links. */
	accent?: string;
	/** An image behind the page. */
	image?: PageImage;
}

export interface Layout {
	/** `wide` gives the Scrawl the whole width. */
	view?: 'default' | 'wide';
	/** The Scrawl's shape, width to height, between `1:3` and `3:1`. `16:9` when unset. */
	ratio?: `${number}:${number}`;
	/** Where the description goes; `folded` shows it on a click. */
	description?: 'side' | 'below' | 'folded';
	/** `folded` shows the comments on a click. */
	comments?: 'open' | 'folded';
	/** Like, star and share: under the Scrawl or above it. */
	actions?: 'below' | 'above';
}

export interface Button {
	/** What `press` gives; made up when missing. */
	id?: string;
	label: string;
	icon?: PageIcon;
	/** `primary` uses the theme's accent. */
	style?: 'primary' | 'default';
	disabled?: boolean;
	onPress?: () => void;
}

export interface Row {
	/** Makes the row a button: `press` gives this id. */
	id?: string;
	label: string;
	value?: string | number;
	note?: string;
	icon?: PageIcon;
	image?: PageImage;
	/** Stands out (the person's own row, the current level). */
	active?: boolean;
	onPress?: () => void;
}

/** One thing in a block. */
export type Part =
	| { type: 'text'; text: string }
	| { type: 'value'; label?: string; value: string | number; icon?: PageIcon }
	/** `value` out of `max`: a bar, or that many icons. */
	| { type: 'meter'; label?: string; value: number; max: number; icon?: PageIcon }
	| { type: 'list'; items: Row[]; numbered?: boolean }
	| { type: 'grid'; items: Row[] }
	| { type: 'keys'; items: { keys: string[]; label: string }[] }
	| { type: 'image'; image: PageImage; alt: string }
	| ({ type: 'button' } & Button);

export interface Block {
	title?: string;
	/** Next to the Scrawl (`side`, the default) or under it. Phones show every block under it. */
	place?: 'side' | 'below';
	content: string | Part | Part[];
}

/** One thing in the bar shown full screen. */
export type HudItem =
	| { type: 'text'; text: string; style?: 'badge' }
	| { type: 'value'; label?: string; value: string | number; icon?: PageIcon }
	| { type: 'meter'; label?: string; value: number; max: number; icon?: PageIcon }
	| ({ type: 'button' } & Button);

/** The bar shown full screen, over the Scrawl. The way out is always in it. */
export interface Hud {
	position?: 'top' | 'bottom';
	/** Behind the items, any CSS color (the theme's when unset); `none` for nothing. */
	background?: string;
	text?: string;
	left?: HudItem[];
	center?: HudItem[];
	right?: HudItem[];
	/** Scrawlee's like and star buttons. */
	like?: boolean;
	star?: boolean;
}

export interface PageState {
	/** On its Scrawlee page. Elsewhere, only full screen does something. */
	inside: boolean;
	fullscreen: boolean;
	/** What is shown full screen: Scrawlee's bar, the Scrawl's, or nothing. */
	hud: 'scrawlee' | 'custom' | 'none';
	device: 'desktop' | 'mobile';
}
