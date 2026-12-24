import * as os from "node:os";
import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { formatters } from "./formatters/all.ts";
import { resolveFormatter } from "./resolveFormatter.ts";
import { FormatterName } from "./types.ts";

const mockReaddir = vi.fn();
const mockReadFile = vi.fn();
const mockRealpath = vi.fn();

vi.mock("node:fs/promises", () => ({
	get readdir() {
		return mockReaddir;
	},
	get readFile() {
		return mockReadFile;
	},
	get realpath() {
		return mockRealpath;
	},
}));

const mockFindPackage = vi.fn();

vi.mock("fd-package-json", () => ({
	get findPackage() {
		return mockFindPackage;
	},
}));

describe(resolveFormatter, () => {
	beforeEach(() => {
		mockReadFile.mockReset().mockRejectedValue(new Error("ENOENT"));
		mockRealpath
			.mockReset()
			.mockImplementation((directory: string) =>
				Promise.resolve(path.resolve(directory)),
			);
	});

	describe("cwd", () => {
		it("defaults cwd to . when not provided", async () => {
			mockReaddir.mockResolvedValueOnce(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			await resolveFormatter();

			expect(mockReaddir).toHaveBeenCalledWith(".");
			expect(mockFindPackage).toHaveBeenCalledWith(".");
		});

		it("uses the cwd when provided", async () => {
			const cwd = "some/other/path";
			mockReaddir.mockResolvedValueOnce(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			await resolveFormatter(cwd);

			expect(mockReaddir).toHaveBeenCalledWith(cwd);
			expect(mockFindPackage).toHaveBeenCalledWith(cwd);
		});

		it("throws an error when the cwd cannot be read", async () => {
			const cwd = "does/not/exist";
			const cause = new Error("ENOENT: no such file or directory");
			mockReaddir.mockRejectedValueOnce(cause);

			const promise = resolveFormatter(cwd);

			await expect(promise).rejects.toThrow(
				`Could not read directory searching for a formatter config file: ${path.resolve(cwd)}.`,
			);
			await expect(promise).rejects.toMatchObject({ cause });
		});
	});

	describe("stopDirectory", () => {
		it("searches only the cwd when stopDirectory is not provided", async () => {
			const cwd = path.join(path.resolve("/"), "repo", "packages", "child");
			mockReaddir.mockResolvedValueOnce(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			await resolveFormatter(cwd);

			expect(mockReaddir.mock.calls).toEqual([[cwd]]);
		});

		it("resolves with a formatter when a parent directory within stopDirectory has a config file", async () => {
			const stopDirectory = path.join(path.resolve("/"), "repo");
			const cwd = path.join(stopDirectory, "packages", "child");
			mockReaddir
				.mockResolvedValueOnce(["src"])
				.mockResolvedValueOnce(["child"])
				.mockResolvedValueOnce([".git", ".prettierrc"]);

			const formatter = await resolveFormatter(cwd, { stopDirectory });

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "prettier"),
			);
			expect(mockReaddir.mock.calls).toEqual([
				[cwd],
				[path.join(stopDirectory, "packages")],
				[stopDirectory],
			]);
		});

		it("resolves with undefined when no config file exists in any directory up to stopDirectory", async () => {
			const stopDirectory = path.join(path.resolve("/"), "repo");
			const cwd = path.join(stopDirectory, "packages", "child");
			mockReaddir.mockResolvedValue(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			const formatter = await resolveFormatter(cwd, { stopDirectory });

			expect(formatter).toBeUndefined();
			expect(mockReaddir.mock.calls).toEqual([
				[cwd],
				[path.join(stopDirectory, "packages")],
				[stopDirectory],
			]);
		});

		it("resolves stopDirectory relative to the process working directory when provided a relative path", async () => {
			const cwd = path.join(process.cwd(), "child");
			mockReaddir.mockResolvedValue(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			await resolveFormatter(cwd, { stopDirectory: "." });

			expect(mockReaddir.mock.calls).toEqual([[cwd], [process.cwd()]]);
		});

		it("stops after the directory matched by stopDirectory when provided a function", async () => {
			const root = path.join(path.resolve("/"), "repo");
			const cwd = path.join(root, "packages", "child");
			mockReaddir.mockResolvedValue(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			await resolveFormatter(cwd, {
				stopDirectory: (currentDirectory) =>
					path.basename(currentDirectory) === "packages",
			});

			expect(mockReaddir.mock.calls).toEqual([
				[cwd],
				[path.join(root, "packages")],
			]);
		});

		it("throws an error when the file system root is reached before stopDirectory matches", async () => {
			const root = path.resolve("/");
			const cwd = path.join(root, "repo", "child");
			mockReaddir.mockResolvedValue(["totally", "unrelated"]);

			await expect(
				resolveFormatter(cwd, { stopDirectory: () => false }),
			).rejects.toThrow(
				`Reached the file system root searching up from ${cwd} without matching stopDirectory.`,
			);
		});

		it("resolves with a formatter when the file system root has a config file and matches stopDirectory", async () => {
			const root = path.resolve("/");
			const cwd = path.join(root, "repo");
			mockReaddir
				.mockResolvedValueOnce(["totally", "unrelated"])
				.mockResolvedValueOnce([".prettierrc"]);

			const formatter = await resolveFormatter(cwd, { stopDirectory: root });

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "prettier"),
			);
		});

		it("falls back to the package.json of the cwd when no directory up to stopDirectory has a config file", async () => {
			const stopDirectory = path.join(path.resolve("/"), "repo");
			const cwd = path.join(stopDirectory, "packages", "child");
			mockReaddir.mockResolvedValue(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce({
				scripts: { format: "prettier" },
			});

			const formatter = await resolveFormatter(cwd, { stopDirectory });

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "prettier"),
			);
			expect(mockFindPackage).toHaveBeenCalledWith(cwd);
		});
	});

	describe("order", () => {
		it("resolves with biome when order is not provided and multiple config files exist", async () => {
			mockReaddir.mockResolvedValueOnce(["biome.json", ".prettierrc"]);

			const formatter = await resolveFormatter();

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "biome"),
			);
		});

		it("resolves with prettier when order prefers prettier over biome", async () => {
			mockReaddir.mockResolvedValueOnce(["biome.json", ".prettierrc"]);

			const formatter = await resolveFormatter(".", { order: ["prettier"] });

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "prettier"),
			);
		});

		it("throws an error when order lists a formatter more than once", async () => {
			await expect(
				resolveFormatter(".", { order: ["prettier", "prettier"] }),
			).rejects.toThrow("Duplicate formatter name in order: prettier.");
		});

		it("resolves with biome when order only lists formatters without a config file", async () => {
			mockReaddir.mockResolvedValueOnce(["biome.json"]);

			const formatter = await resolveFormatter(".", { order: ["prettier"] });

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "biome"),
			);
		});

		it("resolves with prettier when order prefers prettier and both formatters exist in scripts", async () => {
			mockReaddir.mockResolvedValueOnce([]);
			mockFindPackage.mockResolvedValueOnce({
				scripts: { format: "biome format", lint: "prettier" },
			});

			const formatter = await resolveFormatter(".", { order: ["prettier"] });

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "prettier"),
			);
		});

		it("throws an error when order includes an unknown formatter name", async () => {
			const order: string[] = ["unknown"];

			await expect(
				resolveFormatter(".", { order: order as FormatterName[] }),
			).rejects.toThrow(
				"Unknown formatter name in order: unknown. Known formatters are biome, deno, dprint, oxfmt, prettier.",
			);
		});

		it("resolves with prettier when order prefers prettier and only a package key matches", async () => {
			mockReaddir.mockResolvedValueOnce([]);
			mockFindPackage.mockResolvedValueOnce({ prettier: {} });

			const formatter = await resolveFormatter(".", { order: ["prettier"] });

			expect(formatter).toBe(
				formatters.find((formatter) => formatter.name === "prettier"),
			);
		});
	});

	describe("from config file", () => {
		it.each([
			["biome", "biome.json", [".git", "biome.json", "src"]],
			["deno", "deno.json", [".git", "deno.json", "src"]],
			["dprint", "dprint.json", [".git", "dprint.json", "src"]],
			["oxfmt", ".oxfmtrc.json", [".git", ".oxfmtrc.json", "src"]],
			["oxfmt", ".oxfmtrc.jsonc", [".git", ".oxfmtrc.jsonc", "src"]],
			["oxfmt", "oxfmt.config.ts", [".git", "oxfmt.config.ts", "src"]],
			["oxfmt", "oxfmt.config.mts", [".git", "oxfmt.config.mts", "src"]],
			["biome", "biome.jsonc", [".git", "biome.jsonc", "src"]],
			["deno", "deno.jsonc", [".git", "deno.jsonc", "src"]],
			["dprint", ".dprint.jsonc", [".git", ".dprint.jsonc", "src"]],
			["prettier", ".prettierrc", [".git", ".prettierrc", "src"]],
			["prettier", ".prettierrc.yaml", [".git", ".prettierrc.yaml", "src"]],
			["prettier", "prettier.config.js", [".git", "prettier.config.js", "src"]],
			[
				"oxfmt",
				".oxfmtrc.json and deno.jsonc.bak",
				[".oxfmtrc.json", "deno.jsonc.bak", "prettier.md"],
			],
		])(
			"resolves with %s when %s exist(s)",
			async (formatterName, _, children) => {
				mockReaddir.mockResolvedValueOnce(children);

				const formatter = await resolveFormatter();

				expect(formatter).toBe(
					formatters.find((formatter) => formatter.name === formatterName),
				);
			},
		);
	});

	describe("from .config directory", () => {
		it("resolves with dprint when a parent directory within stopDirectory has a .config/dprint.json", async () => {
			const stopDirectory = path.join(path.resolve("/"), "repo");
			mockReaddir
				.mockResolvedValueOnce(["src"])
				.mockResolvedValueOnce([".config", "child"])
				.mockResolvedValueOnce(["dprint.json"]);

			const formatter = await resolveFormatter(
				path.join(stopDirectory, "child"),
				{ stopDirectory },
			);

			expect(formatter?.name).toBe("dprint");
		});

		it.each(["dprint.json", "dprint.jsonc"])(
			"resolves with dprint when .config/%s exists",
			async (fileName) => {
				mockReaddir
					.mockResolvedValueOnce([".config", "src"])
					.mockResolvedValueOnce([fileName]);

				const formatter = await resolveFormatter("repo");

				expect(formatter?.name).toBe("dprint");
				expect(mockReaddir.mock.calls).toEqual([
					["repo"],
					[path.join("repo", ".config")],
				]);
			},
		);

		it.each([".dprint.json", "biome.json", "prettier.config.js"])(
			"resolves with undefined when only .config/%s exists",
			async (fileName) => {
				mockReaddir
					.mockResolvedValueOnce([".config"])
					.mockResolvedValueOnce([fileName]);
				mockFindPackage.mockResolvedValueOnce(undefined);

				expect(await resolveFormatter()).toBeUndefined();
			},
		);

		it("resolves with undefined without reading .config when it's in the home directory", async () => {
			mockReaddir.mockResolvedValueOnce([".config"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			expect(await resolveFormatter(os.homedir())).toBeUndefined();
			expect(mockReaddir).toHaveBeenCalledOnce();
		});

		it("resolves with undefined when a relative cwd links to the home directory", async () => {
			mockReaddir.mockResolvedValueOnce([".config"]);
			mockRealpath.mockResolvedValue("/real/home");
			mockFindPackage.mockResolvedValueOnce(undefined);

			expect(await resolveFormatter()).toBeUndefined();
			expect(mockReaddir).toHaveBeenCalledOnce();
		});

		it("resolves with dprint when the home directory doesn't exist", async () => {
			mockReaddir
				.mockResolvedValueOnce([".config"])
				.mockResolvedValueOnce(["dprint.json"]);
			mockRealpath.mockRejectedValue(new Error("ENOENT"));

			const formatter = await resolveFormatter();

			expect(formatter?.name).toBe("dprint");
		});

		it("resolves from other files when .config can't be read as a directory", async () => {
			mockReaddir
				.mockResolvedValueOnce([".config", ".prettierrc"])
				.mockRejectedValueOnce(new Error("ENOTDIR: not a directory"));

			const formatter = await resolveFormatter();

			expect(formatter?.name).toBe("prettier");
		});
	});

	describe("from package.json", () => {
		it("resolves with undefined when no config file matches and a package.json cannot be found", async () => {
			mockReaddir.mockResolvedValueOnce(["totally", "unrelated"]);
			mockFindPackage.mockResolvedValueOnce(undefined);

			const formatter = await resolveFormatter();

			expect(formatter).toBeUndefined();
		});

		it.each([
			["biome", "biome format"],
			["biome", "biome check --write"],
			["deno", "deno fmt"],
			["deno", "deno task build"],
			["dprint", "dprint"],
			["dprint", "dprint fmt"],
			["oxfmt", "oxfmt"],
			["prettier", "prettier"],
			["prettier", "npx prettier --write ."],
		])(
			"resolves with %s when %s exists in a script",
			async (formatterName, scriptValue) => {
				mockReaddir.mockResolvedValueOnce([]);
				mockFindPackage.mockResolvedValueOnce({
					scripts: {
						script: scriptValue,
					},
				});

				const formatter = await resolveFormatter();

				expect(formatter).toBe(
					formatters.find((formatter) => formatter.name === formatterName),
				);
			},
		);

		it.each([
			["prettier", { format: "prettier --write .", test: "deno test" }],
			["dprint", { build: "biome lint", format: "dprint fmt" }],
			["deno", { format: "deno fmt", lint: "eslint-plugin-prettier" }],
		])(
			"resolves with %s when its format command runs in a script before other formatters are mentioned",
			async (formatterName, scripts) => {
				mockReaddir.mockResolvedValueOnce([]);
				mockFindPackage.mockResolvedValueOnce({ scripts });

				const formatter = await resolveFormatter();

				expect(formatter).toBe(
					formatters.find((formatter) => formatter.name === formatterName),
				);
			},
		);

		it.each([
			"node scripts/denormalize.js",
			"eslint-config-prettier",
			"prettier-check",
			"biomes format",
		])(
			"resolves with undefined when %s only contains a formatter name within another word",
			async (script) => {
				mockReaddir.mockResolvedValueOnce([]);
				mockFindPackage.mockResolvedValueOnce({ scripts: { script } });

				const formatter = await resolveFormatter();

				expect(formatter).toBeUndefined();
			},
		);

		it.each([["prettier", "prettier"]])(
			"resolves with %s when %s exists as a key",
			async (formatterName, key) => {
				mockReaddir.mockResolvedValueOnce([]);
				mockFindPackage.mockResolvedValueOnce({
					[key]: {},
				});

				const formatter = await resolveFormatter();

				expect(formatter).toBe(
					formatters.find((formatter) => formatter.name === formatterName),
				);
			},
		);
	});

	describe("from package.yaml", () => {
		it.each([
			"prettier:\n  semi: false\n",
			"name: example\r\nprettier: my-prettier-config\r\n",
			'"prettier":\n  semi: false\n',
			"'prettier' :\n  semi: false\n",
		])(
			"resolves with prettier when a top-level prettier key exists in %j",
			async (yaml) => {
				mockReaddir.mockResolvedValueOnce([]);
				mockFindPackage.mockResolvedValueOnce(undefined);
				mockReadFile.mockResolvedValueOnce(yaml);

				const formatter = await resolveFormatter();

				expect(formatter?.name).toBe("prettier");
			},
		);

		it.each([
			"devDependencies:\n  prettier: ^3.0.0\n",
			"# prettier: true\n",
			"prettier-config: true\n",
			"prettier:config: true\n",
			'"prettier: true\n',
		])(
			"resolves with undefined when no top-level prettier key exists in %j",
			async (yaml) => {
				mockReaddir.mockResolvedValueOnce([]);
				mockFindPackage.mockResolvedValueOnce(undefined);
				mockReadFile.mockResolvedValueOnce(yaml);

				expect(await resolveFormatter()).toBeUndefined();
			},
		);

		it("resolves with prettier when a parent directory's package.yaml has a prettier key", async () => {
			const root = path.join(path.resolve("/"), "repo");
			mockReaddir.mockResolvedValueOnce([]);
			mockFindPackage.mockResolvedValueOnce({ name: "child" });
			mockReadFile.mockImplementation((filePath) =>
				filePath === path.join(root, "package.yaml")
					? Promise.resolve("prettier:\n  semi: false\n")
					: Promise.reject(new Error("ENOENT")),
			);

			const formatter = await resolveFormatter(path.join(root, "child"));

			expect(formatter?.name).toBe("prettier");
		});

		it("resolves with another formatter when a package.json script runs it", async () => {
			mockReaddir.mockResolvedValueOnce([]);
			mockFindPackage.mockResolvedValueOnce({
				scripts: { format: "dprint fmt" },
			});
			mockReadFile.mockResolvedValueOnce("prettier:\n  semi: false\n");

			const formatter = await resolveFormatter();

			expect(formatter?.name).toBe("dprint");
		});
	});

	it("resolves with undefined when no config file, scripts, or package keys matched", async () => {
		mockReaddir.mockResolvedValueOnce(["totally", "unrelated"]);
		mockFindPackage.mockResolvedValueOnce({
			otherKey: true,
			scripts: { totally: "unrelated" },
		});

		const formatter = await resolveFormatter();

		expect(formatter).toBeUndefined();
	});
});
