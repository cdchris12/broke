// Raise only vulnerable direct dependencies that are below our audited minimums.
// Newer versions selected by upstream are preserved, including major upgrades.
import { readFileSync, writeFileSync } from "node:fs";

const path = "package.json";
const pkg = JSON.parse(readFileSync(path, "utf8"));
const minimums = {
  dependencies: {
    next: "15.5.29",
    react: "19.1.10",
    "react-dom": "19.1.10",
  },
  devDependencies: {
    "eslint-config-next": "15.5.29",
    "puppeteer-core": "26.1.0",
  },
};

const parts = (version) => version.match(/\d+\.\d+\.\d+/)?.[0].split(".").map(Number);
const older = (current, minimum) => {
  const a = parts(current), b = parts(minimum);
  if (!a) return false; // Tags and non-semver ranges are upstream's choice.
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};

for (const [group, dependencies] of Object.entries(minimums)) {
  pkg[group] ??= {};
  for (const [name, minimum] of Object.entries(dependencies)) {
    const current = pkg[group][name];
    if (current && older(current, minimum)) {
      console.log(`[broke] security minimum: ${name} ${current} -> ${minimum}`);
      pkg[group][name] = minimum;
    }
  }
}

// Next 15.5.29 still declares an older PostCSS with known file-read advisories.
pkg.overrides = {
  ...pkg.overrides,
  next: { ...(pkg.overrides?.next ?? {}), postcss: "8.5.34" },
};
writeFileSync(path, JSON.stringify(pkg, null, 2) + "\n");
