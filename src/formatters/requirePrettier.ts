import { createRequire } from "node:module";
import path from "node:path";

import { wrapSafe } from "./wrapSafe.ts";

/**
 * The subset of Prettier's public API used to format text in-memory.
 * @see https://prettier.io/docs/api
 */
export interface PrettierApi {
	clearConfigCache(): Promise<void> | void;
	format(source: string, options: PrettierOptions): Promise<string>;
	getFileInfo(
		filePath: string,
		options: {
			ignorePath: string[];
			plugins?: unknown;
			resolveConfig: boolean;
			withNodeModules?: boolean;
		},
	): Promise<{ ignored: boolean; inferredParser: null | string }>;
	resolveConfig(
		filePath: string,
		options: { editorconfig: boolean },
	): Promise<null | PrettierOptions>;
}

export type PrettierOptions = Record<string, unknown> & { filepath?: string };

const loadedModules = new Set<PrettierApi>();

export async function clearPrettierConfigCache() {
	await Promise.all(
		Array.from(loadedModules, async (prettier) => {
			await prettier.clearConfigCache();
		}),
	);
}

export function requirePrettier(cwd: string) {
	// Formatting with the project's own Prettier makes sure its version,
	// plugins, and config resolution all match what the project uses.
	const require = createRequire(path.resolve(cwd, "index.js"));
	const prettier = wrapSafe(() => require("prettier") as PrettierApi);

	if (prettier) {
		loadedModules.add(prettier);
	}

	return prettier;
}
