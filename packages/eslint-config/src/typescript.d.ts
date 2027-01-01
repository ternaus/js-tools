import type { Linter } from "eslint";

export default function typescript(options?: { files?: string[] }): Linter.Config[];
