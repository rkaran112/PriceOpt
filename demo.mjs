import {copyFileSync} from "node:fs";
import {build} from "vite";
process.env.VITE_STATIC = "true";
await build({build:{outDir:"web-demo"}});
copyFileSync("reports/dashboard.json","web-demo/dashboard.json");
