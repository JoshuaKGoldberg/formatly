import path from "node:path";

import { FormatterTextRunner } from "../types.ts";
import { requirePrettier } from "./requirePrettier.ts";
import { runPackageFormatterTextCommand } from "./runFormatterCommand.ts";

export const formatTextPrettier: FormatterTextRunner = async (options) => {
	const prettier = requirePrettier(options.cwd);

	if (!prettier) {
		const result = await runPackageFormatterTextCommand(
			{
				args: (filePath) => ["--stdin-filepath", filePath],
				command: "prettier",
			},
			options,
		);

		// Its code frames prefix source lines with "[error] >", so they don't match.
		return result.error &&
			/^\[error\] No parser could be inferred/m.test(result.error.message)
			? { unsupported: true }
			: result;
	}

	const { filePath, text } = options;

	try {
		// Prettier's CLI leaves ignored files as-is, so the same is done here.
		// Config is resolved once below, so getFileInfo doesn't resolve it too.
		const { ignored } = await prettier.getFileInfo(filePath, {
			ignorePath: [
				path.join(options.cwd, ".prettierignore"),
				path.join(options.cwd, ".gitignore"),
			],
			resolveConfig: false,
		});

		if (ignored) {
			return { formatted: text };
		}

		const config = await prettier.resolveConfig(filePath, {
			editorconfig: true,
		});

		// A parser set in config, such as in an override, takes precedence.
		// Otherwise the parser is inferred with the config's plugins, which
		// may add languages. The ignore check above already ran.
		const parser =
			config?.parser ??
			(
				await prettier.getFileInfo(filePath, {
					ignorePath: [],
					plugins: config?.plugins,
					resolveConfig: false,
					withNodeModules: true,
				})
			).inferredParser;

		if (!parser) {
			return { unsupported: true };
		}

		return {
			formatted: await prettier.format(text, { ...config, filepath: filePath }),
		};
	} catch (error) {
		return {
			error: error instanceof Error ? error : new Error(String(error)),
		};
	}
};
