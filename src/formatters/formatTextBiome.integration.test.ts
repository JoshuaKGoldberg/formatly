import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as runFormatterCommand from "./runFormatterCommand.ts";

import { linkPackage } from "../tests/linkPackage.ts";
import { formatTextBiome } from "./formatTextBiome.ts";

const mockRunPackageFormatterTextCommand = vi.fn();

vi.mock("./runFormatterCommand.ts", () => ({
	get runPackageFormatterTextCommand() {
		return mockRunPackageFormatterTextCommand;
	},
}));

const require = createRequire(import.meta.url);

const text = "function f(){return 1}\n";

let directory: string;

async function linkPackages(...packageNames: string[]) {
	for (const packageName of packageNames) {
		const linkPath = path.join(directory, "node_modules", packageName);

		await fs.mkdir(path.dirname(linkPath), { recursive: true });
		await fs.symlink(
			path.dirname(require.resolve(`${packageName}/package.json`)),
			linkPath,
			"dir",
		);
	}
}

async function writeFile(fileName: string, contents: string) {
	await fs.writeFile(path.join(directory, fileName), contents);
}

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

describe("formatTextBiome (integration)", () => {
	describe("with @biomejs/js-api installed", () => {
		beforeEach(async () => {
			await linkPackages(
				"@biomejs/biome",
				"@biomejs/js-api",
				"@biomejs/wasm-nodejs",
			);
		});

		it("formats in-process using the project's config and overrides", async () => {
			await writeFile(
				"biome.jsonc",
				`{
					// Comments are allowed in biome.jsonc.
					"formatter": { "indentStyle": "space", "indentWidth": 4 },
					"overrides": [
						{ "formatter": { "indentWidth": 2 }, "includes": ["src/**"] },
					],
				}`,
			);

			const results = await Promise.all(
				["index.ts", "src/index.ts"].map((fileName) =>
					formatTextBiome({
						cwd: directory,
						filePath: path.join(directory, fileName),
						text,
					}),
				),
			);

			expect(results).toEqual([
				{ formatted: "function f() {\n    return 1;\n}\n" },
				{ formatted: "function f() {\n  return 1;\n}\n" },
			]);
			expect(mockRunPackageFormatterTextCommand).not.toHaveBeenCalled();
		});

		it.each([
			["!ignored", "ignored/index.ts"],
			["!ignored/**", "ignored/index.ts"],
			["!**/ignored", "nested/ignored/deep/index.ts"],
			["!**/*.gen.ts", "nested/index.gen.ts"],
		])("leaves files excluded by %s unchanged", async (exclude, fileName) => {
			await writeFile(
				"biome.json",
				JSON.stringify({ files: { includes: ["**", exclude] } }),
			);

			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, fileName),
				text,
			});

			expect(result).toEqual({ formatted: text });
			expect(mockRunPackageFormatterTextCommand).not.toHaveBeenCalled();
		});

		it("formats in-process with a cwd relative to the process cwd", async () => {
			await writeFile("biome.json", "{}");

			const result = await formatTextBiome({
				cwd: path.relative(process.cwd(), directory),
				filePath: path.join(directory, "index.ts"),
				text,
			});

			expect(result).toEqual({ formatted: "function f() {\n\treturn 1;\n}\n" });
			expect(mockRunPackageFormatterTextCommand).not.toHaveBeenCalled();
		});

		it("resolves with the diagnostics for invalid text", async () => {
			await writeFile("biome.json", "{}");

			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text: "const =\n",
			});

			expect(result.error).toBeInstanceOf(Error);
			expect(result.formatted).toBeUndefined();
		});

		it("formats in-process with the default config when there is no config file", async () => {
			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text,
			});

			expect(result).toEqual({ formatted: "function f() {\n\treturn 1;\n}\n" });
			expect(mockRunPackageFormatterTextCommand).not.toHaveBeenCalled();
		});

		it("resolves as unsupported when Biome can't format the file type", async () => {
			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "data.unknown"),
				text,
			});

			expect(result).toEqual({ unsupported: true });
			expect(mockRunPackageFormatterTextCommand).not.toHaveBeenCalled();
		});

		it.each(["astro", "svelte", "vue"])(
			"formats with the command when the file is an .%s file",
			async (extension) => {
				const formatted = "<script>\nlet a = 1;\n</script>\n\n<p>hi</p>\n";

				await writeFile("biome.json", "{}");
				mockRunPackageFormatterTextCommand.mockResolvedValueOnce({ formatted });

				const result = await formatTextBiome({
					cwd: directory,
					filePath: path.join(directory, `index.${extension}`),
					text: "<script>\nlet a   = 1\n</script>\n\n<p>hi</p>\n",
				});

				expect(result).toEqual({ formatted });
			},
		);

		it("formats with the command when the config is nested", async () => {
			await writeFile("biome.json", JSON.stringify({ root: false }));
			mockRunPackageFormatterTextCommand.mockResolvedValueOnce({
				formatted: text,
			});

			await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text,
			});

			expect(mockRunPackageFormatterTextCommand).toHaveBeenCalled();
		});

		it("formats with the command when the config extends another", async () => {
			await writeFile("biome.json", JSON.stringify({ extends: ["base.json"] }));
			mockRunPackageFormatterTextCommand.mockResolvedValueOnce({
				formatted: text,
			});

			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text,
			});

			expect(result).toEqual({ formatted: text });
			expect(mockRunPackageFormatterTextCommand).toHaveBeenCalled();
		});

		it("formats with the command when the config uses an ignore file", async () => {
			await writeFile(
				"biome.json",
				JSON.stringify({
					vcs: { clientKind: "git", enabled: true, useIgnoreFile: true },
				}),
			);
			mockRunPackageFormatterTextCommand.mockResolvedValueOnce({
				formatted: text,
			});

			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text,
			});

			expect(result).toEqual({ formatted: text });
			expect(mockRunPackageFormatterTextCommand).toHaveBeenCalled();
		});
	});

	it.each([
		["an error", 'new Error("Oh no!")'],
		["a string", '"Oh no!"'],
		["an error wrapped by js-api", '{ stackTrace: new Error("Oh no!") }'],
	])("resolves with an error when Biome throws %s", async (_, thrown) => {
		for (const packageName of ["biome", "js-api", "wasm-nodejs"]) {
			const packagePath = path.join("node_modules/@biomejs", packageName);

			await fs.mkdir(path.join(directory, packagePath), { recursive: true });
			await writeFile(
				path.join(packagePath, "package.json"),
				JSON.stringify({ version: "1.0.0" }),
			);
		}

		await writeFile(
			"node_modules/@biomejs/js-api/nodejs.js",
			`exports.Biome = class {
				openProject() {
					return { projectKey: 1 };
				}
				workspace = {
					fileFeatures() {
						throw ${thrown};
					},
				};
			};`,
		);

		const result = await formatTextBiome({
			cwd: directory,
			filePath: path.join(directory, "index.ts"),
			text,
		});

		expect(result).toEqual({ error: new Error("Oh no!") });
	});

	describe("with only @biomejs/biome installed", () => {
		beforeEach(async () => {
			await linkPackage(directory, "@biomejs/biome");

			const actual = await vi.importActual<typeof runFormatterCommand>(
				"./runFormatterCommand.ts",
			);
			mockRunPackageFormatterTextCommand.mockImplementationOnce(
				actual.runPackageFormatterTextCommand,
			);
		});

		it("resolves as unsupported when Biome can't format the file type", async () => {
			await writeFile("biome.json", "{}");

			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "data.unknown"),
				text,
			});

			expect(result).toEqual({ unsupported: true });
		});

		it("resolves as unsupported when the config disables formatting", async () => {
			await writeFile(
				"biome.json",
				JSON.stringify({ formatter: { enabled: false } }),
			);

			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text,
			});

			expect(result).toEqual({ unsupported: true });
		});

		it("resolves with Biome's error when invalid text contains the unsupported message", async () => {
			await writeFile("biome.json", "{}");

			const result = await formatTextBiome({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text: "The content was not formatted because the formatter is currently disabled\n",
			});

			expect(result).toEqual({
				error: expect.objectContaining({
					message: expect.stringContaining("index.ts"),
				}),
			});
		});
	});

	it("formats with the command when @biomejs/wasm-nodejs isn't installed", async () => {
		await linkPackages("@biomejs/biome", "@biomejs/js-api");
		await writeFile("biome.json", "{}");
		mockRunPackageFormatterTextCommand.mockResolvedValueOnce({
			formatted: text,
		});

		const result = await formatTextBiome({
			cwd: directory,
			filePath: path.join(directory, "index.ts"),
			text,
		});

		expect(result).toEqual({ formatted: text });
		expect(mockRunPackageFormatterTextCommand).toHaveBeenCalledWith(
			expect.objectContaining({ command: "biome" }),
			expect.objectContaining({ cwd: directory }),
		);
	});
});
