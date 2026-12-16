// Vérifie la cohérence de src/data/data.json.
// Usage : npm run check            -> structure seule
//         npm run check -- --links -> vérifie aussi que chaque lien répond
import { readFile } from "node:fs/promises";
import { dataWarnings, validateData } from "./validate.mjs";

const data = JSON.parse(await readFile(new URL("../src/data/data.json", import.meta.url), "utf8"));
const errors = validateData(data);

if (errors.length) {
  console.error(`✗ ${errors.length} problème(s) :\n- ` + errors.join("\n- "));
  process.exit(1);
}
for (const w of dataWarnings(data)) console.warn(`⚠ ${w}`);
console.log(`✓ ${data.resources.length} ressources, ${data.categories.length} catégories : données valides.`);

if (process.argv.includes("--links")) {
  console.log("Vérification des liens…");
  const results = await Promise.all(
    data.resources.map(async (r) => {
      try {
        const res = await fetch(r.url, {
          redirect: "follow",
          signal: AbortSignal.timeout(15000),
          headers: { "user-agent": "Mozilla/5.0 (link-check)" },
        });
        return { r, status: res.status };
      } catch (e) {
        return { r, status: e.name };
      }
    }),
  );
  const bad = results.filter(({ status }) => typeof status !== "number" || status >= 400);
  for (const { r, status } of bad) console.warn(`  ⚠ ${status} ${r.name} – ${r.url}`);
  console.log(`${results.length - bad.length}/${results.length} liens répondent correctement.`);
}
