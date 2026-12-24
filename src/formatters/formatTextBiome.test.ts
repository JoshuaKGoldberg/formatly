import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearBiomeConfigCache, formatTextBiome } from "./formatTextBiome.ts";

let directory: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

async function formatWithStubBiome(name: string, onShutdown: string) {
	const cwd = path.join(directory, name);
	const packages = path.join(cwd, "node_modules", "@biomejs");

	for (const packageName of ["biome", "js-api", "wasm-nodejs"]) {
		await fs.mkdir(path.join(packages, packageName), { recursive: true });
		await fs.writeFile(
			path.join(packages, packageName, "package.json"),
			'{ "version": "1.0.0" }',
		);
	}

	await fs.writeFile(
		path.join(packages, "js-api", "nodejs.js"),
		`exports.shutdowns = 0;
		exports.Biome = class {
			applyConfiguration() {}
			formatContent(_, content) {
				return { content, diagnostics: [] };
			}
			openProject() {
				return { projectKey: 1 };
			}
			shutdown() {
				exports.shutdowns += 1;
				${onShutdown}
			}
		};`,
	);

	await formatTextBiome({
		cwd,
		filePath: path.join(cwd, "index.ts"),
		text: "",
	});

	return createRequire(path.join(cwd, "index.js"))(
		"@biomejs/js-api/nodejs",
	) as { shutdowns: number };
}

describe(clearBiomeConfigCache, () => {
	it("shuts down every Biome instance once when an earlier one throws", async () => {
		const crashed = await formatWithStubBiome(
			"crashed",
			'throw new Error("Oh no!");',
		);
		const healthy = await formatWithStubBiome("healthy", "");

		await clearBiomeConfigCache();
		await clearBiomeConfigCache();

		expect(crashed.shutdowns).toBe(1);
		expect(healthy.shutdowns).toBe(1);
	});
});
