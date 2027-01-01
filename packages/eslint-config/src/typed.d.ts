import type { Linter } from "eslint";

export default function typed(options: { tsconfigRootDir: string; files?: string[] }): Linter.Config[];
