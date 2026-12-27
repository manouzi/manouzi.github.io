// L'atelier : modifier un lot sans perdre son brouillon, ou en ouvrir un autre.
import { bouton, changerIdentifiant, changerMontant, el, lireBrut, pluriel } from "./outils.js";

const CLE = "cloud-city-brouillon";
const TAILLE_MAX = 5_000_000;
let brouillon = lire();
let enTexte = false;

function lire() {
  try {
    const garde = JSON.parse(localStorage.getItem(CLE));
    if (Array.isArray(garde?.lignes) && garde.lignes.every((x) => typeof x === "string")) return { lignes: garde.lignes, jour: garde.jour, modifie: true };
  } catch { /* stockage indisponible ou illisible : on repart du lot affiché */ }
  return { lignes: [], jour: null, modifie: false };
}

function garder() {
  try {
    if (brouillon.modifie) localStorage.setItem(CLE, JSON.stringify({ lignes: brouillon.lignes, jour: brouillon.jour }));
    else localStorage.removeItem(CLE);
  } catch { /* le brouillon vivra le temps de la page */ }
}

function reprendre(vue) {
  const source = vue.tentative ? vue.tentative.source : vue.attente;
  brouillon = { lignes: source.map((x) => x.brut), jour: vue.jour, modifie: false };
  garder();
}

export function brouillonExecute() {
  brouillon.modifie = false;
  garder();
}

/** Suit le lot affiché tant que rien n'a été modifié. Un brouillon n'est jamais remplacé d'office. */
export function suivre(vue) {
  if (!brouillon.modifie) reprendre(vue);
}

export function dessinerAtelier(vue, zone, actions) {
  const redessiner = (cle) => {
    dessinerAtelier(vue, zone, actions);
    if (cle) zone.querySelector(`[data-cle="${cle}"]`)?.focus();
  };
  const modifier = (action, cle) => () => { action(); brouillon.modifie = true; garder(); redessiner(cle); };
  const noter = (i, texte) => {
    const premier = !brouillon.modifie;
    brouillon.lignes[i] = texte;
    brouillon.modifie = true;
    garder();
    if (premier) zone.querySelector("#etat-brouillon").replaceChildren(...etatBrouillon());
  };
  const etatBrouillon = () => (brouillon.modifie
    ? [`Brouillon du ${brouillon.jour}, gardé même si vous rechargez la page. `, bouton("Repartir du lot affiché", "atelier-reprendre", () => { reprendre(vue); redessiner(); }, { classe: "lien" })]
    : ["Ce sont les lignes du lot affiché plus haut."]);

  if (vue.tentative?.masquees && !brouillon.modifie) {
    zone.replaceChildren(el("p", { classe: "vide" }, "Ce lot est trop long pour être modifié ici. Ouvrez un fichier plus court, ou choisissez une situation."), ouvrirFichier(vue, actions));
    return;
  }

  const suivantId = () => `E${Math.max(100, ...brouillon.lignes.map((b) => Number(/^E(\d{1,6})$/.exec(lireBrut(b).identifiant ?? "")?.[1] ?? 0))) + 1}`;
  const nouvelle = () => `{"event_id": "${suivantId()}", "event_date": "${brouillon.jour}", "currency": "EUR", "net_ct": 1000}`;
  const structuree = (brut) => { const l = lireBrut(brut); return l.montant !== undefined && l.identifiant !== undefined && /^\s*\{.*\}\s*$/.test(brut); };

  const lignes = brouillon.lignes.map((brut, i) => {
    const { identifiant, montant } = lireBrut(brut);
    const champs = structuree(brut) ? [
      el("input", { classe: "champ-id", "data-cle": `id-${i}`, valeur: identifiant, "aria-label": `Identifiant, ligne ${i + 1}`, spellcheck: "false", oninput: (e) => noter(i, changerIdentifiant(brouillon.lignes[i], e.target.value)) }),
      el("input", { classe: "champ-ct", "data-cle": `ct-${i}`, valeur: montant, "aria-label": `Montant en centimes, ligne ${i + 1}`, spellcheck: "false", oninput: (e) => noter(i, changerMontant(brouillon.lignes[i], e.target.value)) }),
    ] : [el("input", { classe: "champ-brut", "data-cle": `brut-${i}`, valeur: brut, "aria-label": `Texte brut, ligne ${i + 1}`, spellcheck: "false", oninput: (e) => noter(i, e.target.value) })];
    return el("li", {}, el("span", { classe: "numero" }, String(i + 1)), champs,
      bouton("Doubler", `doubler-${i}`, modifier(() => brouillon.lignes.splice(i + 1, 0, brouillon.lignes[i]), `doubler-${i}`), { "aria-label": `Doubler la ligne ${i + 1}` }),
      bouton("Retirer", `retirer-${i}`, modifier(() => brouillon.lignes.splice(i, 1), "atelier-ajouter"), { "aria-label": `Retirer la ligne ${i + 1}` }));
  });

  const texte = el("textarea", { rows: "9", spellcheck: "false", wrap: "off", "data-cle": "atelier-texte", "aria-label": "Contenu du lot, une vente par ligne",
    valeur: brouillon.lignes.join("\n"), oninput: (e) => {
      const premier = !brouillon.modifie;
      brouillon.lignes = e.target.value === "" ? [] : e.target.value.replace(/\n$/, "").split("\n");
      brouillon.modifie = true;
      garder();
      if (premier) zone.querySelector("#etat-brouillon").replaceChildren(...etatBrouillon());
    } });
  const panne = el("input", { type: "checkbox", id: "panne" });

  zone.replaceChildren(
    el("p", { id: "etat-brouillon", classe: "doux" }, etatBrouillon()),
    enTexte ? texte : el("div", {},
      lignes.length ? [el("div", { classe: "atelier-tetes", "aria-hidden": "true" }, el("span"), el("span", {}, "Vente"), el("span", {}, "Montant en centimes")), el("ol", { classe: "atelier-lignes" }, lignes)] : el("p", { classe: "vide" }, "Le lot est vide."),
      el("p", { classe: "doux" }, "Essayez null, true ou \"8000\" comme montant : le contrat ne les confond pas avec un nombre.")),
    el("div", { classe: "barre-actions" },
      enTexte ? null : bouton("Ajouter une vente", "atelier-ajouter", modifier(() => brouillon.lignes.push(nouvelle()), "atelier-ajouter")),
      bouton(enTexte ? "Revenir aux champs" : "Modifier le texte JSON", "atelier-mode", () => { enTexte = !enTexte; redessiner("atelier-mode"); })),
    el("div", { classe: "barre-actions" },
      bouton(`Contrôler ${lignes.length ? `ces ${pluriel(lignes.length, "ligne", "lignes")}` : "ce lot vide"}`, "atelier-executer", () => actions.executer({
        contenu: brouillon.lignes.length ? `${brouillon.lignes.join("\n")}\n` : "", jour: brouillon.jour, interrompre: panne.checked }, true), { classe: "principal" }),
      el("label", { classe: "case-panne", for: "panne" }, panne, " Simuler une panne avant la publication")),
    ouvrirFichier(vue, actions));
}

function ouvrirFichier(vue, actions) {
  const jour = el("input", { type: "date", valeur: vue.jour, required: true, "data-cle": "import-jour" });
  const fichier = el("input", { type: "file", accept: ".jsonl,.ndjson,.json,.txt", required: true, "data-cle": "import-fichier" });
  return el("details", { classe: "import" }, el("summary", {}, "Contrôler un autre fichier"),
    el("form", { onsubmit: (e) => { e.preventDefault(); actions.importer(fichier.files[0], jour.value, TAILLE_MAX); } },
      el("p", {}, "Un fichier JSON Lines avec les champs event_id, event_date, currency et net_ct. Il est lu dans votre navigateur et n'en sort pas."),
      el("label", {}, "Fichier ", fichier), el("label", {}, "Jour du lot ", jour),
      el("button", { type: "submit", "data-cle": "import-envoyer" }, "Contrôler ce fichier")));
}
