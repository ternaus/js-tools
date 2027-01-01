import type { Linter } from "eslint";

export default function nextjs(options?: { files?: string[] }): Linter.Config[];
