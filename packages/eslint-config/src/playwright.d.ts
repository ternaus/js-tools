import type { Linter } from "eslint";

export default function playwright(options?: { files?: string[] }): Linter.Config[];
