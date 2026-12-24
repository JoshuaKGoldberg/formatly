import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import { FormatterTextRunner, FormatTextResult } from "../types.ts";
import { runPackageFormatterTextCommand } from "./runFormatterCommand.ts";
import { wrapSafe } from "./wrapSafe.ts";

/**
 * The subset of `@biomejs/js-api` used to format text in-process.
 * @see https://biomejs.dev/reference/js-api
 */
interface BiomeApi {
	Biome: new () => {
		applyConfiguration(projectKey: number, configuration: object): void;
		formatContent(
			projectKey: number,
			content: string,
			options: { filePath: string },
		): { content: string; diagnostics: { description: string }[] };
		openProject(): { projectKey: number };
		shutdown(): void;

		/**
		 * Private in the types, but how ignored and unsupported files can be detected.
		 */
		workspace?: {
			fileFeatures?(params: {
				features: ["format"];
				ignoreKind: "ancestors";
				path: string;
				projectKey: number;
			}): { featuresSupported: { format: string } };
		};
	};
}

interface BiomeConfiguration {
	extends?: unknown;
	root?: boolean;
	vcs?: { enabled?: boolean; useIgnoreFile?: boolean };
}

interface InProcessFormatter {
	format: (filePath: string, text: string) => FormatTextResult;
	shutdown: () => void;
}

const biomeConfigFileNames = [
	"biome.json",
	"biome.jsonc",
	".biome.json",
	".biome.jsonc",
];

/**
 * Files whose markup `@biomejs/js-api` drops by default, returning only their
 * formatted script.
 * @see https://github.com/JoshuaKGoldberg/formatly/issues/788
 */
const commandOnlyExtensions = new Set([".astro", ".svelte", ".vue"]);

const inProcessFormatters = new Map<
	string,
	Promise<InProcessFormatter | undefined>
>();

export async function clearBiomeConfigCache() {
	const clearing = Array.from(inProcessFormatters.values());
	inProcessFormatters.clear();

	const cleared = await Promise.all(clearing);

	// Calls that were already waiting for a formatter use it before the next task.
	await setImmediate();

	// Garbage collection alone can take a long time to free Biome's memory.
	// Shutting down throws if Biome previously crashed, such as from a stack overflow.
	for (const inProcessFormatter of cleared) {
		wrapSafe(() => {
			inProcessFormatter?.shutdown();
		});
	}
}

async function createInProcessFormatter(
	cwd: string,
): Promise<InProcessFormatter | undefined> {
	const require = createRequire(path.resolve(cwd, "index.js"));
	const readVersion = (packageName: string) =>
		wrapSafe(
			() =>
				(require(`${packageName}/package.json`) as { version: string }).version,
		);

	const biomeVersion = readVersion("@biomejs/biome");

	if (!biomeVersion || biomeVersion !== readVersion("@biomejs/wasm-nodejs")) {
		return undefined;
	}

	const api = wrapSafe(() => require("@biomejs/js-api/nodejs") as BiomeApi);
	const config = await findConfiguration(cwd);

	// The in-process workspace can't read the project's ignore files,
	// so only Biome's CLI can tell whether they ignore a file.
	if (
		!api ||
		config?.configuration.extends ||
		config?.configuration.root === false ||
		(config?.configuration.vcs?.enabled &&
			config.configuration.vcs.useIgnoreFile)
	) {
		return undefined;
	}

	const directory = config?.directory ?? cwd;
	const biome = new api.Biome();

	// Files are given relative to the config's directory, so the project is opened
	// without a path. Otherwise Biome doesn't find the directories containing them.
	const { projectKey } = biome.openProject();

	if (config) {
		biome.applyConfiguration(projectKey, config.configuration);
	}

	const format = (filePath: string, text: string): FormatTextResult => {
		// @biomejs/js-api only matches config globs against forward-slash paths.
		const relativePath = path
			.relative(directory, filePath)
			.replaceAll(path.sep, "/");
		const features = biome.workspace?.fileFeatures?.({
			features: ["format"],
			ignoreKind: "ancestors",
			path: relativePath,
			projectKey,
		});

		switch (features?.featuresSupported.format) {
			case "fileNotSupported":
				return { unsupported: true };
			case "ignored":
				return { formatted: text };
		}

		const { content, diagnostics } = biome.formatContent(projectKey, text, {
			filePath: relativePath,
		});

		return diagnostics.length
			? {
					error: new Error(
						diagnostics.map(({ description }) => description).join("\n"),
					),
				}
			: { formatted: content };
	};

	return {
		format,
		shutdown: () => {
			biome.shutdown();
		},
	};
}

async function findConfiguration(cwd: string) {
	let directory = path.resolve(cwd);

	while (true) {
		for (const fileName of biomeConfigFileNames) {
			const text = await fs
				.readFile(path.join(directory, fileName), "utf8")
				.catch(() => undefined);

			if (text !== undefined) {
				return {
					configuration: parseJsonc(text) as BiomeConfiguration,
					directory,
				};
			}
		}

		const parent = path.dirname(directory);

		if (parent === directory) {
			return undefined;
		}

		directory = parent;
	}
}

async function getInProcessFormatter(cwd: string) {
	let inProcessFormatter = inProcessFormatters.get(cwd);

	if (!inProcessFormatter) {
		inProcessFormatter = createInProcessFormatter(cwd).catch(() => undefined);
		inProcessFormatters.set(cwd, inProcessFormatter);
	}

	return await inProcessFormatter;
}

function parseJsonc(text: string): unknown {
	return JSON.parse(
		text.replaceAll(
			/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[}\]])/g,
			(_, string?: string) => string ?? "",
		),
	);
}

/**
 * Formats in-process with `@biomejs/js-api` when the project has it installed
 * along with a `@biomejs/wasm-nodejs` matching its `@biomejs/biome` version.
 * @see https://github.com/JoshuaKGoldberg/formatly/issues/633
 */
export const formatTextBiome: FormatterTextRunner = async (options) => {
	const inProcessFormatter = commandOnlyExtensions.has(
		path.extname(options.filePath),
	)
		? undefined
		: await getInProcessFormatter(options.cwd);

	if (inProcessFormatter) {
		try {
			return inProcessFormatter.format(options.filePath, options.text);
		} catch (error) {
			// @biomejs/js-api wraps most of Biome's errors, but not fileFeatures ones.
			const cause = (error as { stackTrace?: unknown }).stackTrace ?? error;

			return {
				error: cause instanceof Error ? cause : new Error(String(cause)),
			};
		}
	}

	const result = await runPackageFormatterTextCommand(
		{
			args: (filePath) => ["format", `--stdin-file-path=${filePath}`],
			command: "biome",
			packageName: "@biomejs/biome",
		},
		options,
	);

	// Biome prints this for unsupported files and when config disables formatting.
	// Its code frames indent source lines, so only a line start is the message.
	return result.error &&
		/^The content was not formatted because the formatter is currently disabled/m.test(
			result.error.message,
		)
		? { unsupported: true }
		: result;
};
