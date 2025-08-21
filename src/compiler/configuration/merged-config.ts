import type { WCFConfig } from "../types/wcf-config.js";
import { defaultConfig } from "./default-config.js";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

async function loadUserConfig() {
    const base = process.cwd();
    const candidates = [
        "wcf-config.js",
        "wcf-config.mjs",
        "wcf-config.cjs",
        "wcf-config.ts",
        "wcf.js",
        "wcf.mjs",
        "wcf.cjs",
        "wcf.ts",
    ];
    for (const file of candidates) {
        const full = path.join(base, file);
        if (!fs.existsSync(full)) continue;
        try {
            console.info("Loading user config:", file);
            const mod = await import(pathToFileURL(full).href);
            console.info("Loaded user config:", mod.default);
            return mod.default || {};
        } catch (error) {
            console.warn("Failed to load", file, error);
        }
    }
    return {};
}

export async function getMergedConfig() {
    const userConfig: WCFConfig = await loadUserConfig();
    return {
        ...defaultConfig,
        ...userConfig,
    };
}
