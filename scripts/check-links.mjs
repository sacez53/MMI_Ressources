// Vérifie que chaque lien répond et écrit un rapport Markdown.
// Utilisé chaque semaine par .github/workflows/verifier-liens.yml.
// Usage : node scripts/check-links.mjs [--report rapport.md] [--data autre.json]
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { checkLinks } from "../_manager/web.mjs";

const dataIndex = process.argv.indexOf("--data"); // fichier de données de test (facultatif)
const dataFile = dataIndex > 0 ? process.argv[dataIndex + 1] : new URL("../src/data/data.json", import.meta.url);
const data = JSON.parse(await readFile(dataFile, "utf8"));
const reportIndex = process.argv.indexOf("--report");
const reportFile = reportIndex > 0 ? process.argv[reportIndex + 1] : null;

let results = await checkLinks(data.resources);
// Un site peut être lent ou indisponible quelques secondes : on revérifie les erreurs une minute plus tard.
const failing = results.filter((r) => !r.ok && !r.warn);
if (failing.length) {
  console.log(`${failing.length} erreur(s), nouvelle vérification dans 60 s…`);
  await new Promise((r) => setTimeout(r, 60_000));
  const again = new Map((await checkLinks(data.resources.filter((r) => failing.some((f) => f.id === r.id)))).map((r) => [r.id, r]));
  results = results.map((r) => again.get(r.id) ?? r);
}

const broken = results.filter((r) => !r.ok && !r.warn);
const blocked = results.filter((r) => r.warn);
const category = (id) => data.categories.find((c) => c.id === data.resources.find((r) => r.id === id)?.category)?.label ?? "";
for (const r of broken) console.log(`✗ ${r.status} ${r.name} – ${r.url}`);
console.log(`${results.length - broken.length - blocked.length} liens OK, ${blocked.length} à contrôler, ${broken.length} en erreur.`);

if (reportFile) {
  const lines = [
    `La vérification automatique du ${new Date().toLocaleDateString("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" })} a trouvé **${broken.length} lien(s) en erreur** sur ${results.length}.`,
    "",
    "Ouvrez chaque site : s'il a fermé, supprimez la ressource dans le gestionnaire ; s'il a déménagé, corrigez son adresse.",
    "",
    "| Ressource | Catégorie | Résultat |",
    "| --- | --- | --- |",
    ...broken.map((r) => `| [${r.name}](${r.url}) | ${category(r.id)} | ${r.status} : ${r.note} |`),
  ];
  if (blocked.length) {
    lines.push("", "<details><summary>" + `${blocked.length} site(s) refusent les vérifications automatiques (pas forcément cassés)` + "</summary>", "");
    lines.push(...blocked.map((r) => `- [${r.name}](${r.url}) : ${r.status}`), "", "</details>");
  }
  lines.push("", "_Ce ticket est mis à jour chaque semaine et se ferme tout seul quand tous les liens répondent._");
  await writeFile(reportFile, lines.join("\n") + "\n");
}
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `broken=${broken.length}\n`);
