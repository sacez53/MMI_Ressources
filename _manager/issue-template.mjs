// Recopie les catégories du site dans la liste « Catégorie » du formulaire GitHub « Proposer une ressource ».
import fs from "node:fs";
import path from "node:path";

export const TEMPLATE_FILE = ".github/ISSUE_TEMPLATE/proposer-une-ressource.yml";
const OTHER = "Autre / je ne sais pas";

// Un nom simple s'écrit tel quel en YAML ; les autres (« : », « # », nombre, oui/non…) entre guillemets.
const yamlText = (label) => (/^\p{L}[\p{L}\d &/'’().+-]*$/u.test(label) && !/^(?:true|false|yes|no|on|off|null|y|n)$/i.test(label) ? label : JSON.stringify(label));

/** Contenu attendu du formulaire, ou null s'il n'a pas de liste « categorie ». */
export function renderTemplate(text, categories) {
  const pattern = /(^ {4}id: categorie\r?\n(?:(?! {2}- type:).*\r?\n)*? {6}options:(\r?\n))(?: {8}- .*\r?\n)+/m;
  if (!pattern.test(text)) return null;
  const labels = [...categories.map((c) => c.label).filter((l) => l !== OTHER), OTHER];
  return text.replace(pattern, (_, head, eol) => head + labels.map((l) => `        - ${yamlText(l)}${eol}`).join(""));
}

function load(root, categories) {
  const file = path.join(root, TEMPLATE_FILE);
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const expected = renderTemplate(text, categories);
  return expected === null ? null : { file, outdated: expected !== text, expected };
}

export const isTemplateOutdated = (root, categories) => load(root, categories)?.outdated ?? false;

/** Met le formulaire à jour si besoin. */
export function syncTemplate(root, categories) {
  const template = load(root, categories);
  if (template?.outdated) fs.writeFileSync(template.file, template.expected);
}
