import { findPackage } from "fd-package-json";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import { formatters } from "./formatters/all.ts";
import {
	Formatter,
	FormatterName,
	ResolveFormatterOptions,
	StopDirectory,
} from "./types.ts";

export async function resolveFormatter(
	cwd = ".",
	options: ResolveFormatterOptions = {},
): Promise<Formatter | undefined> {
	const orderedFormatters = orderFormatters(options.order);

	for (const directory of walkUpDirectories(cwd, options)) {
		const children = await readDirectory(directory);

		if (children.includes(".config")) {
			children.push(...(await readDotConfigDirectory(directory)));
		}

		for (const formatter of orderedFormatters) {
			for (const child of children) {
				if (formatter.testers.configFile.test(child)) {
					return formatter;
				}
			}
		}
	}

	const { scripts = {}, ...otherKeys } = (await findPackage(cwd)) ?? {};

	// Scripts running a format command are more telling than ones only
	// mentioning a formatter, such as "deno test" in a Prettier project.
	for (const tester of ["formatScript", "script"] as const) {
		for (const formatter of orderedFormatters) {
			for (const script of Object.values(scripts as object)) {
				if (formatter.testers[tester].test(script as string)) {
					return formatter;
				}
			}
		}
	}

	const packageYaml = await readPackageYaml(cwd);

	for (const formatter of orderedFormatters) {
		if (
			"packageKey" in formatter.testers &&
			(formatter.testers.packageKey in otherKeys ||
				hasTopLevelYamlKey(packageYaml, formatter.testers.packageKey))
		) {
			return formatter;
		}
	}

	return undefined;
}

function createStopDirectoryMatcher(stopDirectory: StopDirectory) {
	if (typeof stopDirectory !== "string") {
		return stopDirectory;
	}

	const resolved = path.resolve(stopDirectory);

	return (currentDirectory: string) => currentDirectory === resolved;
}

/**
 * Only finds keys that start a line, to avoid depending on a YAML parser.
 */
function hasTopLevelYamlKey(yaml: string, key: string) {
	return new RegExp(`^(["']?)${key}\\1[ \\t]*:\\s`, "m").test(yaml);
}

async function isHomeDirectory(directory: string) {
	try {
		return (await fs.realpath(directory)) === (await fs.realpath(os.homedir()));
	} catch {
		// The home directory may be unknown or not exist, such as in containers.
		return false;
	}
}

function orderFormatters(order: FormatterName[] = []) {
	const seen = new Set<FormatterName>();

	const preferred = order.map((name) => {
		const formatter = formatters.find((formatter) => formatter.name === name);

		if (!formatter) {
			throw new Error(
				`Unknown formatter name in order: ${name}. Known formatters are ${formatters.map((formatter) => formatter.name).join(", ")}.`,
			);
		}

		if (seen.has(name)) {
			throw new Error(`Duplicate formatter name in order: ${name}.`);
		}

		seen.add(name);

		return formatter;
	});

	return [...new Set([...preferred, ...formatters])];
}

async function readDirectory(directory: string) {
	try {
		return await fs.readdir(directory);
	} catch (error) {
		throw new Error(
			`Could not read directory searching for a formatter config file: ${path.resolve(directory)}.`,
			{ cause: error },
		);
	}
}

/**
 * Reads the closest package.yaml, which pnpm and Prettier support as an alternative to package.json.
 * @see https://github.com/JoshuaKGoldberg/formatly/issues/810
 */
async function readPackageYaml(cwd: string) {
	for (const directory of walkUpDirectories(cwd, {
		stopDirectory: (currentDirectory) =>
			currentDirectory === path.dirname(currentDirectory),
	})) {
		try {
			return await fs.readFile(path.join(directory, "package.yaml"), "utf8");
		} catch {
			// Keep looking in the parent directory.
		}
	}

	return "";
}

/**
 * Some formatters treat a .config directory as part of its parent directory.
 * The home directory's is excluded because it holds system configuration.
 * @see https://github.com/JoshuaKGoldberg/formatly/issues/809
 */
async function readDotConfigDirectory(directory: string) {
	if (await isHomeDirectory(directory)) {
		return [];
	}

	try {
		const children = await fs.readdir(path.join(directory, ".config"));

		return children.map((child) => `.config/${child}`);
	} catch {
		return [];
	}
}

function* walkUpDirectories(
	cwd: string,
	{ stopDirectory }: ResolveFormatterOptions,
) {
	if (stopDirectory === undefined) {
		yield cwd;
		return;
	}

	const isStopDirectory = createStopDirectoryMatcher(stopDirectory);
	let currentDirectory = path.resolve(cwd);

	while (true) {
		const parentDirectory = path.dirname(currentDirectory);
		const matched = isStopDirectory(currentDirectory);

		if (!matched && parentDirectory === currentDirectory) {
			throw new Error(
				`Reached the file system root searching up from ${path.resolve(cwd)} without matching stopDirectory.`,
			);
		}

		yield currentDirectory;

		if (matched) {
			return;
		}

		currentDirectory = parentDirectory;
	}
}
