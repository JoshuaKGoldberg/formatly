import { clearBiomeConfigCache } from "./formatters/formatTextBiome.ts";
import { clearPrettierConfigCache } from "./formatters/requirePrettier.ts";

/**
 * Clears formatter configs cached in memory, so that later calls load them again.
 * Long-lived processes should call this after formatter config files change.
 */
export async function clearConfigCache(): Promise<void> {
	await Promise.all([clearBiomeConfigCache(), clearPrettierConfigCache()]);
}
