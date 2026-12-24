// scrawlee: what a Scrawl uses to talk to Scrawlee.
//
//   import { cloud, page } from 'scrawlee'
//
// Each part is its own export, so a bundler keeps only what a Scrawl uses.

import { Cloud } from './cloud/client.ts';
import { Page } from './page/client.ts';

/** Cloud data: values stored and shared through Scrawlee, live rooms. */
export const cloud = /* @__PURE__ */ new Cloud();

/** The Scrawl's page on Scrawlee: colors, layout, blocks, buttons, full screen. */
export const page = /* @__PURE__ */ new Page();

export { Cloud, Data, Room, RoomKind, RoomState } from './cloud/client.ts';
export type { CloudOptions, Entry, RankEntry, ReadOptions } from './cloud/client.ts';
export { CloudError } from './cloud/errors.ts';
export type { Access, Config, Me, Mode, Person, Status, Ty, Variable, RoomKind as RoomKindConfig } from './cloud/types.ts';
export { Page, PageError } from './page/client.ts';
export type { PageOptions } from './page/client.ts';
export type { Block, Button, Hud, HudItem, Layout, PageIcon, PageImage, PageState, Part, Row, Theme } from './page/types.ts';
