// Recherche, filtres (synchronisés dans l'URL), tri, favoris et affichage compact.

type Sort = "categorie" | "az" | "recent";
const FILTER_KEYS = ["cat", "prix", "langue", "type"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const FAV_KEY = "mmi-favoris";
const DENSITY_KEY = "mmi-compact";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const grid = $<HTMLDivElement>("grid");
const search = $<HTMLInputElement>("search");
const form = $<HTMLFormElement>("filter-form");
const sortSelect = $<HTMLSelectElement>("sort");
const resultCount = $<HTMLParagraphElement>("result-count");
const empty = $<HTMLDivElement>("empty");
const activeBox = $<HTMLDivElement>("active-filters");
const filterBadge = $<HTMLSpanElement>("filter-badge");
const favToggle = $<HTMLButtonElement>("fav-toggle");
const favCount = $<HTMLSpanElement>("fav-count");
const densityToggle = $<HTMLButtonElement>("density-toggle");
const filtersPanel = $<HTMLElement>("filters");
const backdrop = $<HTMLDivElement>("filters-backdrop");
const openFiltersBtn = $<HTMLButtonElement>("open-filters");

const cards = [...grid.querySelectorAll<HTMLElement>(".card")];
const headings = [...grid.querySelectorAll<HTMLElement>(".group-title")];
const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// --- Favoris -------------------------------------------------------------
const readFavs = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
};
let favs = readFavs();
let favOnly = false;

function renderFavs() {
  for (const btn of grid.querySelectorAll<HTMLButtonElement>("[data-fav]")) {
    const on = favs.has(btn.dataset.fav!);
    btn.setAttribute("aria-pressed", String(on));
    const name = btn.closest(".card")?.querySelector(".card-link")?.firstChild?.textContent ?? "";
    btn.setAttribute("aria-label", `${on ? "Retirer" : "Ajouter"} ${name} ${on ? "des" : "aux"} favoris`);
  }
  favCount.textContent = String(favs.size);
}

grid.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-fav]");
  if (!btn) return;
  const id = btn.dataset.fav!;
  favs.has(id) ? favs.delete(id) : favs.add(id);
  localStorage.setItem(FAV_KEY, JSON.stringify([...favs]));
  renderFavs();
  if (favOnly) apply();
});

// Favoris modifiés dans un autre onglet
window.addEventListener("storage", (e) => {
  if (e.key !== FAV_KEY) return;
  favs = readFavs();
  renderFavs();
  apply();
});

favToggle.addEventListener("click", () => {
  favOnly = !favOnly;
  apply();
});

// --- Lecture / écriture de l'état ---------------------------------------
const checked = (key: FilterKey) =>
  [...form.querySelectorAll<HTMLInputElement>(`input[name="${key}"]:checked`)].map((i) => i.value);

function readUrl() {
  const p = new URLSearchParams(location.search);
  search.value = p.get("q") ?? "";
  for (const key of FILTER_KEYS) {
    const values = new Set((p.get(key) ?? "").split(",").filter(Boolean));
    form.querySelectorAll<HTMLInputElement>(`input[name="${key}"]`).forEach((i) => (i.checked = values.has(i.value)));
  }
  const tri = p.get("tri");
  sortSelect.value = tri === "az" || tri === "recent" ? tri : "categorie";
  favOnly = p.get("favoris") === "1";
}

function writeUrl() {
  const p = new URLSearchParams();
  const q = search.value.trim();
  if (q) p.set("q", q);
  for (const key of FILTER_KEYS) {
    const v = checked(key);
    if (v.length) p.set(key, v.join(","));
  }
  if (sortSelect.value !== "categorie") p.set("tri", sortSelect.value);
  if (favOnly) p.set("favoris", "1");
  const qs = p.toString().replace(/%2C/g, ",");
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}

// --- Tri -----------------------------------------------------------------
function reorder(sort: Sort) {
  grid.dataset.mode = sort;
  let items: HTMLElement[];
  if (sort === "categorie") {
    items = [...headings, ...cards].sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order));
  } else if (sort === "az") {
    items = [...cards].sort((a, b) => a.dataset.name!.localeCompare(b.dataset.name!, "fr"));
  } else {
    items = [...cards].sort(
      (a, b) => b.dataset.added!.localeCompare(a.dataset.added!) || a.dataset.name!.localeCompare(b.dataset.name!, "fr"),
    );
  }
  grid.append(...items);
}

// --- Application des filtres ---------------------------------------------
function apply() {
  const words = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
  const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, checked(k)])) as Record<FilterKey, string[]>;

  let visible = 0;
  const perGroup = new Map<string, number>();
  for (const card of cards) {
    const d = card.dataset;
    const show =
      words.every((w) => d.search!.includes(w)) &&
      (!f.cat.length || f.cat.includes(d.category!)) &&
      (!f.prix.length || f.prix.includes(d.pricing!)) &&
      (!f.langue.length || f.langue.includes(d.lang!)) &&
      (!f.type.length || d.tags!.split(" ").some((t) => f.type.includes(t))) &&
      (!favOnly || favs.has(d.id!));
    card.hidden = !show;
    if (show) {
      visible++;
      perGroup.set(d.category!, (perGroup.get(d.category!) ?? 0) + 1);
    }
  }

  const grouped = sortSelect.value === "categorie";
  for (const h of headings) {
    const n = perGroup.get(h.dataset.group!) ?? 0;
    h.hidden = !grouped || n === 0;
    h.querySelector("span")!.textContent = String(n);
  }

  const label = `${visible} ressource${visible > 1 ? "s" : ""}`;
  resultCount.textContent = favOnly ? `${label} en favoris` : label;
  empty.hidden = visible > 0;
  if (favOnly && favs.size === 0) {
    empty.querySelector(".empty-title")!.textContent = "Aucun favori pour l'instant.";
  } else {
    empty.querySelector(".empty-title")!.textContent = "Aucune ressource ne correspond.";
  }
  document.querySelectorAll("[data-count]").forEach((el) => (el.textContent = String(visible)));

  favToggle.setAttribute("aria-pressed", String(favOnly));
  renderActive(f);
  writeUrl();
}

// Pastilles des filtres actifs, cliquables pour les retirer
function renderActive(f: Record<FilterKey, string[]>) {
  activeBox.replaceChildren();
  let n = 0;
  for (const key of FILTER_KEYS) {
    for (const value of f[key]) {
      const input = form.querySelector<HTMLInputElement>(`input[name="${key}"][value="${value}"]`);
      const text = input?.closest("label")?.querySelector("span")?.textContent ?? value;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "active-chip";
      chip.innerHTML = `<span></span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;
      chip.querySelector("span")!.textContent = text;
      chip.setAttribute("aria-label", `Retirer le filtre ${text}`);
      chip.addEventListener("click", () => {
        if (input) input.checked = false;
        apply();
      });
      activeBox.append(chip);
      n++;
    }
  }
  if (n > 1) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "active-clear";
    clear.textContent = "Tout effacer";
    clear.addEventListener("click", resetAll);
    activeBox.append(clear);
  }
  activeBox.hidden = n === 0;
  filterBadge.hidden = n === 0;
  filterBadge.textContent = String(n);
}

function resetAll() {
  form.reset();
  search.value = "";
  favOnly = false;
  apply();
}

// --- Événements ----------------------------------------------------------
search.addEventListener("input", apply);
form.addEventListener("change", apply);
sortSelect.addEventListener("change", () => {
  reorder(sortSelect.value as Sort);
  apply();
});
document.querySelectorAll("[data-reset]").forEach((b) => b.addEventListener("click", resetAll));

document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  const typing = target.closest("input, textarea, select, [contenteditable]");
  if (e.key === "/" && !typing) {
    e.preventDefault();
    search.focus();
    search.select();
  } else if (e.key === "Escape" && target === search && search.value) {
    search.value = "";
    apply();
  } else if (e.key === "Escape" && filtersPanel.classList.contains("open")) {
    closeFilters();
  }
});

// --- Panneau de filtres (mobile) -----------------------------------------
function openFilters() {
  filtersPanel.classList.add("open");
  backdrop.hidden = false;
  document.body.classList.add("no-scroll");
  openFiltersBtn.setAttribute("aria-expanded", "true");
  $<HTMLButtonElement>("close-filters").focus();
}
function closeFilters() {
  filtersPanel.classList.remove("open");
  backdrop.hidden = true;
  document.body.classList.remove("no-scroll");
  openFiltersBtn.setAttribute("aria-expanded", "false");
  openFiltersBtn.focus();
}
openFiltersBtn.addEventListener("click", openFilters);
$("close-filters").addEventListener("click", closeFilters);
$("apply-filters").addEventListener("click", closeFilters);
backdrop.addEventListener("click", closeFilters);

// --- Affichage compact ---------------------------------------------------
function setCompact(on: boolean) {
  document.body.classList.toggle("compact", on);
  densityToggle.setAttribute("aria-pressed", String(on));
  densityToggle.setAttribute("aria-label", on ? "Affichage en cartes" : "Affichage compact");
  localStorage.setItem(DENSITY_KEY, on ? "1" : "0");
}
densityToggle.addEventListener("click", () => setCompact(!document.body.classList.contains("compact")));

// --- Favicons : repli sur l'initiale si l'icône ne charge pas -------------
const dropIcon = (img: HTMLImageElement) => img.remove();
document.addEventListener(
  "error",
  (e) => {
    const t = e.target;
    if (t instanceof HTMLImageElement && t.closest(".favicon")) dropIcon(t);
  },
  true,
);
grid.querySelectorAll<HTMLImageElement>(".favicon img").forEach((img) => {
  if (img.complete && img.naturalWidth === 0) dropIcon(img);
  else img.addEventListener("load", () => img.naturalWidth <= 1 && dropIcon(img));
});

// --- Démarrage -----------------------------------------------------------
readUrl();
setCompact(localStorage.getItem(DENSITY_KEY) === "1");
renderFavs();
reorder(sortSelect.value as Sort);
apply();
