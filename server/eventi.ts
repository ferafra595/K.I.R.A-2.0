import { EventEmitter } from "node:events";
import type { ComandoGuscio } from "./guscio.ts";

type Mappa = { guscio: [ComandoGuscio] };
export const eventi = new EventEmitter<Mappa>();
