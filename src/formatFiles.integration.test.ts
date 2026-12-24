import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { formatFiles } from "./formatFiles.ts";
import { linkPackage } from "./tests/linkPackage.ts";

const denoAvailable = await promisify(execFile)("deno", ["--version"]).then(
	() => true,
	() => false,
);

const packageNames = {
	biome: "@biomejs/biome",
	deno: undefined,
	oxfmt: "oxfmt",
	prettier: "prettier",
};

type CheckedFormatter = keyof typeof packageNames;

const formatted = "const value = 1;\n";
const unformatted = "const value   =   1\n";

let directory: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

async function checkFiles(
	formatter: CheckedFormatter,
	files: Record<string, string>,
	filePaths: string[],
) {
	const packageName = packageNames[formatter];

	if (packageName) {
		await linkPackage(directory, packageName);
	}

	for (const [filePath, contents] of Object.entries(files)) {
		const absolutePath = path.join(directory, filePath);

		await fs.mkdir(path.dirname(absolutePath), { recursive: true });
		await fs.writeFile(absolutePath, contents);
	}

	return await formatFiles(filePaths, {
		check: true,
		cwd: directory,
		formatter,
	});
}

function isUnavailable(formatter: CheckedFormatter) {
	return formatter === "deno" && !denoAvailable && !process.env.CI;
}

describe("formatFiles check (integration)", () => {
	it.for([
		["biome", "biome.json"],
		["deno", "deno.json"],
		["oxfmt", ".oxfmtrc.json"],
		["prettier", ".prettierrc.json"],
	] as const)(
		"resolves with only the unformatted files listed by %s",
		async ([formatter, configFile], { skip }) => {
			skip(isUnavailable(formatter));

			const report = await checkFiles(
				formatter,
				{
					[configFile]: "{}",
					"formatted.ts": formatted,
					"unformatted.ts": unformatted,
				},
				["formatted.ts", "unformatted.ts"],
			);

			expect(report).toMatchObject({
				changed: [path.join(directory, "unformatted.ts")],
			});
		},
	);

	it.for([
		["biome", "biome.json", "{ invalid", "configuration"],
		["biome", "biome.json", '{ "unknown": true }', "unknown"],
		["deno", "deno.json", "{ invalid", "deno.json"],
		["deno", "package.json", "{ invalid", "package.json"],
		["oxfmt", ".oxfmtrc.json", "{ invalid", "configuration"],
		[
			"oxfmt",
			"oxfmt.config.ts",
			'throw new Error("Oh no!");',
			"oxfmt.config.ts",
		],
		["prettier", ".prettierrc.json", '{ "tabWidth": "x" }', "tabWidth"],
	] as const)(
		"resolves with an error when %s fails on a %s containing %s",
		async ([formatter, configFile, config, message], { skip }) => {
			skip(isUnavailable(formatter));

			const report = await checkFiles(
				formatter,
				{ [configFile]: config, "unformatted.ts": unformatted },
				["unformatted.ts"],
			);

			expect(report).toMatchObject({
				error: expect.objectContaining({
					message: expect.stringContaining(message) as string,
				}) as Error,
			});
		},
	);

	it("resolves with the unformatted files when Prettier only logs a warning", async () => {
		const report = await checkFiles(
			"prettier",
			{
				".prettierrc.json": '{ "unknown": true }',
				"unformatted.ts": unformatted,
			},
			["unformatted.ts"],
		);

		expect(report).toMatchObject({
			changed: [path.join(directory, "unformatted.ts")],
		});
	});

	it("resolves with an error when Prettier fails after listing an unformatted file", async () => {
		const report = await checkFiles(
			"prettier",
			{
				"a/unformatted.ts": unformatted,
				"b/.prettierrc.json": '{ "plugins": ["./missing.js"] }',
				"b/unformatted.ts": unformatted,
			},
			["a/unformatted.ts", "b/unformatted.ts"],
		);

		expect(report).toMatchObject({
			error: expect.objectContaining({
				message: expect.stringContaining("missing.js") as string,
			}) as Error,
		});
	});

	it.for([
		["biome", "biome.json", { files: { includes: ["!excluded.ts"] } }],
		["deno", "deno.json", { fmt: { exclude: ["excluded.ts"] } }],
		["oxfmt", ".oxfmtrc.json", { ignorePatterns: ["excluded.ts"] }],
	] as const)(
		"resolves with no files when %s excludes all of them",
		async ([formatter, configFile, config], { skip }) => {
			skip(isUnavailable(formatter));

			const report = await checkFiles(
				formatter,
				{ [configFile]: JSON.stringify(config), "excluded.ts": unformatted },
				["excluded.ts"],
			);

			expect(report).toMatchObject({ changed: [] });
		},
	);
});
