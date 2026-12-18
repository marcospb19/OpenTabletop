// The server's messages, and the SDK types they use. Both are made elsewhere:
// see sdk/client/protocol.ts.

export type * from "../../../sdk/client/protocol.ts";
export { CLOSE } from "../../../sdk/client/protocol.ts";
export type {
  Appearance,
  Cell,
  GameResult,
  GameRecord,
  Location,
  Manifest,
  OptionDef,
  OptionValue,
  Panel,
  Prototype,
  SeatDef,
  Tone,
  UiNode,
  Vec2,
  Vec3,
  Zone,
} from "../../../sdk/src/index.ts";
