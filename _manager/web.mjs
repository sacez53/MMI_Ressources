// Accès au web depuis le gestionnaire : lire les infos d'un site et vérifier que les liens répondent.
import { UserError } from "./store.mjs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const MAX_HTML = 1_500_000;

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", hellip: "…", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç" };
const decode = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => entities[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();

function meta(html, key) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${key}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  // Le guillemet fermant doit être celui de l'ouverture : « Google's fonts » contient une apostrophe.
  return tag ? decode(tag.match(/content=(["'])([\s\S]*?)\1/i)?.[2] ?? "") : "";
}

/** Raccourcit un texte sans couper un mot. */
export function shorten(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : undefined).replace(/[\s,;:.]+$/, "") + "…";
}

async function askTranslation(text, source) {
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", text);
  url.searchParams.set("langpair", `${source}|fr`);
  const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
  return response.json();
}

/**
 * Traduit un texte en français avec MyMemory (gratuit, sans clé, quota journalier).
 * Renvoie { text, status } : « translated », « french » (déjà en français) ou « failed » (texte d'origine conservé).
 */
export async function translateToFrench(text, pageLang = "") {
  if (!text) return { text, status: "french" };
  // MyMemory refuse les textes de plus de 500 octets.
  let query = text;
  while (Buffer.byteLength(query) > 500) query = shorten(query, query.length - 20);
  try {
    // La langue est d'abord détectée sur le texte : celle déclarée par la page est parfois fausse.
    let data = await askTranslation(query, "Autodetect");
    if (/DISTINCT LANGUAGES/i.test(data.responseDetails ?? "") || data.responseData?.detectedLanguage === "fr") return { text, status: "french" };
    if (!data.responseData?.translatedText) {
      const source = data.responseData?.detectedLanguage || pageLang;
      if (source && source !== "fr") data = await askTranslation(query, source);
    }
    const translated = data.responseData?.translatedText;
    // Quota dépassé ou erreur : le service met son message d'avertissement à la place de la traduction.
    if (Number(data.responseStatus) !== 200 || data.quotaFinished || !translated || /^MYMEMORY WARNING/i.test(translated)) return { text, status: "failed" };
    return { text: decode(translated), status: "translated" };
  } catch {
    return { text, status: "failed" };
  }
}

function checkUrl(raw) {
  let url = String(raw ?? "").trim();
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) throw new Error();
    return u.href;
  } catch {
    throw new UserError("Le lien n'est pas valide. Exemple : https://coolors.co/");
  }
}

/** Lit le titre, la description et la langue d'une page pour pré-remplir le formulaire. */
export async function fetchInfo(raw) {
  const url = checkUrl(raw);
  let response;
  try {
    response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(10_000), headers: { "user-agent": UA, "accept-language": "fr,en;q=0.8" } });
  } catch {
    throw new UserError("Le site ne répond pas. Vérifiez le lien ou remplissez les champs à la main.", 502);
  }
  if (!response.ok) throw new UserError(`Le site a refusé la lecture automatique (code ${response.status}). Remplissez les champs à la main.`, 502);
  if (!/html/i.test(response.headers.get("content-type") ?? "")) throw new UserError("Ce lien n'est pas une page web.", 422);

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < MAX_HTML) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  const html = Buffer.concat(chunks).toString("utf8");

  const siteName = meta(html, "og:site_name");
  const title = meta(html, "og:title") || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const description = meta(html, "description") || meta(html, "og:description");
  const lang = (html.match(/<html[^>]*\slang=["']?([a-z]{2})/i)?.[1] ?? "").toLowerCase();
  const name = siteName || title.split(/\s[|–—·-]\s|:\s/)[0].trim();
  const original = shorten(description, 300);
  const translation = await translateToFrench(original, lang);
  return {
    url: response.url || url,
    name: name.slice(0, 80),
    title,
    description: shorten(translation.text, 220),
    original,
    translation: translation.status,
    lang: lang === "fr" ? "fr" : lang ? "en" : "",
  };
}

/** Vérifie une liste de liens (8 à la fois). */
export async function checkLinks(resources) {
  const results = [];
  let index = 0;
  async function worker() {
    while (index < resources.length) {
      const r = resources[index++];
      const started = Date.now();
      let status, ok, note;
      try {
        let res = await fetch(r.url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(12_000), headers: { "user-agent": UA } });
        if (res.status === 405 || res.status === 404 || res.status === 403) {
          res = await fetch(r.url, { redirect: "follow", signal: AbortSignal.timeout(12_000), headers: { "user-agent": UA } });
          res.body?.cancel().catch(() => {});
        }
        status = res.status;
        ok = res.ok;
        if (status === 403 || status === 429 || status === 401) note = "Le site bloque probablement les vérifications automatiques : ouvrez-le pour contrôler.";
        else if (status === 404 || status === 410) note = "Page introuvable : le lien a sans doute changé.";
        else if (!ok) note = "Le site répond avec une erreur.";
      } catch (e) {
        status = e.name === "TimeoutError" ? "délai dépassé" : "injoignable";
        ok = false;
        note = "Le site ne répond pas. Il peut être en panne ou fermé.";
      }
      results.push({ id: r.id, name: r.name, url: r.url, status, ok, warn: [401, 403, 429].includes(status), note, ms: Date.now() - started });
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, resources.length) }, worker));
  return results.sort((a, b) => Number(a.ok) - Number(b.ok) || a.name.localeCompare(b.name, "fr"));
}
