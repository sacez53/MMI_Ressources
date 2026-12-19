// « Mettre en ligne » : enregistre src/data/data.json (et la liste des catégories du formulaire
// « Proposer une ressource ») dans Git puis les envoie sur GitHub.
// Le workflow GitHub Pages reconstruit ensuite le site tout seul.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA_FILE, UserError } from "./store.mjs";
import { isTemplateOutdated, syncTemplate, TEMPLATE_FILE } from "./issue-template.mjs";

const DEPLOY_BRANCH = "main";

const readCategories = (root) => JSON.parse(fs.readFileSync(path.join(root, DATA_FILE), "utf8")).categories;

function git(root, args, timeout = 60_000) {
  return new Promise((resolve, reject) => {
    // Sans terminal : Git ne doit jamais attendre une saisie invisible.
    execFile("git", args, { cwd: root, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = String(stderr || "");
        reject(error);
      } else resolve(String(stdout));
    });
  });
}

export async function publishStatus(root) {
  try {
    await git(root, ["rev-parse", "--show-toplevel"]);
  } catch (error) {
    if (error.code === "ENOENT") throw new UserError("Git n'est pas installé sur cet ordinateur. Installez Git depuis https://git-scm.com puis relancez le gestionnaire.", 503);
    throw new UserError("Ce dossier n'est pas relié à un dépôt Git.", 409);
  }
  const branch = (await git(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  // « git diff » ignore les différences de fins de ligne, contrairement à un simple changement de date du fichier.
  const dataChanged = (await git(root, ["diff", "--numstat", "HEAD", "--", DATA_FILE])).trim() !== "";
  const formChanged = isTemplateOutdated(root, readCategories(root)) || (await git(root, ["diff", "--numstat", "HEAD", "--", TEMPLATE_FILE])).trim() !== "";
  const others = (await git(root, ["status", "--porcelain=v1"]))
    .split("\n")
    .filter(Boolean)
    .map((l) => l.slice(3))
    .filter((p) => p !== DATA_FILE && p !== TEMPLATE_FILE && !p.startsWith(".manager/"));
  let diff = { added: 0, removed: 0 };
  if (dataChanged) {
    const stat = (await git(root, ["diff", "--numstat", "HEAD", "--", DATA_FILE])).trim().split(/\s+/);
    diff = { added: Number(stat[0]) || 0, removed: Number(stat[1]) || 0 };
  }
  let upstream = null, ahead = 0, behind = 0;
  try {
    upstream = (await git(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])).trim();
    [ahead, behind] = (await git(root, ["rev-list", "--left-right", "--count", "HEAD...@{u}"])).trim().split(/\s+/).map(Number);
  } catch {}
  return { branch, deployBranch: DEPLOY_BRANCH, dataChanged, formChanged, diff, otherChanges: others.length, upstream, ahead, behind };
}

let running = false;
export async function publish(root, { message = "", validate } = {}) {
  if (running) throw new UserError("Une mise en ligne est déjà en cours.", 409);
  running = true;
  try {
    const status = await publishStatus(root);
    if (status.branch !== DEPLOY_BRANCH) throw new UserError(`Vous êtes sur la branche « ${status.branch} ». Revenez sur « ${DEPLOY_BRANCH} » pour mettre en ligne.`, 409);
    if (!status.upstream) throw new UserError(`La branche ${status.branch} n'est pas reliée à GitHub.`, 409);
    if (!status.dataChanged && !status.formChanged && !status.ahead) return { published: false, reason: "Rien de nouveau à mettre en ligne." };
    const errors = validate?.() ?? [];
    if (errors.length) throw new UserError(`Les données contiennent ${errors.length} erreur(s) : ${errors[0]}`, 422);

    let commit = null;
    if (status.dataChanged || status.formChanged) {
      const subject = String(message).replace(/\s+/g, " ").trim().slice(0, 120) || "Mise à jour des ressources depuis le gestionnaire";
      try {
        syncTemplate(root, readCategories(root));
        const files = [status.dataChanged && DATA_FILE, status.formChanged && TEMPLATE_FILE].filter(Boolean);
        await git(root, ["add", "--", ...files]);
        // Seuls ces fichiers sont enregistrés, même si d'autres sont en cours de modification.
        await git(root, ["commit", "--quiet", "-m", subject, "--", ...files]);
      } catch (error) {
        if (/user\.(?:name|email)|identity/i.test(error.stderr)) throw new UserError('Git ne connaît pas votre nom. Dans un terminal : git config --global user.name "Votre nom" puis git config --global user.email "votre@email".', 409);
        throw new UserError(`L'enregistrement Git a échoué : ${error.stderr.trim().split("\n").pop() || error.message}`, 500);
      }
      commit = (await git(root, ["rev-parse", "--short", "HEAD"])).trim();
    }
    try {
      await git(root, ["push", "--quiet"], 180_000);
    } catch (error) {
      const detail = error.stderr || "";
      if (/rejected|non-fast-forward|fetch first/i.test(detail)) throw new UserError("GitHub contient des modifications absentes de cet ordinateur. Récupérez-les (git pull) puis recommencez. Vos modifications sont enregistrées localement.", 409);
      if (/authentication|permission|denied|403|could not read/i.test(detail)) throw new UserError("GitHub a refusé l'envoi : connectez-vous à GitHub sur cet ordinateur (par exemple avec GitHub Desktop) puis recommencez.", 401);
      if (error.killed) throw new UserError("L'envoi vers GitHub a pris trop de temps. Vérifiez la connexion puis recommencez.", 504);
      throw new UserError(`L'envoi vers GitHub a échoué : ${detail.trim().split("\n").pop() || error.message}`, 502);
    }
    return { published: true, commit };
  } finally {
    running = false;
  }
}
