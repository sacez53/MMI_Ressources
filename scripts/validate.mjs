// Règles de validation de src/data/data.json, partagées par « npm run check » et le gestionnaire.

export const LANGS = ["fr", "en"];

/** Renvoie la liste des problèmes trouvés (tableau vide si tout va bien). */
export function validateData(data) {
  const errors = [];
  if (!data || !Array.isArray(data.categories) || !Array.isArray(data.resources) || !data.tags || !data.pricing) {
    return ["Structure du fichier invalide (categories, tags, pricing, resources)."];
  }
  const categoryIds = new Set();
  for (const c of data.categories) {
    if (!/^[a-z0-9-]+$/.test(c.id ?? "")) errors.push(`Catégorie « ${c.label ?? "?"} » : identifiant invalide`);
    if (categoryIds.has(c.id)) errors.push(`Catégorie « ${c.id} » en double`);
    if (!c.label?.trim()) errors.push(`Catégorie « ${c.id} » : nom manquant`);
    categoryIds.add(c.id);
  }
  const tagIds = new Set(Object.keys(data.tags));
  const pricingIds = new Set(Object.keys(data.pricing));
  const seenIds = new Set();
  const seenUrls = new Set();

  for (const r of data.resources) {
    const where = `« ${r.name ?? r.id ?? "?"} »`;
    for (const key of ["id", "name", "url", "description", "category", "pricing", "lang", "addedAt"]) {
      if (!r[key] || (typeof r[key] === "string" && !r[key].trim())) errors.push(`${where} : champ « ${key} » manquant`);
    }
    if (!/^[a-z0-9-]+$/.test(r.id ?? "")) errors.push(`${where} : id invalide (minuscules, chiffres, tirets)`);
    if (seenIds.has(r.id)) errors.push(`${where} : id en double`);
    seenIds.add(r.id);
    const key = String(r.url ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/#.*$/, "").replace(/\/+$/, "");
    if (seenUrls.has(key)) errors.push(`${where} : lien en double`);
    seenUrls.add(key);
    try {
      const u = new URL(r.url);
      if (!["http:", "https:"].includes(u.protocol)) errors.push(`${where} : le lien doit commencer par http:// ou https://`);
    } catch {
      errors.push(`${where} : URL invalide`);
    }
    if (!categoryIds.has(r.category)) errors.push(`${where} : catégorie inconnue « ${r.category} »`);
    if (!pricingIds.has(r.pricing)) errors.push(`${where} : tarif inconnu « ${r.pricing} »`);
    if (!LANGS.includes(r.lang)) errors.push(`${where} : langue doit être « fr » ou « en »`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.addedAt ?? "")) errors.push(`${where} : date addedAt au format AAAA-MM-JJ`);
    if (!Array.isArray(r.tags)) errors.push(`${where} : tags doit être une liste`);
    for (const t of r.tags ?? []) {
      if (!tagIds.has(t)) errors.push(`${where} : tag inconnu « ${t} »`);
    }
  }

  return errors;
}

/** Points d'attention qui n'empêchent pas la publication. */
export function dataWarnings(data) {
  const warnings = [];
  for (const c of data.categories ?? []) {
    if (!data.resources?.some((r) => r.category === c.id)) warnings.push(`La catégorie « ${c.label} » est vide : elle apparaîtra avec 0 ressource.`);
  }
  return warnings;
}

/**
 * Écrit le JSON dans le même format que le fichier d'origine :
 * une catégorie / une ressource par ligne, ressources groupées par catégorie.
 */
export function serializeData(data) {
  const fmt = (v) => (Array.isArray(v) ? "[" + v.map((x) => JSON.stringify(x)).join(", ") + "]" : JSON.stringify(v));
  const line = (o) => "{ " + Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${fmt(v)}`).join(", ") + " }";
  const obj = (o) => "{\n" + Object.entries(o).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n  }";
  const order = new Map(data.categories.map((c, i) => [c.id, i]));
  const groups = data.categories.map((c) => data.resources.filter((r) => r.category === c.id));
  const orphans = data.resources.filter((r) => !order.has(r.category));
  if (orphans.length) groups.push(orphans);
  const blocks = groups.filter((g) => g.length).map((g) => g.map((r) => "    " + line(r)).join(",\n"));
  return [
    "{",
    '  "categories": [',
    data.categories.map((c) => "    " + line(c)).join(",\n"),
    "  ],",
    `  "tags": ${obj(data.tags)},`,
    `  "pricing": ${obj(data.pricing)},`,
    '  "resources": [',
    blocks.join(",\n\n"),
    "  ]",
    "}",
    "",
  ].join("\n");
}

const EN_WORDS = new Set("the and for of your with to is are you an on from by in this that best our we it its".split(" "));
const FR_WORDS = new Set("le la les des de du et pour un une en sur avec est qui au aux dans ce ces par son sa ses".split(" "));

/**
 * Raisons pour lesquelles une fiche mérite d'être complétée (tableau vide si elle est complète).
 * Ces points n'empêchent pas la publication.
 */
export function incompleteReasons(r) {
  const reasons = [];
  const description = String(r.description ?? "").trim();
  if (!r.tags?.length) reasons.push("Aucun type de ressource");
  if (description.length < 20 || /^(?:[aà] compl[eé]ter|todo|tbd|lorem|xxx|\?+)/i.test(description)) {
    reasons.push("Description à rédiger");
  } else {
    const words = description.toLowerCase().match(/[a-zà-ÿ']+/g) ?? [];
    const en = words.filter((w) => EN_WORDS.has(w)).length;
    const fr = words.filter((w) => FR_WORDS.has(w)).length;
    if (en >= 2 && en > fr) reasons.push("Description en anglais");
  }
  return reasons;
}
