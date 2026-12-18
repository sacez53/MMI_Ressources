// Propositions de liens : issues GitHub créées avec le modèle « Proposer une ressource ».
// Passe par GitHub CLI (gh), déjà connecté au compte sur cet ordinateur.
import fs from "node:fs";
import { execFile } from "node:child_process";
import { UserError } from "./store.mjs";

const TITLE_PREFIX = "[Ressource]";
const PRICING = { gratuit: "gratuit", freemium: "freemium", payant: "payant" };

function run(command, args, root, timeout = 30_000) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd: root, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" } }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = String(stderr || "");
        reject(error);
      } else resolve(String(stdout));
    });
  });
}

async function gh(root, args) {
  try {
    return await run("gh", args, root);
  } catch (error) {
    if (error.code === "ENOENT") throw new UserError("GitHub CLI n'est pas installé. Installez-le depuis https://cli.github.com puis lancez « gh auth login » dans un terminal.", 503);
    if (/auth login|not logged|authentication/i.test(error.stderr)) throw new UserError("GitHub CLI n'est pas connecté. Lancez « gh auth login » dans un terminal puis réessayez.", 401);
    if (error.killed) throw new UserError("GitHub ne répond pas. Vérifiez la connexion internet.", 504);
    throw new UserError(`GitHub a renvoyé une erreur : ${error.stderr.trim().split("\n").pop() || error.message}`, 502);
  }
}

/** « propriétaire/dépôt » d'après l'adresse du dépôt Git. */
async function repository(root) {
  let url;
  try {
    url = (await run("git", ["remote", "get-url", "origin"], root)).trim();
  } catch {
    throw new UserError("Ce dossier n'est pas relié à un dépôt GitHub.", 409);
  }
  const match = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/i);
  if (!match) throw new UserError("Le dépôt n'est pas hébergé sur GitHub.", 409);
  return match[1];
}

/** Lit les réponses d'un formulaire d'issue GitHub (sections « ### Question »). */
export function parseIssueBody(body) {
  const fields = {};
  const parts = String(body ?? "").replace(/\r\n/g, "\n").split(/^###\s+(.+)$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const value = parts[i + 1].trim();
    fields[parts[i].trim()] = value === "_No response_" ? "" : value;
  }
  return fields;
}

/**
 * Une issue est une proposition si elle vient du formulaire « Proposer une ressource » :
 * titre « [Ressource] … », étiquette « ressource », ou corps contenant les questions du formulaire
 * (l'auteur peut effacer le préfixe du titre, et l'étiquette n'existe pas forcément sur le dépôt).
 */
export function isProposal(issue) {
  const body = String(issue.body ?? "");
  return (
    issue.title.trim().startsWith(TITLE_PREFIX) ||
    issue.labels?.some((l) => l.name === "ressource") ||
    (/^###\s+Nom de la ressource\s*$/m.test(body) && /^###\s+Lien\s*$/m.test(body))
  );
}

const looksLikeUrl = (value) => /^(?:https?:\/\/)?(?:www\.)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/i.test(value.trim());

export function proposalFromIssue(issue, categories) {
  const f = parseIssueBody(issue.body);
  let name = f["Nom de la ressource"] || issue.title.replace(TITLE_PREFIX, "").trim();
  // Issue écrite sans le formulaire : on prend le premier lien trouvé dans le titre ou le texte.
  let link = (f["Lien"] || (Object.keys(f).length ? "" : `${issue.title} ${issue.body ?? ""}`.match(/https?:\/\/[^\s)<>"']+/i)?.[0].replace(/[.,;:!?]+$/, "")) || "").trim();
  // Champs inversés ou lien mis à la place du nom : on garde le lien le plus complet et un nom lisible.
  if (looksLikeUrl(name)) {
    if (!link || !looksLikeUrl(link) || (/^https?:\/\//i.test(name) && !/^https?:\/\//i.test(link))) link = name;
    name = name.replace(/^https?:\/\//i, "").replace(/^www\./, "").replace(/\/.*$/, "");
  }
  const categoryLabel = f["Catégorie"] || "";
  const category = categories.find((c) => c.label.toLowerCase() === categoryLabel.toLowerCase())?.id ?? "";
  const pricing = PRICING[(f["Tarif"] || "").toLowerCase()] ?? "";
  return {
    number: issue.number,
    url: issue.url,
    author: issue.author?.login ?? "",
    createdAt: issue.createdAt,
    name,
    link,
    categoryLabel,
    category,
    pricingLabel: f["Tarif"] || "",
    pricing,
    description: f["Pourquoi est-ce utile ?"] || "",
    // Issue écrite à la main, sans le formulaire : on garde le texte brut pour la relire.
    raw: Object.keys(f).length ? "" : String(issue.body ?? "").trim(),
  };
}

// Pour tester sans toucher GitHub : MMI_MANAGER_FAKE_ISSUES=chemin/vers/issues.json
const fakeFile = process.env.MMI_MANAGER_FAKE_ISSUES;
let fakeIssues = fakeFile ? JSON.parse(fs.readFileSync(fakeFile, "utf8")) : null;

export async function listProposals(root, categories) {
  let issues;
  if (fakeIssues) issues = fakeIssues;
  else {
    const repo = await repository(root);
    issues = JSON.parse(await gh(root, ["issue", "list", "--repo", repo, "--state", "open", "--limit", "100", "--json", "number,title,body,author,createdAt,url,labels"]));
  }
  return issues
    // Toutes les issues ouvertes, sauf le ticket automatique des liens cassés (ce n'est pas une proposition).
    .filter((i) => !i.labels?.some((l) => l.name === "lien-cassé"))
    .map((i) => proposalFromIssue(i, categories))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Ferme une proposition avec un message ; « accepted » ou « refused ». */
export async function closeProposal(root, number, decision, message) {
  const n = Number(number);
  if (!Number.isInteger(n) || n < 1) throw new UserError("Proposition introuvable.", 404);
  if (!["accepted", "refused"].includes(decision)) throw new UserError("Décision invalide.");
  const comment = String(message ?? "").trim().slice(0, 2000);
  if (!comment) throw new UserError("Écrivez un message pour la personne qui a proposé le lien.");
  if (fakeIssues) {
    fakeIssues = fakeIssues.filter((i) => i.number !== n);
    return { ok: true, fake: true };
  }
  const repo = await repository(root);
  await gh(root, ["issue", "close", String(n), "--repo", repo, "--comment", comment, "--reason", decision === "accepted" ? "completed" : "not planned"]);
  return { ok: true };
}
