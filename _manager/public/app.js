'use strict';

/* Gestionnaire des ressources — interface locale (aucune dépendance). */

const $ = (sel, scope = document) => scope.querySelector(sel);
const $$ = (sel, scope = document) => [...scope.querySelectorAll(sel)];
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const normalize = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hostname = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const linkKey = (url) => String(url ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/#.*$/, '').replace(/\/+$/, '');
const isNew = (date) => Date.now() - Date.parse(date) < 60 * 86400000;
const formatDate = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;

const LANGS = { fr: 'En français', en: 'En anglais' };
const icons = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  wand: '<path d="m15 4 5 5L9 20H4v-5z"/><path d="M13 6l5 5"/>',
};
const icon = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

const state = {
  token: '',
  data: null,
  search: '',
  category: 'all',
  sort: 'category',
  links: null,
  proposals: null,
  proposalsError: '',
  onlyIncomplete: false,
  linksRunning: false,
  publish: null,
};
const workspace = $('#workspace');
const modal = $('#modal');

/* --- Thème -------------------------------------------------------------- */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-btn').textContent = theme === 'dark' ? 'Thème clair' : 'Thème sombre';
}
applyTheme(localStorage.getItem('mmi-manager-theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));

/* --- Communication avec le serveur -------------------------------------- */
async function api(method, path, body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json', 'x-manager-token': state.token },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    setOnline(false);
    throw new Error('Le gestionnaire ne répond plus. Relancez « gerer-ressources.bat ».');
  }
  setOnline(true);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Erreur ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}
function setOnline(online) {
  $('.connection').classList.toggle('offline', !online);
  $('#connection').textContent = online ? 'Sur cet ordinateur' : 'Gestionnaire arrêté';
}

async function reload() {
  state.data = await api('GET', '/api/data');
  $('#count-resources').textContent = state.data.resources.length;
  $('#count-categories').textContent = state.data.categories.length;
  refreshPublishBadge();
}
async function refreshPublishBadge() {
  try {
    state.publish = await api('GET', '/api/publish');
    const pending = state.publish.dataChanged || state.publish.formChanged || state.publish.ahead > 0;
    const badge = $('#pending-badge');
    badge.hidden = !pending;
    badge.textContent = '•';
    badge.title = pending ? 'Des modifications ne sont pas encore en ligne' : '';
  } catch { /* Git absent : le bouton expliquera pourquoi à l'ouverture. */ }
}
/** Applique la réponse d'une modification et rafraîchit l'écran. */
function applyResult(result) {
  const { result: _r, ...data } = result;
  state.data = data;
  $('#count-resources').textContent = data.resources.length;
  $('#count-categories').textContent = data.categories.length;
  refreshPublishBadge();
  render();
}

/* --- Notifications ------------------------------------------------------ */
function toast(message, { error = false, action, onAction, duration = 5000 } = {}) {
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' error' : '');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  if (action) el.querySelector('button').addEventListener('click', () => { el.remove(); onAction(); });
  $('#toast').append(el);
  setTimeout(() => el.remove(), error ? Math.max(duration, 8000) : duration);
}

/* --- Fenêtres ----------------------------------------------------------- */
let closeGuard = null;
function openModal(html, { small = false, guard = null } = {}) {
  $('#modal-content').innerHTML = html;
  modal.classList.toggle('small', small);
  closeGuard = guard;
  if (!modal.open) modal.showModal();
  ($('[autofocus]', modal) || $('.dialog-body input, .dialog-body button, .dialog-foot button', modal))?.focus();
}
async function closeModal(force = false) {
  if (!force && closeGuard && !(await closeGuard())) return;
  closeGuard = null;
  modal.close();
}
modal.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

/** Fenêtre de confirmation. Renvoie true si l'utilisateur confirme. */
function confirmDialog({ title, text, confirm = 'Confirmer', danger = false }) {
  const previous = { html: $('#modal-content').innerHTML, open: modal.open, guard: closeGuard, small: modal.classList.contains('small') };
  return new Promise((resolve) => {
    const done = (value) => {
      if (previous.open && previous.html) {
        $('#modal-content').innerHTML = previous.html;
        modal.classList.toggle('small', previous.small);
        closeGuard = previous.guard;
      } else { closeGuard = null; modal.close(); }
      resolve(value);
    };
    $('#modal-content').innerHTML = `
      <div class="dialog-head"><h2 id="modal-title">${esc(title)}</h2></div>
      <div class="dialog-body"><p class="m0">${text}</p></div>
      <div class="dialog-foot">
        <button type="button" class="btn ghost" data-confirm="no">Annuler</button>
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-confirm="yes">${esc(confirm)}</button>
      </div>`;
    modal.classList.add('small');
    closeGuard = async () => { done(false); return false; };
    if (!modal.open) modal.showModal();
    $('[data-confirm="yes"]', modal).focus();
    $('[data-confirm="yes"]', modal).onclick = () => done(true);
    $('[data-confirm="no"]', modal).onclick = () => done(false);
  });
}

/* --- Navigation --------------------------------------------------------- */
const routes = { ressources: renderResources, propositions: renderProposals, categories: renderCategories, liens: renderLinks, sauvegardes: renderBackups };
function currentRoute() { const r = location.hash.replace(/^#\//, '').split('?')[0]; return routes[r] ? r : 'ressources'; }
function render() {
  const route = currentRoute();
  $$('[data-nav]').forEach((a) => (a.dataset.nav === route ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  routes[route]();
}
window.addEventListener('hashchange', () => { render(); workspace.focus({ preventScroll: true }); window.scrollTo(0, 0); });

const categoryLabel = (id) => state.data.categories.find((c) => c.id === id)?.label ?? id;
function favicon(r) {
  return `<img src="https://icons.duckduckgo.com/ip3/${esc(hostname(r.url))}.ico" alt="" loading="lazy" data-letter="${esc((r.name || '?')[0].toUpperCase())}">`;
}
// Remplace un favicon introuvable par l'initiale du site.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.letter) img.outerHTML = `<span class="fallback" aria-hidden="true">${esc(img.dataset.letter)}</span>`;
}, true);

/* --- Vue : ressources --------------------------------------------------- */
const incompleteCount = () => Object.keys(state.data.incomplete ?? {}).length;
function filteredResources() {
  const q = normalize(state.search.trim());
  const order = new Map(state.data.categories.map((c, i) => [c.id, i]));
  let list = state.data.resources.filter((r) =>
    (state.category === 'all' || r.category === state.category) &&
    (!state.onlyIncomplete || state.data.incomplete?.[r.id]) &&
    (!q || normalize(`${r.name} ${r.description} ${r.url} ${categoryLabel(r.category)} ${r.tags.join(' ')}`).includes(q)));
  const sorters = {
    category: (a, b) => order.get(a.category) - order.get(b.category) || a.name.localeCompare(b.name, 'fr'),
    name: (a, b) => a.name.localeCompare(b.name, 'fr'),
    recent: (a, b) => b.addedAt.localeCompare(a.addedAt) || a.name.localeCompare(b.name, 'fr'),
  };
  return list.sort(sorters[state.sort]);
}

function renderResources() {
  const d = state.data;
  workspace.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Ressources</h1>
        <p>Ajoutez, modifiez ou retirez les liens affichés sur le site. Les changements sont enregistrés tout de suite sur cet ordinateur ; cliquez sur « Mettre en ligne » pour les publier.</p>
      </div>
      <button type="button" class="btn primary" data-action="new">${icon('plus')} Ajouter un lien</button>
    </div>
    ${d.warnings.map((w) => `<p class="notice warn">${esc(w)}</p>`).join('')}
    ${incompleteCount() ? `<div class="notice warn notice-row"><span><strong>${plural(incompleteCount(), 'fiche à compléter', 'fiches à compléter')}</strong> : type de ressource manquant, description à rédiger ou en anglais.</span>
      <button type="button" class="btn small" data-action="toggle-incomplete" aria-pressed="${state.onlyIncomplete}">${state.onlyIncomplete ? 'Afficher toutes les fiches' : 'Afficher seulement celles-ci'}</button></div>` : ''}
    <div class="toolbar">
      <label class="search"><span class="sr-only">Rechercher une ressource</span>${icon('search')}
        <input class="input" type="search" id="search" placeholder="Rechercher par nom, description, lien…  ( / )" value="${esc(state.search)}"></label>
      <label><span class="sr-only">Catégorie</span>
        <select class="select" id="filter-cat">
          <option value="all">Toutes les catégories</option>
          ${d.categories.map((c) => `<option value="${esc(c.id)}" ${state.category === c.id ? 'selected' : ''}>${esc(c.label)} (${d.resources.filter((r) => r.category === c.id).length})</option>`).join('')}
        </select></label>
      <label><span class="sr-only">Trier</span>
        <select class="select" id="sort">
          <option value="category" ${state.sort === 'category' ? 'selected' : ''}>Trier par catégorie</option>
          <option value="name" ${state.sort === 'name' ? 'selected' : ''}>Trier par nom</option>
          <option value="recent" ${state.sort === 'recent' ? 'selected' : ''}>Les plus récents</option>
        </select></label>
    </div>
    <p class="result-count" id="result-count" aria-live="polite"></p>
    <div class="panel" id="table-wrap"></div>`;
  renderTable();
  const search = $('#search');
  search.addEventListener('input', () => { state.search = search.value; renderTable(); });
  $('#filter-cat').addEventListener('change', (e) => { state.category = e.target.value; renderTable(); });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; renderTable(); });
}

function renderTable() {
  const list = filteredResources();
  const total = state.data.resources.length;
  $('#result-count').textContent = list.length === total ? plural(total, 'ressource') : `${list.length} sur ${plural(total, 'ressource')}`;
  if (!list.length) {
    $('#table-wrap').innerHTML = `<div class="empty"><p>Aucune ressource ne correspond.</p><button type="button" class="btn" data-action="clear-filters">Effacer la recherche</button></div>`;
    return;
  }
  $('#table-wrap').innerHTML = `
    <table class="table">
      <thead><tr><th>Ressource</th><th class="hide-sm">Catégorie</th><th class="hide-sm">Prix</th><th class="hide-sm">Langue</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${list.map((r) => `
        <tr>
          <td class="cell-main"><div class="res-name">${favicon(r)}<div class="min0"><strong>${esc(r.name)}</strong>${isNew(r.addedAt) ? '<span class="tag-new">nouveau</span>' : ''}<small title="${esc(r.description)}">${esc(r.description)}</small>${state.data.incomplete?.[r.id] ? `<small class="status-warn">À compléter : ${esc(state.data.incomplete[r.id].join(', ').toLowerCase())}</small>` : ''}</div></div></td>
          <td class="res-cat hide-sm">${esc(categoryLabel(r.category))}</td>
          <td class="hide-sm"><span class="price ${esc(r.pricing)}">${esc(state.data.pricing[r.pricing])}</span></td>
          <td class="hide-sm"><span class="lang">${r.lang.toUpperCase()}</span></td>
          <td><div class="row-actions">
            <a class="btn ghost small" href="${esc(r.url)}" target="_blank" rel="noopener" aria-label="Ouvrir ${esc(r.name)} dans un nouvel onglet" title="Ouvrir le site">${icon('external')}</a>
            <button type="button" class="btn small" data-action="edit" data-id="${esc(r.id)}" aria-label="Modifier ${esc(r.name)}">${icon('edit')}<span class="hide-sm">Modifier</span></button>
            <button type="button" class="btn ghost small" data-action="delete" data-id="${esc(r.id)}" aria-label="Supprimer ${esc(r.name)}" title="Supprimer">${icon('trash')}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table>`;
}

/* --- Formulaire d'une ressource ----------------------------------------- */
function resourceForm(r, draft) {
  const d = state.data;
  const editing = !!r;
  r = r || draft || { name: '', url: '', description: '', category: state.category !== 'all' ? state.category : '', tags: [], pricing: 'gratuit', lang: 'fr', addedAt: today() };
  return `
    <form id="res-form" novalidate>
      <div class="dialog-head"><h2 id="modal-title">${editing ? `Modifier « ${esc(r.name)} »` : draft?.proposal ? `Accepter la proposition n° ${draft.proposal.number}` : 'Ajouter un lien'}</h2>
        <button type="button" class="btn ghost small" data-action="close" aria-label="Fermer">${icon('x')}</button></div>
      <div class="dialog-body">
        <p class="form-error" id="form-error" role="alert" hidden></p>
        ${draft?.proposal ? `<p class="notice">Proposé par <strong>${esc(draft.proposal.author || 'un visiteur')}</strong>. Relisez et complétez la fiche : à l'enregistrement, la proposition sera fermée sur GitHub avec un message de remerciement.</p>` : ''}
        <label class="field"><span>Adresse du site</span>
          <div class="url-row">
            <input class="input" name="url" type="url" inputmode="url" required placeholder="https://…" value="${esc(r.url)}" ${editing ? '' : 'autofocus'}>
            <button type="button" class="btn" data-action="fetch-info">${icon('wand')} Remplir automatiquement</button>
          </div>
          <small id="dup-warning" class="status-warn" role="alert" hidden></small>
          <small id="fetch-hint">Collez le lien puis cliquez sur « Remplir automatiquement » pour récupérer le nom et la description.</small>
        </label>
        <label class="field"><span>Nom</span>
          <input class="input" name="name" required maxlength="80" value="${esc(r.name)}" ${editing ? 'autofocus' : ''}></label>
        <label class="field"><span>Description <small id="desc-count"></small></span>
          <textarea class="textarea" name="description" required maxlength="220" rows="2" placeholder="Une phrase simple : à quoi sert ce site ?">${esc(r.description)}</textarea>
          <small>Écrivez pour un étudiant qui ne connaît pas l'outil. Exemple : « Générateur de palettes de couleurs harmonieuses. »</small></label>
        <div class="grid-2">
          <label class="field"><span>Catégorie</span>
            <select class="select" name="category" required>
              <option value="">Choisir…</option>
              ${d.categories.map((c) => `<option value="${esc(c.id)}" ${r.category === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
            </select></label>
          <label class="field"><span>Date d'ajout</span>
            <input class="input" type="date" name="addedAt" value="${esc(r.addedAt)}">
            <small>Les liens de moins de 60 jours portent l'étiquette « Nouveau ».</small></label>
        </div>
        <fieldset><legend class="legend">Prix</legend><div class="choices">
          ${Object.entries(d.pricing).map(([id, label]) => `<label class="choice"><input type="radio" name="pricing" value="${esc(id)}" ${r.pricing === id ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}
        </div></fieldset>
        <fieldset><legend class="legend">Langue du site</legend><div class="choices">
          ${Object.entries(LANGS).map(([id, label]) => `<label class="choice"><input type="radio" name="lang" value="${id}" ${r.lang === id ? 'checked' : ''}><span>${label}</span></label>`).join('')}
        </div></fieldset>
        <fieldset><legend class="legend">Type de ressource <small class="hint">(plusieurs choix possibles)</small></legend><div class="choices">
          ${Object.entries(d.tags).map(([id, label]) => `<label class="choice"><input type="checkbox" name="tags" value="${esc(id)}" ${r.tags.includes(id) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}
        </div></fieldset>
        <p class="legend m0">Aperçu</p>
        <div class="preview-card" id="preview"></div>
      </div>
      <div class="dialog-foot">
        ${editing ? `<button type="button" class="btn danger spacer" data-action="delete" data-id="${esc(r.id)}">${icon('trash')} Supprimer</button>` : ''}
        <button type="button" class="btn ghost" data-action="close">Annuler</button>
        <button type="submit" class="btn primary">${editing ? 'Enregistrer' : draft?.proposal ? 'Ajouter et fermer la proposition' : 'Ajouter'}</button>
      </div>
    </form>`;
}

function readForm(form) {
  const f = new FormData(form);
  return {
    url: f.get('url').trim(), name: f.get('name').trim(), description: f.get('description').trim(),
    category: f.get('category'), pricing: f.get('pricing'), lang: f.get('lang'), tags: f.getAll('tags'), addedAt: f.get('addedAt'),
  };
}

function openResource(id, draft) {
  const resource = id ? state.data.resources.find((r) => r.id === id) : null;
  let initial;
  openModal(resourceForm(resource, draft), {
    guard: async () => JSON.stringify(readForm($('#res-form'))) === initial ||
      confirmDialog({ title: 'Abandonner les modifications ?', text: 'Ce que vous avez saisi dans ce formulaire ne sera pas enregistré.', confirm: 'Abandonner', danger: true }),
  });
  bindResourceForm(resource, draft?.proposal);
  initial = JSON.stringify(readForm($('#res-form')));
}

function bindResourceForm(resource, proposal) {
  const form = $('#res-form');
  const update = () => {
    const v = readForm(form);
    $('#desc-count').textContent = `${v.description.length}/220`;
    $('#preview').innerHTML = `<div class="res-name">${v.url ? favicon(v) : '<span class="fallback">?</span>'}<div>
      <strong>${esc(v.name || 'Nom du site')}</strong>${v.addedAt && isNew(v.addedAt) ? '<span class="tag-new">nouveau</span>' : ''}
      <small>${esc(v.description || 'Description')}</small>
      <small>${v.pricing ? esc(state.data.pricing[v.pricing]) : ''} · ${esc(LANGS[v.lang] || '')}${v.category ? ' · ' + esc(categoryLabel(v.category)) : ''}${v.tags.length ? ' · ' + v.tags.map((t) => esc(state.data.tags[t])).join(', ') : ''}</small></div></div>`;
  };
  form.addEventListener('input', update);
  update();

  form.url.addEventListener('blur', () => {
    const url = form.url.value.trim();
    if (url && !/^https?:\/\//i.test(url)) form.url.value = `https://${url}`;
    const dup = form.url.value.trim() && state.data.resources.find((r) => linkKey(r.url) === linkKey(form.url.value) && r.id !== resource?.id);
    $('#dup-warning').hidden = !dup;
    if (dup) $('#dup-warning').textContent = `Attention : ce site est déjà dans la liste (« ${dup.name} »).`;
    update();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    const missing = [!v.url && 'l\'adresse', !v.name && 'le nom', !v.description && 'la description', !v.category && 'la catégorie'].filter(Boolean);
    if (missing.length) return showFormError(`Il manque ${missing.join(', ')}.`);
    const submit = $('button[type="submit"]', form);
    submit.disabled = true;
    try {
      const result = await api(resource ? 'PUT' : 'POST', resource ? `/api/resources/${encodeURIComponent(resource.id)}` : '/api/resources', { ...v, revision: state.data.revision });
      await closeModal(true);
      applyResult(result);
      toast(resource ? `« ${result.result.name} » est modifié.` : `« ${result.result.name} » est ajouté.`);
      if (proposal) await finishProposal(proposal.number, 'accepted', `Merci pour la proposition ! « ${result.result.name} » a été ajouté à MMI Ressources ; il apparaîtra sur le site à la prochaine mise à jour.`);
    } catch (error) {
      submit.disabled = false;
      showFormError(error.message);
      if (error.status === 409 && /ailleurs/.test(error.message)) await reload();
    }
  });
}
function showFormError(message) {
  const el = $('#form-error');
  el.textContent = message;
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
}

async function fetchInfo() {
  const form = $('#res-form');
  const button = $('[data-action="fetch-info"]', form);
  const hint = $('#fetch-hint');
  if (!form.url.value.trim()) { form.url.focus(); return showFormError('Collez d\'abord l\'adresse du site.'); }
  button.disabled = true;
  hint.textContent = 'Lecture du site…';
  try {
    const info = await api('POST', '/api/fetch-info', { url: form.url.value });
    form.url.value = info.url;
    form.url.dispatchEvent(new Event('blur'));
    const filled = [];
    if (info.name && !form.name.value.trim()) { form.name.value = info.name; filled.push('le nom'); }
    if (info.description && !form.description.value.trim()) { form.description.value = info.description.slice(0, 220); filled.push('la description'); }
    if (info.lang) { form.querySelector(`input[name="lang"][value="${info.lang}"]`).checked = true; filled.push('la langue'); }
    hint.innerHTML = filled.length
      ? `<span class="status-ok">Rempli : ${filled.join(', ')}.</span> Relisez la description : celle du site est souvent publicitaire ou en anglais.`
      : 'Le site ne donne pas d\'informations exploitables (ou les champs sont déjà remplis).';
    form.dispatchEvent(new Event('input'));
  } catch (error) {
    hint.innerHTML = `<span class="status-warn">${esc(error.message)}</span>`;
  } finally {
    button.disabled = false;
  }
}

async function deleteResource(id) {
  const r = state.data.resources.find((x) => x.id === id);
  if (!r) return;
  const ok = await confirmDialog({ title: 'Supprimer cette ressource ?', text: `« <strong>${esc(r.name)}</strong> » sera retirée du site à la prochaine mise en ligne. Une sauvegarde est conservée.`, confirm: 'Supprimer', danger: true });
  if (!ok) return;
  try {
    const result = await api('DELETE', `/api/resources/${encodeURIComponent(id)}`, { revision: state.data.revision });
    if (modal.open) await closeModal(true);
    applyResult(result);
    toast(`« ${r.name} » est supprimée.`, {
      action: 'Annuler', duration: 9000,
      onAction: async () => {
        try { applyResult(await api('POST', '/api/resources', { ...r, revision: state.data.revision })); toast(`« ${r.name} » est rétablie.`); }
        catch (error) { toast(error.message, { error: true }); }
      },
    });
  } catch (error) { toast(error.message, { error: true }); }
}

/* --- Vue : catégories --------------------------------------------------- */
let categoryDraft = null;
function renderCategories() {
  const d = state.data;
  if (!categoryDraft) categoryDraft = d.categories.map((c) => ({ ...c }));
  const used = (id) => d.resources.filter((r) => r.category === id).length;
  const changed = JSON.stringify(categoryDraft) !== JSON.stringify(d.categories);
  workspace.innerHTML = `
    <div class="page-head">
      <div><h1>Catégories</h1>
        <p>Le nom et la description s'affichent sur le site. L'ordre ici est celui de la colonne de gauche du site. Une catégorie ne peut être supprimée que si elle est vide.</p></div>
      <button type="button" class="btn" data-action="cat-add">${icon('plus')} Nouvelle catégorie</button>
    </div>
    <form id="cat-form">
      <div class="panel">
        ${categoryDraft.map((c, i) => `
          <div class="cat-row">
            <div class="order">
              <button type="button" data-action="cat-up" data-index="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Monter ${esc(c.label)}">▲</button>
              <button type="button" data-action="cat-down" data-index="${i}" ${i === categoryDraft.length - 1 ? 'disabled' : ''} aria-label="Descendre ${esc(c.label)}">▼</button>
            </div>
            <label><span class="sr-only">Nom</span><input class="input" data-index="${i}" data-key="label" value="${esc(c.label)}" maxlength="50" placeholder="Nom" required></label>
            <label class="cat-desc"><span class="sr-only">Description de ${esc(c.label)}</span><input class="input" data-index="${i}" data-key="description" value="${esc(c.description)}" maxlength="160" placeholder="Courte description"></label>
            <span class="cat-used">${c.id && d.categories.some((x) => x.id === c.id) ? plural(used(c.id), 'lien') : 'nouvelle'}</span>
            <button type="button" class="btn ghost small" data-action="cat-remove" data-index="${i}" ${c.id && used(c.id) ? 'disabled title="Déplacez d\'abord ses liens dans une autre catégorie"' : ''} aria-label="Supprimer ${esc(c.label)}">${icon('trash')}</button>
          </div>`).join('')}
      </div>
      <div class="toolbar form-actions">
        <button type="button" class="btn ghost" data-action="cat-reset" ${changed ? '' : 'disabled'}>Annuler les changements</button>
        <button type="submit" class="btn primary" ${changed ? '' : 'disabled'}>Enregistrer les catégories</button>
      </div>
    </form>`;
  $('#cat-form').addEventListener('input', (e) => {
    const { index, key } = e.target.dataset;
    if (index === undefined) return;
    categoryDraft[index][key] = e.target.value;
    const changedNow = JSON.stringify(categoryDraft) !== JSON.stringify(d.categories);
    $('#cat-form [type="submit"]').disabled = !changedNow;
    $('[data-action="cat-reset"]').disabled = !changedNow;
  });
  $('#cat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const result = await api('PUT', '/api/categories', { categories: categoryDraft, revision: d.revision });
      categoryDraft = null;
      applyResult(result);
      toast('Catégories enregistrées.');
    } catch (error) { toast(error.message, { error: true }); }
  });
}

/* --- Vue : vérification des liens --------------------------------------- */
function renderLinks() {
  const results = state.links;
  const bad = results?.filter((r) => !r.ok && !r.warn) ?? [];
  const warn = results?.filter((r) => r.warn) ?? [];
  workspace.innerHTML = `
    <div class="page-head">
      <div><h1>Vérifier les liens</h1>
        <p>Teste chaque adresse pour repérer les sites fermés ou déplacés. Certains grands sites (Behance, Unsplash…) bloquent les vérifications automatiques : ils apparaissent « à contrôler » sans être cassés.</p></div>
      <button type="button" class="btn primary" data-action="check-links" ${state.linksRunning ? 'disabled' : ''}>${state.linksRunning ? 'Vérification en cours…' : results ? 'Relancer la vérification' : 'Lancer la vérification'}</button>
    </div>
    ${state.linksRunning ? `<div class="progress" role="progressbar" aria-label="Vérification en cours"><div></div></div><p class="hint">Environ 20 secondes pour ${plural(state.data.resources.length, 'lien')}.</p>` : ''}
    ${results && !state.linksRunning ? `
      <div class="summary">
        <div class="panel"><strong class="status-ok">${results.length - bad.length - warn.length}</strong><span>liens fonctionnent</span></div>
        <div class="panel"><strong class="status-warn">${warn.length}</strong><span>à contrôler à la main</span></div>
        <div class="panel"><strong class="status-bad">${bad.length}</strong><span>en erreur</span></div>
      </div>
      ${bad.length + warn.length ? `<div class="panel"><table class="table">
        <thead><tr><th>Ressource</th><th>Résultat</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${[...bad, ...warn].map((r) => `<tr>
          <td class="cell-main"><div class="res-name">${favicon(r)}<div class="min0"><strong>${esc(r.name)}</strong><small>${esc(r.url)}</small></div></div></td>
          <td><span class="${r.warn ? 'status-warn' : 'status-bad'}">${esc(r.status)}</span><small class="hint block">${esc(r.note)}</small></td>
          <td><div class="row-actions">
            <a class="btn ghost small" href="${esc(r.url)}" target="_blank" rel="noopener">Ouvrir ${icon('external')}</a>
            <button type="button" class="btn small" data-action="edit" data-id="${esc(r.id)}">Modifier</button>
          </div></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="notice">Tous les liens répondent correctement.</p>'}` : ''}`;
}
async function checkLinks() {
  state.linksRunning = true;
  renderLinks();
  try { state.links = await api('POST', '/api/check-links', {}); }
  catch (error) { toast(error.message, { error: true }); }
  state.linksRunning = false;
  if (currentRoute() === 'liens') renderLinks();
}

/* --- Vue : sauvegardes -------------------------------------------------- */
async function renderBackups() {
  workspace.innerHTML = '<p class="loading">Chargement…</p>';
  let backups;
  try { backups = await api('GET', '/api/backups'); }
  catch (error) { workspace.innerHTML = `<p class="notice error">${esc(error.message)}</p>`; return; }
  if (currentRoute() !== 'sauvegardes') return;
  const labels = (l) => l.replace(/^ajout-/, 'Avant l\'ajout : ').replace(/^modif-/, 'Avant la modification : ').replace(/^suppression-/, 'Avant la suppression : ')
    .replace(/^categories$/, 'Avant la modification des catégories').replace(/^avant-restauration$/, 'Avant une restauration').replace(/-/g, ' ');
  workspace.innerHTML = `
    <div class="page-head"><div><h1>Sauvegardes</h1>
      <p>Une copie du fichier est faite avant chaque modification (les 60 dernières sont gardées, sur cet ordinateur uniquement). Restaurer remplace la liste actuelle par la copie choisie.</p></div></div>
    ${backups.length ? `<div class="panel"><table class="table">
      <thead><tr><th>Date</th><th>Étape</th><th class="hide-sm">Liens</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${backups.map((b) => `<tr>
        <td>${esc(formatDate(b.date))}</td><td>${esc(labels(b.label))}</td><td class="hide-sm">${b.count ?? '?'}</td>
        <td><div class="row-actions"><button type="button" class="btn small" data-action="restore" data-id="${esc(b.id)}" data-date="${esc(formatDate(b.date))}">Restaurer</button></div></td>
      </tr>`).join('')}</tbody></table></div>`
      : '<div class="panel empty">Aucune sauvegarde pour l\'instant : elles apparaîtront après votre première modification.</div>'}`;
}
async function restoreBackup(id, date) {
  const ok = await confirmDialog({ title: 'Restaurer cette sauvegarde ?', text: `La liste reviendra à son état du <strong>${esc(date)}</strong>. L'état actuel est lui-même sauvegardé avant, vous pourrez donc revenir en arrière.`, confirm: 'Restaurer' });
  if (!ok) return;
  try { applyResult(await api('POST', '/api/restore', { id, revision: state.data.revision })); toast('Sauvegarde restaurée.'); }
  catch (error) { toast(error.message, { error: true }); }
}

/* --- Mise en ligne ------------------------------------------------------ */
async function openPublish() {
  openModal(`<div class="dialog-head"><h2 id="modal-title">Mettre en ligne</h2></div><div class="dialog-body"><p class="loading">Vérification…</p></div>`, { small: true });
  let s;
  try { s = await api('GET', '/api/publish'); }
  catch (error) {
    $('#modal-content').innerHTML = `<div class="dialog-head"><h2 id="modal-title">Mettre en ligne</h2></div>
      <div class="dialog-body"><p class="notice error">${esc(error.message)}</p></div>
      <div class="dialog-foot"><button type="button" class="btn" data-action="close">Fermer</button></div>`;
    return;
  }
  const nothing = !s.dataChanged && !s.formChanged && !s.ahead;
  $('#modal-content').innerHTML = `
    <div class="dialog-head"><h2 id="modal-title">Mettre en ligne</h2>
      <button type="button" class="btn ghost small" data-action="close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="dialog-body">
      ${nothing ? '<p class="m0">Tout est déjà en ligne : aucune modification en attente.</p>' : `
        <p class="mt0">${s.dataChanged ? `La liste des ressources a changé (${plural(s.diff.added, 'ligne ajoutée', 'lignes ajoutées')}, ${plural(s.diff.removed, 'ligne retirée', 'lignes retirées')}).` : s.formChanged ? '' : 'Des modifications déjà enregistrées attendent d\'être envoyées.'}${s.formChanged ? ' Les catégories du formulaire « Proposer un lien » seront mises à jour.' : ''}
        Ces changements seront envoyés sur GitHub ; le site se met à jour tout seul en 1 à 2 minutes.</p>
        ${s.dataChanged || s.formChanged ? `<label class="field"><span>Résumé des changements <small>(facultatif)</small></span>
          <input class="input" id="publish-message" maxlength="120" placeholder="Ex. : Ajout de 3 sites de typographie" autofocus></label>` : ''}
        ${s.branch !== s.deployBranch ? `<p class="notice warn">Vous êtes sur la branche « ${esc(s.branch)} » : revenez sur « ${esc(s.deployBranch)} » pour publier.</p>` : ''}
        ${s.behind ? '<p class="notice warn">GitHub contient des modifications plus récentes que cet ordinateur. Récupérez-les d\'abord (git pull).</p>' : ''}
        <p class="hint">Seuls les ressources et le formulaire de proposition sont envoyés, même si d'autres fichiers du projet sont en cours de modification.</p>
        <p class="form-error" id="publish-error" role="alert" hidden></p>`}
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn ghost" data-action="close">${nothing ? 'Fermer' : 'Annuler'}</button>
      ${nothing ? '' : '<button type="button" class="btn primary" data-action="publish">Mettre en ligne</button>'}
    </div>`;
  $('#publish-message')?.focus();
}
async function publish() {
  const button = $('[data-action="publish"]');
  button.disabled = true;
  button.textContent = 'Envoi en cours…';
  try {
    const result = await api('POST', '/api/publish', { message: $('#publish-message')?.value ?? '' });
    await closeModal(true);
    refreshPublishBadge();
    toast(result.published ? 'Envoyé ! Le site sera à jour dans 1 à 2 minutes.' : result.reason, { duration: 8000 });
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Réessayer';
    const el = $('#publish-error');
    el.textContent = error.message;
    el.hidden = false;
  }
}

/* --- Vue : propositions ------------------------------------------------- */
async function loadProposals(force = false) {
  if (state.proposals && !force) return;
  state.proposalsError = '';
  if (currentRoute() === 'propositions') workspace.innerHTML = '<p class="loading">Lecture des propositions sur GitHub…</p>';
  try { state.proposals = await api('GET', '/api/proposals'); }
  catch (error) { state.proposals = null; state.proposalsError = error.message; }
  $('#count-proposals').textContent = state.proposals?.length || '';
  if (currentRoute() === 'propositions') renderProposals();
}

function renderProposals() {
  if (!state.proposals && !state.proposalsError) { loadProposals(); return; }
  const list = state.proposals ?? [];
  workspace.innerHTML = `
    <div class="page-head">
      <div><h1>Propositions</h1>
        <p>Issues ouvertes sur GitHub : liens proposés avec le bouton « Proposer un lien » du site, ou messages écrits librement. Acceptez-les pour pré-remplir le formulaire, ou refusez-les avec un mot d'explication.</p></div>
      <button type="button" class="btn" data-action="proposals-reload">Actualiser</button>
    </div>
    ${state.proposalsError ? `<p class="notice error">${esc(state.proposalsError)}</p>` : ''}
    ${!state.proposalsError && !list.length ? '<div class="panel empty">Aucune issue ouverte sur GitHub.</div>' : ''}
    <div class="proposals">${list.map((p) => {
      const dup = p.link && state.data.resources.find((r) => linkKey(r.url) === linkKey(p.link));
      return `<article class="panel proposal">
        <div class="proposal-head">
          <div class="res-name">${p.link ? favicon({ url: p.link, name: p.name }) : '<span class="fallback">?</span>'}<div class="min0">
            <strong>${esc(p.name)}</strong><small>${esc(p.link || 'Lien non renseigné')}</small></div></div>
          <a class="btn ghost small" href="${esc(p.url)}" target="_blank" rel="noopener">n° ${p.number} sur GitHub ${icon('external')}</a>
        </div>
        ${p.description ? `<p class="proposal-text">${esc(p.description)}</p>` : ''}
        ${p.raw ? `<pre class="proposal-raw">${esc(p.raw)}</pre>` : ''}
        <p class="hint">Catégorie : ${esc(p.categoryLabel || '—')} · Prix : ${esc(p.pricingLabel || '—')} · par ${esc(p.author || '?')}, le ${esc(new Date(p.createdAt).toLocaleDateString('fr-FR'))}</p>
        ${dup ? `<p class="status-warn">Ce site est déjà dans la liste : « ${esc(dup.name)} ».</p>` : ''}
        <div class="row-actions">
          <button type="button" class="btn ghost" data-action="proposal-refuse" data-number="${p.number}">Refuser…</button>
          <button type="button" class="btn primary" data-action="proposal-accept" data-number="${p.number}" ${dup ? 'disabled' : ''}>Accepter…</button>
        </div>
      </article>`;
    }).join('')}</div>`;
}

function acceptProposal(number) {
  const p = state.proposals.find((x) => x.number === number);
  let url = p.link;
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  openResource(null, {
    name: p.name, url: url || '', description: p.description.replace(/\s+/g, ' ').slice(0, 220),
    category: p.category, tags: [], pricing: p.pricing || 'gratuit', lang: 'fr', addedAt: today(), proposal: p,
  });
}

async function refuseProposal(number) {
  const p = state.proposals.find((x) => x.number === number);
  const dup = p.link && state.data.resources.find((r) => linkKey(r.url) === linkKey(p.link));
  const reasons = {
    duplicate: `Merci pour la proposition ! « ${dup?.name ?? p.name} » est déjà présent sur MMI Ressources.`,
    scope: 'Merci pour la proposition ! Ce site ne correspond pas tout à fait aux ressources du site, je ne l\'ajoute pas pour le moment.',
    broken: 'Merci pour la proposition ! Le lien ne fonctionne pas : n\'hésitez pas à en proposer un nouveau avec la bonne adresse.',
  };
  openModal(`
    <div class="dialog-head"><h2 id="modal-title">Refuser « ${esc(p.name)} »</h2>
      <button type="button" class="btn ghost small" data-action="close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="dialog-body">
      <fieldset><legend class="legend">Raison</legend><div class="choices">
        <label class="choice"><input type="radio" name="reason" value="duplicate" ${dup ? 'checked' : ''}><span>Déjà présent</span></label>
        <label class="choice"><input type="radio" name="reason" value="scope" ${dup ? '' : 'checked'}><span>Hors sujet</span></label>
        <label class="choice"><input type="radio" name="reason" value="broken"><span>Lien cassé</span></label>
      </div></fieldset>
      <label class="field"><span>Message publié sur GitHub</span>
        <textarea class="textarea" id="refuse-message" rows="4" maxlength="2000">${esc(reasons[dup ? 'duplicate' : 'scope'])}</textarea>
        <small>La proposition sera fermée ; la personne reçoit ce message par notification GitHub.</small></label>
      <p class="form-error" id="refuse-error" role="alert" hidden></p>
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn ghost" data-action="close">Annuler</button>
      <button type="button" class="btn danger" id="refuse-confirm">Refuser et fermer</button>
    </div>`, { small: true });
  $$('input[name="reason"]', modal).forEach((input) => input.addEventListener('change', () => { $('#refuse-message').value = reasons[input.value]; }));
  $('#refuse-confirm').onclick = async () => {
    $('#refuse-confirm').disabled = true;
    try {
      await finishProposal(number, 'refused', $('#refuse-message').value, true);
      await closeModal(true);
    } catch (error) {
      $('#refuse-confirm').disabled = false;
      $('#refuse-error').textContent = error.message;
      $('#refuse-error').hidden = false;
    }
  };
}

/** Ferme la proposition sur GitHub et la retire de la liste. */
async function finishProposal(number, decision, message, rethrow = false) {
  try {
    await api('POST', `/api/proposals/${number}/close`, { decision, message });
    state.proposals = state.proposals.filter((p) => p.number !== number);
    $('#count-proposals').textContent = state.proposals.length || '';
    toast(decision === 'accepted' ? `Proposition n° ${number} fermée avec un remerciement.` : `Proposition n° ${number} refusée.`);
    if (currentRoute() === 'propositions') renderProposals();
  } catch (error) {
    if (rethrow) throw error;
    toast(`La ressource est enregistrée, mais la proposition n'a pas pu être fermée : ${error.message}`, { error: true });
  }
}

/* --- Actions ------------------------------------------------------------ */
const actions = {
  new: () => openResource(),
  edit: (el) => openResource(el.dataset.id),
  delete: (el) => deleteResource(el.dataset.id),
  close: () => closeModal(),
  'fetch-info': fetchInfo,
  'clear-filters': () => { state.search = ''; state.category = 'all'; state.onlyIncomplete = false; renderResources(); },
  'toggle-incomplete': () => { state.onlyIncomplete = !state.onlyIncomplete; renderResources(); },
  'proposal-accept': (el) => acceptProposal(Number(el.dataset.number)),
  'proposal-refuse': (el) => refuseProposal(Number(el.dataset.number)),
  'proposals-reload': () => loadProposals(true),
  'cat-add': () => { categoryDraft.push({ id: '', label: '', description: '' }); renderCategories(); $$('#cat-form input[data-key="label"]').at(-1).focus(); },
  'cat-remove': (el) => { categoryDraft.splice(Number(el.dataset.index), 1); renderCategories(); },
  'cat-up': (el) => moveCategory(Number(el.dataset.index), -1),
  'cat-down': (el) => moveCategory(Number(el.dataset.index), 1),
  'cat-reset': () => { categoryDraft = null; renderCategories(); },
  'check-links': checkLinks,
  restore: (el) => restoreBackup(el.dataset.id, el.dataset.date),
  'publish-open': openPublish,
  publish,
  theme: () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('mmi-manager-theme', next);
    applyTheme(next);
  },
  stop: async () => {
    if (!(await confirmDialog({ title: 'Arrêter le gestionnaire ?', text: 'Vos modifications sont déjà enregistrées. Pour le rouvrir, relancez « gerer-ressources.bat ».', confirm: 'Arrêter' }))) return;
    try { await api('POST', '/api/stop', {}); } catch {}
    document.body.innerHTML = '<main class="stopped"><h1>Gestionnaire arrêté</h1><p>Vous pouvez fermer cet onglet. Pour le rouvrir, double-cliquez sur <strong>gerer-ressources.bat</strong> dans le dossier du projet.</p></main>';
  },
};
function moveCategory(index, delta) {
  const [item] = categoryDraft.splice(index, 1);
  categoryDraft.splice(index + delta, 0, item);
  renderCategories();
  $(`[data-action="${delta < 0 ? 'cat-up' : 'cat-down'}"][data-index="${index + delta}"]`)?.focus();
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled || !actions[el.dataset.action]) return;
  e.preventDefault();
  actions[el.dataset.action](el);
});

// Raccourcis : « / » recherche, « n » nouveau lien.
document.addEventListener('keydown', (e) => {
  if (modal.open || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (e.key === '/' && $('#search')) { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'n' && currentRoute() === 'ressources') { e.preventDefault(); openResource(); }
});
// Changements de catégories non enregistrés : prévenir avant de quitter la page.
window.addEventListener('beforeunload', (e) => {
  if (categoryDraft && state.data && JSON.stringify(categoryDraft) !== JSON.stringify(state.data.categories)) e.preventDefault();
});
window.addEventListener('hashchange', () => { if (currentRoute() !== 'categories') categoryDraft = null; });

/* --- Démarrage ---------------------------------------------------------- */
(async () => {
  try {
    state.token = (await api('GET', '/api/session')).token;
    await reload();
    render();
    loadProposals();
  } catch (error) {
    workspace.innerHTML = `<p class="notice error">${esc(error.message)}</p>`;
  }
})();
