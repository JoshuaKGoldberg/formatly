import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { formatFiles } from "./formatFiles.ts";
import { formatTextDprint } from "./formatters/formatTextDprint.ts";

const require = createRequire(import.meta.url);
const bin = path.join(import.meta.dirname, "..", "bin", "index.mjs");
const cli = path.join(import.meta.dirname, "..", "dist", "cli.js");

const unformatted = "const value   =   1\n";
const formatted = "const value = 1;\n";

let directory: string;

beforeAll(async () => {
	if (!(await exists(cli))) {
		throw new Error(
			`${cli} does not exist: run \`pnpm build\` before testing.`,
		);
	}
});

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs
		.rm(directory, { force: true, recursive: true })
		.catch((error: unknown) => {
			// On Windows, dprint's editor service keeps its cwd busy until this process exits.
			if (
				process.platform !== "win32" ||
				(error as NodeJS.ErrnoException).code !== "EBUSY"
			) {
				throw error;
			}
		});
});

async function exists(filePath: string) {
	return await fs.access(filePath).then(
		() => true,
		() => false,
	);
}

async function isCommandAvailable(command: string) {
	try {
		await promisify(execFile)(command, ["--version"]);
		return true;
	} catch {
		return false;
	}
}

/**
 * Links a package installed in this repository into the temporary project,
 * along with its bin entries, the way a package manager would install it.
 */
async function linkPackage(packageName: string) {
	const packageJsonPath = require.resolve(`${packageName}/package.json`);
	const packageDirectory = path.dirname(packageJsonPath);
	const packageJson = JSON.parse(
		await fs.readFile(packageJsonPath, "utf8"),
	) as {
		bin?: Record<string, string> | string;
	};
	const bins =
		typeof packageJson.bin === "string"
			? { [path.basename(packageName)]: packageJson.bin }
			: (packageJson.bin ?? {});

	const nodeModules = path.join(directory, "node_modules");
	const linkDirectory = path.join(nodeModules, packageName);

	await fs.mkdir(path.dirname(linkDirectory), { recursive: true });
	await fs.symlink(packageDirectory, linkDirectory, "dir");

	const binDirectory = path.join(nodeModules, ".bin");
	await fs.mkdir(binDirectory, { recursive: true });

	for (const [name, file] of Object.entries(bins)) {
		const target = path.join(linkDirectory, file);

		// npm installs .cmd shims on Windows, and npx stopped running symlinked bins there in Node 26.14.
		if (process.platform === "win32") {
			await fs.writeFile(
				path.join(binDirectory, `${name}.cmd`),
				`@node "${target}" %*\r\n`,
			);
		} else {
			await fs.symlink(target, path.join(binDirectory, name), "file");
		}
	}

	return packageDirectory;
}

async function readFile(fileName: string) {
	return await fs.readFile(path.join(directory, fileName), "utf8");
}

async function runCli(...args: string[]) {
	try {
		const { stdout } = await promisify(execFile)(
			process.execPath,
			[bin, ...args],
			{
				cwd: directory,
			},
		);

		return { code: 0, stdout };
	} catch (error) {
		const { code, stderr } = error as { code: number; stderr: string };

		return { code, stderr };
	}
}

async function writeFile(fileName: string, contents: string) {
	await fs.writeFile(path.join(directory, fileName), contents);
}

// Deno is a runtime rather than an npm package, so it's expected on the PATH:
// CI installs it, and locally its test is skipped if it isn't installed.
const denoAvailable = await isCommandAvailable("deno");

describe("cli (end-to-end)", () => {
	it("formats with Biome when a biome.json exists", async () => {
		await linkPackage("@biomejs/biome");
		await writeFile("biome.json", "{}\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("index.js");

		expect(result).toEqual({ code: 0, stdout: "Formatted with biome. 🧼\n" });
		expect(await readFile("index.js")).toBe(formatted);
	});

	it("prints the formatter's errors when it fails", async () => {
		await linkPackage("@biomejs/biome");
		await writeFile("biome.json", "{}\n");
		await writeFile("index.js", "const value   =\n");

		const result = await runCli("index.js");

		expect(result).toMatchObject({ code: 1 });
		expect(result.stderr).toContain("index.js");
		expect(result.stderr).toContain(
			"Failed formatting with biome (exit code 1). 🛑",
		);
	});

	it("formats with Biome in a pnpm project", async () => {
		// pnpm may verify installed dependencies before executing bins,
		// so the linked package is declared the way pnpm would record it.
		const biomeDirectory = await linkPackage("@biomejs/biome");
		await writeFile(
			"package.json",
			JSON.stringify({
				devDependencies: { "@biomejs/biome": `link:${biomeDirectory}` },
			}),
		);
		await writeFile("pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
		await writeFile("biome.json", "{}\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("index.js");

		expect(result).toEqual({ code: 0, stdout: "Formatted with biome. 🧼\n" });
		expect(await readFile("index.js")).toBe(formatted);
	});

	it.skipIf(!denoAvailable && !process.env.CI)(
		"formats with Deno when a deno.json exists",
		async () => {
			await writeFile("deno.json", "{}\n");
			await writeFile("index.js", unformatted);

			const result = await runCli("index.js");

			expect(result).toEqual({ code: 0, stdout: "Formatted with deno. 🧼\n" });
			expect(await readFile("index.js")).toBe(formatted);
		},
	);

	it("formats with dprint when a dprint.json exists", async () => {
		await linkPackage("dprint");
		await linkPackage("@dprint/typescript");
		await writeFile(
			"dprint.json",
			JSON.stringify({
				plugins: ["./node_modules/@dprint/typescript/plugin.wasm"],
			}),
		);
		await writeFile("index.js", unformatted);

		const result = await runCli("index.js");

		expect(result).toEqual({ code: 0, stdout: "Formatted with dprint. 🧼\n" });
		expect(await readFile("index.js")).toBe(formatted);
	});

	it("formats with oxfmt when a .oxfmtrc.json exists", async () => {
		await linkPackage("oxfmt");
		await writeFile(".oxfmtrc.json", "{}\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("index.js");

		expect(result).toEqual({ code: 0, stdout: "Formatted with oxfmt. 🧼\n" });
		expect(await readFile("index.js")).toBe(formatted);
	});

	it("formats with Prettier when a .prettierrc exists", async () => {
		await linkPackage("prettier");
		await writeFile(".prettierrc", "{}\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("index.js");

		expect(result).toEqual({
			code: 0,
			stdout: "Formatted with prettier. 🧼\n",
		});
		expect(await readFile("index.js")).toBe(formatted);
	});

	it("skips files Prettier has no parser for", async () => {
		await linkPackage("prettier");
		await writeFile(".prettierrc", "{}\n");
		await writeFile("data.bin", "some data\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("*");

		expect(result).toEqual({
			code: 0,
			stdout: "Formatted with prettier. 🧼\n",
		});
		expect(await readFile("index.js")).toBe(formatted);
	});

	it("exits with an error when Prettier fails to format a file", async () => {
		await linkPackage("prettier");
		await writeFile(".prettierrc", "{}\n");
		await writeFile("index.js", "const value   =\n");

		const result = await runCli("index.js");

		expect(result).toMatchObject({ code: 2 });
		expect(result.stderr).toContain("SyntaxError");
	});

	it("reports the command without formatting when --dry-run is passed", async () => {
		await linkPackage("prettier");
		await writeFile(".prettierrc", "{}\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("--dry-run", "index.js");

		expect(result).toEqual({
			code: 0,
			stdout:
				"Detected prettier. 🔍\nWould run: prettier --write --ignore-unknown index.js\n",
		});
		expect(await readFile("index.js")).toBe(unformatted);
	});

	it("passes an option terminator through to the formatter", async () => {
		await linkPackage("prettier");
		await writeFile(".prettierrc", "{}\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("--dry-run", "--", "index.js");

		expect(result).toEqual({
			code: 0,
			stdout:
				"Detected prettier. 🔍\nWould run: prettier --write --ignore-unknown -- index.js\n",
		});
		expect(await readFile("index.js")).toBe(unformatted);
	});

	it("exits with an error without formatting when given an unknown flag", async () => {
		await linkPackage("prettier");
		await writeFile(".prettierrc", "{}\n");
		await writeFile("index.js", unformatted);

		const result = await runCli("--dryrun", "index.js");

		expect(result).toEqual({
			code: 1,
			stderr:
				"Unknown flag: --dryrun (did you mean --dry-run?)\nRun 'formatly --help' for usage.\n",
		});
		expect(await readFile("index.js")).toBe(unformatted);
	});

	it("exits with an error when no formatter can be detected", async () => {
		await writeFile("index.js", unformatted);

		const result = await runCli("index.js");

		expect(result).toEqual({
			code: 1,
			stderr: "Could not detect a formatter.\n",
		});
		expect(await readFile("index.js")).toBe(unformatted);
	});
});

describe("formatTextDprint (end-to-end)", () => {
	beforeEach(async () => {
		await linkPackage("dprint");
		await linkPackage("@dprint/typescript");
		await writeFile(
			"dprint.json",
			JSON.stringify({
				plugins: ["./node_modules/@dprint/typescript/plugin.wasm"],
			}),
		);
	});

	it("formats many files concurrently through the editor service", async () => {
		const results = await Promise.all(
			Array.from({ length: 20 }, (_, index) =>
				formatTextDprint({
					cwd: directory,
					filePath: path.join(directory, `file${String(index)}.ts`),
					text: index % 2 ? formatted : unformatted,
				}),
			),
		);

		expect(results).toEqual(Array(20).fill({ formatted }));
	});

	it("leaves files excluded by the dprint config unchanged", async () => {
		await writeFile(
			"dprint.json",
			JSON.stringify({
				excludes: ["excluded"],
				plugins: ["./node_modules/@dprint/typescript/plugin.wasm"],
			}),
		);

		const result = await formatTextDprint({
			cwd: directory,
			filePath: path.join(directory, "excluded", "index.ts"),
			text: unformatted,
		});

		expect(result).toEqual({ formatted: unformatted });
	});

	it("resolves with the error for invalid text", async () => {
		const result = await formatTextDprint({
			cwd: directory,
			filePath: path.join(directory, "index.ts"),
			text: "const value   =\n",
		});

		expect(result.error).toBeInstanceOf(Error);
		expect(result.formatted).toBeUndefined();
	});
});

describe("formatFiles (end-to-end)", () => {
	const setups = {
		biome: async () => {
			await linkPackage("@biomejs/biome");
			await writeFile("biome.json", "{}\n");
		},
		deno: async () => {
			await writeFile("deno.json", "{}\n");
		},
		dprint: async () => {
			await linkPackage("dprint");
			await linkPackage("@dprint/typescript");
			await writeFile(
				"dprint.json",
				JSON.stringify({
					plugins: ["./node_modules/@dprint/typescript/plugin.wasm"],
				}),
			);
		},
		oxfmt: async () => {
			await linkPackage("oxfmt");
			await writeFile(".oxfmtrc.json", "{}\n");
		},
		prettier: async () => {
			await linkPackage("prettier");
			await writeFile(".prettierrc", "{}\n");
		},
	};

	describe.each(Object.entries(setups))("%s", (name, setup) => {
		beforeEach(async () => {
			await setup();
			await writeFile("formatted.js", formatted);
			await writeFile("unformatted.js", unformatted);
		});

		const filePaths = ["formatted.js", "unformatted.js"];
		const skip = name === "deno" && !denoAvailable && !process.env.CI;

		it.skipIf(skip)(
			"reports unformatted files without writing when check is true",
			async () => {
				const report = await formatFiles(filePaths, {
					check: true,
					cwd: directory,
				});

				expect(report).toMatchObject({
					changed: [path.join(directory, "unformatted.js")],
					formatter: { name },
				});
				expect(await readFile("unformatted.js")).toBe(unformatted);
			},
		);

		it.skipIf(skip)(
			"reports an error for files the formatter can't parse when check is true",
			async () => {
				await writeFile("broken.js", "const = = ;\n");

				const report = await formatFiles(["broken.js", "unformatted.js"], {
					check: true,
					cwd: directory,
				});

				expect(report).toMatchObject({
					error: expect.any(Error),
					formatter: { name },
				});
			},
		);

		it.skipIf(name === "deno")(
			"reports no changes for files the formatter doesn't support",
			async () => {
				await writeFile("notes.unsupported", "some notes\n");

				for (const check of [true, false]) {
					const report = await formatFiles(["notes.unsupported"], {
						check,
						cwd: directory,
					});

					expect(report).toMatchObject({ changed: [] });
				}
			},
		);

		it.skipIf(skip)("formats files and reports which changed", async () => {
			const report = await formatFiles(filePaths, { cwd: directory });

			expect(report).toMatchObject({
				changed: [path.join(directory, "unformatted.js")],
				formatter: { name },
			});
			expect(await readFile("unformatted.js")).toBe(formatted);
		});
	});
});
