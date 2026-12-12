// Syntax-checks every source/test file without maintaining a hand-written list.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";

const files = ["index.mjs", "eslint.config.mjs"];
for (const dir of ["lib", "scripts", "test"]) {
  for (const name of readdirSync(dir).filter((entry) => entry.endsWith(".mjs")).sort()) {
    files.push(`${dir}/${name}`);
  }
}

for (const file of files) {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
}
console.log(`checked ${files.length} files`);
