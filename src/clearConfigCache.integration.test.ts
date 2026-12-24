import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { FormatterName } from "./types.ts";

import { clearConfigCache } from "./clearConfigCache.ts";
import { format } from "./format.ts";
import { formatly } from "./formatly.ts";
import { linkPackage } from "./tests/linkPackage.ts";

// This test intentionally doesn't mock anything, to use each formatter's real caches.

let directory: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

describe("clearConfigCache (integration)", () => {
	it.each<[FormatterName, string, object, string[]]>([
		[
			"biome",
			"biome.json",
			{ javascript: { formatter: { quoteStyle: "single" } } },
			["@biomejs/biome", "@biomejs/js-api", "@biomejs/wasm-nodejs"],
		],
		["prettier", ".prettierrc", { singleQuote: true }, ["prettier"]],
	])(
		"formats with a changed %s config when the cache was cleared after the change",
		async (formatter, configFileName, changedConfig, packageNames) => {
			const configPath = path.join(directory, configFileName);
			const formatText = async () =>
				await format('const a = "b";\n', {
					cwd: directory,
					filePath: "index.ts",
					formatter,
				});

			for (const packageName of packageNames) {
				await linkPackage(directory, packageName);
			}

			await fs.writeFile(configPath, "{}");
			expect(await formatText()).toMatchObject({
				formatted: 'const a = "b";\n',
			});

			await fs.writeFile(configPath, JSON.stringify(changedConfig));
			await clearConfigCache();

			expect(await formatText()).toMatchObject({
				formatted: "const a = 'b';\n",
			});
		},
	);

	it("formats files with a changed Prettier config when the cache was cleared after the change", async () => {
		const configPath = path.join(directory, ".prettierrc");
		const filePath = path.join(directory, "index.ts");
		const formatFile = async () => {
			await fs.writeFile(filePath, 'const a = "b";\n');
			// Prettier's CLI only runs in-process when cwd is the process's.
			const report = await formatly([filePath], { formatter: "prettier" });
			expect(report).toMatchObject({ result: { code: 0, runner: "virtual" } });
			return await fs.readFile(filePath, "utf8");
		};

		await fs.writeFile(configPath, "{}");
		expect(await formatFile()).toBe('const a = "b";\n');

		await fs.writeFile(configPath, '{ "singleQuote": true }');
		await clearConfigCache();

		expect(await formatFile()).toBe("const a = 'b';\n");
	});
});
