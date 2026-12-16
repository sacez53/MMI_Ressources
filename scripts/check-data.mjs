// Vérifie la cohérence de src/data/data.json.
// Usage : npm run check            -> structure seule
//         npm run check -- --links -> vérifie aussi que chaque lien répond
import { readFile } from "node:fs/promises";

const data = JSON.parse(
  await readFile(new URL("../src/data/data.json", import.meta.url), "utf8"),
);

const errors = [];
const categoryIds = new Set(data.categories.map((c) => c.id));
const tagIds = new Set(Object.keys(data.tags));
const pricingIds = new Set(Object.keys(data.pricing));
const seenIds = new Set();
const seenUrls = new Set();

for (const r of data.resources) {
  const where = `« ${r.name ?? r.id ?? "?"} »`;
  for (const key of ["id", "name", "url", "description", "category", "pricing", "lang", "addedAt"]) {
    if (!r[key]) errors.push(`${where} : champ « ${key} » manquant`);
  }
  if (!/^[a-z0-9-]+$/.test(r.id ?? "")) errors.push(`${where} : id invalide (minuscules, chiffres, tirets)`);
  if (seenIds.has(r.id)) errors.push(`${where} : id en double`);
  seenIds.add(r.id);
  if (seenUrls.has(r.url)) errors.push(`${where} : lien en double`);
  seenUrls.add(r.url);
  try {
    new URL(r.url);
  } catch {
    errors.push(`${where} : URL invalide`);
  }
  if (!categoryIds.has(r.category)) errors.push(`${where} : catégorie inconnue « ${r.category} »`);
  if (!pricingIds.has(r.pricing)) errors.push(`${where} : tarif inconnu « ${r.pricing} »`);
  if (!["fr", "en"].includes(r.lang)) errors.push(`${where} : langue doit être « fr » ou « en »`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.addedAt ?? "")) errors.push(`${where} : date addedAt au format AAAA-MM-JJ`);
  for (const t of r.tags ?? []) {
    if (!tagIds.has(t)) errors.push(`${where} : tag inconnu « ${t} »`);
  }
}

for (const c of data.categories) {
  if (!data.resources.some((r) => r.category === c.id)) {
    errors.push(`Catégorie « ${c.id} » vide`);
  }
}

if (errors.length) {
  console.error(`✗ ${errors.length} problème(s) :\n- ` + errors.join("\n- "));
  process.exit(1);
}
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
