import type { Linter } from "eslint";

export default function vitest(options?: { files?: string[] }): Linter.Config[];
