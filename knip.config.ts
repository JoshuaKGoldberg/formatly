import type { KnipConfig } from "knip";

export default {
	entry: ["src/**/*.test.*"],
	ignoreDependencies: [
		"@biomejs/biome",
		"@biomejs/js-api!",
		"@dprint/typescript",
		"dprint",
		"oxfmt",
		"prettier!",
	],
	ignoreExportsUsedInFile: { interface: true, type: true },
	project: ["!src/tests/**!", "src/**/*.ts!"],
	treatConfigHintsAsErrors: true,
} satisfies KnipConfig;
