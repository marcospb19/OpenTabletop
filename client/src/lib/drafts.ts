// What's half written in a game's fields, by field id. The room has it and not the
// fields, which come and go: when the connection drops, or a phone turns.

import { getContext, setContext } from "svelte";

export interface Draft {
  text: string;
  /** What's chosen beside it, if anything. */
  choice?: string;
}

type Drafts = () => Record<string, Draft>;

const KEY = Symbol("drafts");

export const tellDrafts = (drafts: Drafts) => setContext(KEY, drafts);
export const askDrafts = () => getContext<Drafts>(KEY);
