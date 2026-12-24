import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkPackage } from "../tests/linkPackage.ts";
import { FormatterName } from "../types.ts";
import { formatters } from "./all.ts";

// This test intentionally doesn't mock anything: it runs each formatter with
// and without each of its related files to make sure they change its output.

const editorconfig =
	"root = true\n\n[*]\nindent_size = 7\nindent_style = space\n";
const ignore = "index.ts\n";
const unformatted = "function f(){return 1}\n";

const dprintConfig = JSON.stringify({
	plugins: ["../node_modules/@dprint/typescript/plugin.wasm"],
});

const relatedFileContents: Record<string, string> = {
	".config/dprint.json": dprintConfig,
	".config/dprint.jsonc": dprintConfig,
	".editorconfig": editorconfig,
	".git/info/exclude": ignore,
	".gitignore": ignore,
	".ignore": ignore,
	".prettierignore": ignore,
	"package.json": JSON.stringify({ prettier: { tabWidth: 7 } }),
	"package.yaml": "prettier:\n  tabWidth: 7\n",
};

const projects: Record<
	FormatterName,
	{ config: [string, unknown]; packages: string[] }
> = {
	biome: {
		config: [
			"biome.json",
			{
				formatter: { useEditorconfig: true },
				vcs: { clientKind: "git", enabled: true, useIgnoreFile: true },
			},
		],
		packages: ["@biomejs/biome"],
	},
	deno: { config: ["deno.json", {}], packages: [] },
	dprint: {
		config: [
			"dprint.json",
			{ plugins: ["./node_modules/@dprint/typescript/plugin.wasm"] },
		],
		packages: ["dprint", "@dprint/typescript"],
	},
	oxfmt: { config: [".oxfmtrc.json", {}], packages: ["oxfmt"] },
	prettier: { config: [".prettierrc", {}], packages: ["prettier"] },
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
	formatter: (typeof formatters)[number],
	projectName: string,
	files: Record<string, string>,
) {
	const project = path.join(directory, projectName);

	await fs.mkdir(path.join(project, ".git"), { recursive: true });

	for (const packageName of projects[formatter.name].packages) {
		await linkPackage(project, packageName);
	}

	for (const [file, contents] of Object.entries({
		// Biome fails with vcs.useIgnoreFile when there's no ignore file to use.
		".gitignore": "unrelated\n",
		"index.ts": unformatted,
		...files,
	})) {
		await fs.mkdir(path.dirname(path.join(project, file)), { recursive: true });
		await fs.writeFile(path.join(project, file), contents);
	}

	await formatter.runner({ cwd: project, patterns: ["."] });

	return await fs.readFile(path.join(project, "index.ts"), "utf8");
}

function isSkipped(name: FormatterName, relatedFile: string) {
	if (name !== "deno" || process.env.CI) {
		return false;
	}

	// Deno started reading .editorconfig files in 2.9.
	const [major, minor] = denoVersion ?? [0, 0];
	return (
		!denoVersion ||
		(relatedFile === ".editorconfig" &&
			(major < 2 || (major === 2 && minor < 9)))
	);
}

describe("relatedFiles (integration)", () => {
	describe.each(formatters)("$name", (formatter) => {
		const [configFile, config] = projects[formatter.name].config;

		for (const relatedFile of formatter.relatedFiles) {
			it.skipIf(isSkipped(formatter.name, relatedFile))(
				`changes output when ${relatedFile} exists`,
				async () => {
					// dprint only looks in .config/ when there's no config file beside it.
					const files: Record<string, string> = relatedFile.startsWith(
						".config/",
					)
						? {}
						: { [configFile]: JSON.stringify(config) };

					const [withoutFile, withFile] = await Promise.all([
						formatProject(formatter, "without", files),
						formatProject(formatter, "with", {
							...files,
							[relatedFile]: relatedFileContents[relatedFile],
						}),
					]);

					expect(withFile).not.toBe(withoutFile);
				},
			);
		}
	});
});
