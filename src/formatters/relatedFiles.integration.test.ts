import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkPackage } from "../tests/linkPackage.ts";
import { Formatter, FormatterName } from "../types.ts";
import { formatters } from "./all.ts";

// This test intentionally doesn't mock anything: it runs each formatter with
// and without each of its related files to make sure they change its output.

type Files = Record<string, string>;

interface Project {
	files: Files;
	packages: string[];

	/**
	 * Contents of each related file, and any files to use instead of the project's.
	 */
	relatedFiles: Record<string, { contents: string; files?: Files }>;
}

const editorconfig = {
	contents: "root = true\n\n[*]\nindent_size = 7\nindent_style = space\n",
};
const ignore = { contents: "index.js\n" };

const projects: Record<FormatterName, Project> = {
	biome: {
		files: {
			"biome.json": JSON.stringify({
				formatter: { useEditorconfig: true },
				vcs: { clientKind: "git", enabled: true, useIgnoreFile: true },
			}),
		},
		packages: ["@biomejs/biome"],
		relatedFiles: {
			".editorconfig": editorconfig,
			".git/info/exclude": ignore,
			".gitignore": ignore,
			".ignore": ignore,
			"package.json": {
				contents: JSON.stringify({ type: "commonjs" }),
				// Biome only parses with statements in CommonJS files.
				files: { "biome.json": "{}", "index.js": "with(a){b}\n" },
			},
		},
	},
	deno: {
		files: { "deno.json": "{}" },
		packages: [],
		relatedFiles: {
			".editorconfig": editorconfig,
			".gitignore": ignore,
			"package.json": {
				contents: "{}",
				// Deno doesn't look for a deno.json above a package.json.
				files: { "../deno.json": JSON.stringify({ fmt: { indentWidth: 7 } }) },
			},
		},
	},
	dprint: {
		files: {
			"dprint.json": JSON.stringify({
				plugins: ["./node_modules/@dprint/typescript/plugin.wasm"],
			}),
		},
		packages: ["dprint", "@dprint/typescript"],
		relatedFiles: { ".git/info/exclude": ignore, ".gitignore": ignore },
	},
	oxfmt: {
		files: { ".oxfmtrc.json": "{}" },
		packages: ["oxfmt"],
		relatedFiles: {
			".editorconfig": editorconfig,
			".git/info/exclude": ignore,
			".gitignore": ignore,
			".prettierignore": ignore,
			"package.json": {
				contents: JSON.stringify({ type: "module" }),
				// oxfmt can't load an ES module oxfmt.config.ts in a CommonJS package.
				files: {
					"../package.json": JSON.stringify({ type: "commonjs" }),
					"oxfmt.config.ts": "export default { tabWidth: 7 };\n",
				},
			},
		},
	},
	prettier: {
		files: { ".prettierrc": "{}" },
		packages: ["prettier"],
		relatedFiles: {
			".editorconfig": editorconfig,
			".gitignore": ignore,
			".prettierignore": ignore,
			"package.json": {
				contents: JSON.stringify({ prettier: { tabWidth: 7 } }),
			},
			"package.yaml": { contents: "prettier:\n  tabWidth: 7\n" },
		},
	},
};

const denoVersion = await promisify(execFile)("deno", ["--version"]).then(
	({ stdout }) => /^deno (\d+)\.(\d+)/.exec(stdout)?.slice(1).map(Number),
	() => undefined,
);

let directory: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

async function formatProject(
	formatter: Formatter,
	projectName: string,
	files: Files,
) {
	const project = path.join(directory, projectName);

	await fs.mkdir(path.join(project, ".git"), { recursive: true });

	for (const packageName of projects[formatter.name].packages) {
		await linkPackage(project, packageName);
	}

	for (const [file, contents] of Object.entries({
		// Biome fails with vcs.useIgnoreFile when there's no ignore file to use.
		".gitignore": "unrelated\n",
		"index.js": "function f(){return 1}\n",
		...files,
	})) {
		await fs.mkdir(path.dirname(path.join(project, file)), { recursive: true });
		await fs.writeFile(path.join(project, file), contents);
	}

	const result = await formatter.runner({ cwd: project, patterns: ["."] });

	return {
		result,
		text: await fs.readFile(path.join(project, "index.js"), "utf8"),
	};
}

function isSkipped(name: FormatterName, relatedFile: string) {
	if (name !== "deno" || process.env.CI) {
		return false;
	}

	if (!denoVersion) {
		return true;
	}

	// Deno started reading .editorconfig files in 2.9.
	const [major, minor] = denoVersion;
	return relatedFile === ".editorconfig" && major === 2 && minor < 9;
}

// Windows runs formatters through npx, which can take several seconds each.
describe("relatedFiles (integration)", { timeout: 30_000 }, () => {
	describe.each(formatters)("$name", (formatter) => {
		const project = projects[formatter.name];

		it("only lists files tested here", () => {
			expect(formatter.relatedFiles).toEqual(Object.keys(project.relatedFiles));
		});

		for (const [relatedFile, related] of Object.entries(project.relatedFiles)) {
			it.skipIf(isSkipped(formatter.name, relatedFile))(
				`changes output when ${relatedFile} exists`,
				async () => {
					const files = related.files ?? project.files;

					const withoutFile = await formatProject(formatter, "without", files);
					const withFile = await formatProject(formatter, "with", {
						...files,
						[relatedFile]: related.contents,
					});

					expect(withFile.result).toMatchObject({ code: 0 });
					expect(withFile.text).not.toBe(withoutFile.text);
				},
			);
		}
	});
});
