import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

/**
 * Links a package installed in this repository into a temporary project,
 * along with its bin entries, the way a package manager would install it.
 */
export async function linkPackage(directory: string, packageName: string) {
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
