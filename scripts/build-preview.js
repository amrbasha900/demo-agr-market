import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await cp("static", "dist", { recursive: true });
for (const file of ["market.js", "state.js", "schema.js"])
  await cp("lib/" + file, "dist/" + file);
await cp("preview/browser.js", "dist/browser.js");
await cp("node_modules/sql.js/dist/sql-wasm-browser.js", "dist/sql.js");
await cp(
  "node_modules/sql.js/dist/sql-wasm-browser.wasm",
  "dist/sql-wasm-browser.wasm",
);
await cp("node_modules/sql.js/LICENSE", "dist/sql-js-LICENSE.txt");
const html = await readFile("static/index.html", "utf8");
await writeFile(
  "dist/index.html",
  html
    .replace(
      '<div id="notice"',
      '<p class="preview-banner">نسخة تجريبية · الحسابات والصفقات محفوظة في هذا المتصفح فقط</p><div id="notice"',
    )
    .replace(
      '<script type="module" src="/app.js"></script>',
      '<script src="/sql.js"></script><script type="module" src="/browser.js"></script>',
    ),
);
