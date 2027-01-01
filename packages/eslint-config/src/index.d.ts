import type { Linter } from "eslint";

export type Configs = Linter.Config | readonly Configs[];

export declare const base: readonly Linter.Config[];
export declare const biomeOwned: Linter.Config;
export declare function promoteWarnings(configs: readonly Linter.Config[]): Linter.Config[];
export declare function finalize(...configs: Configs[]): Linter.Config[];
export default function ternaus(...configs: Configs[]): Linter.Config[];
