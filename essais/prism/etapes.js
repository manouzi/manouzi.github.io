/* Les trois étapes : suivre le chiffre, essayer, décider. Chaque phrase vient des calculs reçus. */

import { $, E, EFFETS, MOTS, TYPES, arete, bouton, el, estTable, lettre, mot, noeud, nombre, pluriel, telecharger } from "./outils.js";
import { cheminsLus } from "./carte.js";

export const ETAPES = [["suivre", "1", "Suivre le chiffre"], ["essayer", "2", "Essayer"], ["decider", "3", "Décider"]];
const TOUCHES = ["erreur", "valeurs_differentes", "colonnes_differentes"];

/* --- Phrases --------------------------------------------------------------------------- */

function phrase(e) {
  const v = Object.values(e);
  if (v.every((x) => x === "inconnu")) return "Impossible de conclure.";
  const p = [];
  if (e.valeur === "oui") p.push("La colonne entre dans le calcul.");
  if (e.population === "oui") p.push("Elle décide quelles lignes sont retenues ou regroupées.");
  if (!p.length && e.structure === "oui") p.push("Elle ne sert pas au calcul, mais son absence peut le bloquer.");
  if (v.includes("conteste")) p.push("Un lien est contesté.");
  if (v.includes("inconnu")) p.push("Une partie reste inconnue.");
  return p.join(" ") || "Aucun lien trouvé dans les fichiers.";
}

/** La phrase en haut de l'écran : où j'en suis et ce que ça veut dire. */
export function constat() {
  const { simulation: s, plan, decision } = E.etat;
  if (s && decision) return "Décision enregistrée. Transmets le dossier"
    + (plan.inconnues.length ? `, puis lève ${plan.inconnues.length > 1 ? "les inconnues" : "l'inconnue"} : ${plan.inconnues.map((i) => i.nom).join(", ")}.` : ".");
  if (!s) {
    if (!E.selection) return "Choisissez une colonne dans la carte pour voir quels indicateurs en dépendent.";
    const effets = Object.entries(E.selection.effets_aval);
    if (!effets.length) return `D'où vient « ${E.selection.noeud} » ? Suivez la chaîne ci-dessous, puis essayez un renommage.`;
    const relies = effets.filter(([, e]) => Object.values(e).includes("oui")).length;
    const inconnus = effets.filter(([, e]) => Object.values(e).every((x) => x === "inconnu")).length;
    return `${E.selection.noeud} : ${relies ? pluriel(relies, "indicateur en dépend", "indicateurs en dépendent") : "aucun lien certain avec un indicateur"}`
      + `${inconnus ? `, ${pluriel(inconnus, "consommateur reste inconnu", "consommateurs restent inconnus")}` : ""}.`;
  }
  const touches = s.objets.filter((o) => TOUCHES.includes(o.observe));
  if (touches.length) {
    const indicateurs = touches.filter((o) => o.genre === "indicateur").length;
    const muets = touches.filter((o) => o.observe !== "erreur").length;
    const aFaire = s.reparations.filter((r) => !r.faite).length;
    return `Dans la copie, ${pluriel(touches.length, "objet est touché", "objets sont touchés")}, dont ${pluriel(indicateurs, "indicateur")}.`
      + (muets ? ` Attention : ${muets} sans aucun message d'erreur.` : "")
      + (aFaire ? ` ${pluriel(aFaire, "vue est à corriger", "vues sont à corriger")}.` : "");
  }
  if (plan.verdict === "a_corriger") return "La copie répond, mais le changement complet échoue encore. Regardez l'étape Décider.";
  const n = plan.inconnues.length;
  return `La copie redonne les chiffres de départ. ${n ? `Reste ${pluriel(n, "inconnue")} à traiter avant de décider.` : "Vous pouvez décider."}`;
}

/* --- 1. Suivre le chiffre ------------------------------------------------------------------ */

/** Choisit par défaut la première relation utile, et l'effet le plus parlant. */
export function lireFace(nom = null, effet = null) {
  const s = E.selection;
  const effets = { ...(s?.effets_amont ?? {}), ...(s?.effets_aval ?? {}) };
  const relies = Object.keys(effets).filter((n) => Object.values(effets[n]).some((x) => x === "oui" || x === "conteste"));
  E.face = nom ?? relies[0] ?? Object.keys(effets)[0] ?? null;
  const chemins = E.face ? [...s.amont, ...s.aval].filter((c) => [c.noeuds[0], c.noeuds.at(-1)].includes(E.face)) : [];
  E.effet = effet ?? Object.keys(EFFETS).find((x) => chemins.some((c) => c.effet === x)) ?? null;
}
function cartesRelations(effets, titre, rafraichir) {
  const entrees = Object.entries(effets);
  const lies = entrees.filter(([, e]) => Object.values(e).some((x) => x !== "non"));
  const sans = entrees.filter(([, e]) => Object.values(e).every((x) => x === "non")).map(([n]) => n);
  return [el("h2", {}, titre), lies.map(([n, e]) => el("div", { class: `relation ${E.face === n ? "lue" : ""}` },
    bouton([el("strong", {}, n), el("span", {}, phrase(e))], "face:" + n, () => { lireFace(n); E.animer = true; rafraichir(); }, { "aria-pressed": String(E.face === n) }),
    el("div", { class: "effets" }, Object.keys(EFFETS).map((x) => e[x] === "oui" || e[x] === "conteste"
      ? bouton([lettre(x), EFFETS[x], e[x] === "conteste" && " (contesté)"], `effet:${n}:${x}`, () => { lireFace(n, x); E.animer = true; rafraichir(); }, { "aria-pressed": String(E.face === n && E.effet === x) })
      : el("span", { class: "sans" }, `${EFFETS[x]} : ${MOTS[e[x]] ?? e[x]}`))))),
    sans.length > 0 && el("p", { class: "aide" }, `Aucun lien trouvé dans les fichiers : ${sans.join(", ")}.`)];
}
/** Affiche le fichier avec l'extrait surligné et la référence exacte soulignée. */
function source(o) {
  const texte = E.etat.textes[o.fichier];
  const car = [...texte];  // positions Python : en caractères Unicode, pas en unités UTF-16
  const couper = (a, b) => car.slice(a, b).join("");
  let [debut, fin] = [0, car.length];
  if (o.fichier.endsWith(".json")) {  // le manifeste est long : on garde l'entrée concernée
    debut = couper(0, o.debut).lastIndexOf("{");
    fin = o.fin + couper(o.fin, car.length).indexOf("}") + 1;
  }
  const precis = o.reference !== o.fragment;
  return el("pre", {}, couper(debut, o.debut), el("mark", {}, precis
    ? [couper(o.debut, o.ref_debut), el("b", {}, couper(o.ref_debut, o.ref_fin)), couper(o.ref_fin, o.fin)] : o.fragment), couper(o.fin, fin));
}
function maillon(id, i, agir) {
  const a = arete(id), o = a.occurrences[0], cle = "motif:" + id;
  const champ = el("input", { "data-cle": cle, maxlength: 300, placeholder: "Ce qui te fait douter", value: E.brouillons[cle] ?? "", "aria-label": "Motif de la contestation", oninput: (e) => { E.brouillons[cle] = e.target.value; } });
  return el("li", { class: a.type },
    el("p", { class: "maillon" }, lettre(a.type), el("span", { class: "mono" }, `${a.source} → ${a.cible}`), el("span", { class: "origine" }, `${o.fichier}, ligne ${o.ligne}`)),
    el("p", {}, a.explication, a.certitude === "ambigue" && " Origine ambiguë : ce lien n'est pas certain.", a.occurrences.length > 1 && ` Cité ${a.occurrences.length} fois.`),
    source(o),
    a.conteste
      ? el("p", { class: "contestation" }, `Contesté : ${a.conteste}. `, bouton("Rétablir ce lien", "retablir:" + id, () => agir({ action: "retablir", arete: id }, "Lien rétabli.")))
      : el("details", { class: "contestation" }, el("summary", { "data-cle": "douter:" + id }, "Contester ce lien"),
        el("form", { onsubmit: (e) => { e.preventDefault(); const motif = champ.value; delete E.brouillons[cle]; agir({ action: "contester", arete: id, motif }, "Lien contesté. Les conclusions qui en dépendent ne sont plus certaines."); } },
          champ, el("button", { type: "submit" }, "Contester"))));
}
export function etapeSuivre({ agir, rafraichir, essayer }) {
  const s = E.selection;
  if (!s) return el("div", { class: "vide" }, el("p", {}, "La carte montre tous les liens. Choisissez une colonne à gauche pour suivre son effet, ou un indicateur à droite pour remonter à son calcul."),
    E.etat.suggestion && bouton(`Partir de ${E.etat.suggestion.colonne}`, "exemple", () => essayer.choisir(E.etat.suggestion.colonne), { class: "principal" }));
  const n = noeud(s.noeud), chemins = E.face ? cheminsLus() : [];
  const gauche = [];
  if (Object.keys(s.effets_aval).length) gauche.push(cartesRelations(s.effets_aval, ["Qui dépend de ", el("code", {}, s.noeud), " ?"], rafraichir));
  if (Object.keys(s.effets_amont).length && n.genre !== "dynamique") gauche.push(cartesRelations(s.effets_amont, ["De quoi dépend « ", s.noeud, " » ?"], rafraichir));
  for (const p of noeud(n.objet ?? n.id).problemes ?? []) gauche.push(el("p", {}, mot("inconnu"), ` : ${p.texte}`));
  gauche.push(el("p", { class: "actions" }, estTable(n.objet) && bouton("Exporter cette analyse", "rapport", () => essayer.tenter(() => telecharger("/api/rapport?colonne=" + encodeURIComponent(s.noeud), "rapport-impact.md")))));
  const d = E.etat.dynamiques[E.face] ?? E.etat.dynamiques[s.noeud];
  const droite = d
    ? [el("h2", {}, "Pourquoi l’outil ne conclut pas"), el("p", {}, d.raison), d.definition_partielle && el("pre", {}, d.definition_partielle),
      el("p", {}, "Aucun lien n'est tracé. Ce n'est pas une preuve d'absence d'impact.", d.responsable && ` À vérifier auprès de : ${d.responsable}.`)]
    : chemins.length
      ? [el("h2", {}, "La preuve, étape par étape"), chemins.length > 1 && el("p", { class: "aide" }, `${chemins.length} chemins mènent à ce résultat. Voici le premier ; la carte les montre tous.`),
        el("ol", { class: "chaine" }, chemins[0].aretes.map((id, i) => maillon(id, i, agir)))]
      : [el("h2", {}, "Le SQL"), n.fichier ? el("pre", {}, E.etat.textes[n.fichier]) : null];
  return el("div", { class: "deux" }, el("div", {}, gauche), el("div", {}, droite, s.tronque && el("p", { class: "aide" }, "La liste des chemins est coupée : le graphe en contient trop.")));
}
function listeComplete() {
  return el("details", { class: "liens" }, el("summary", { "data-cle": "tous" }, `Tous les liens de la carte, en texte (${E.etat.aretes.length})`),
    el("ul", {}, E.etat.aretes.map((a) => el("li", {}, lettre(a.type), " ", el("span", { class: "mono" }, `${a.source} → ${a.cible}`), " ",
      el("span", { class: "origine" }, `${a.occurrences[0].fichier}, ligne ${a.occurrences[0].ligne} : ${a.occurrences[0].fragment}`)))));
}

/* --- 2. Essayer --------------------------------------------------------------------------------- */

function tableau(entetes, lignes) {
  return el("div", { class: "defile" }, el("table", {}, el("thead", {}, el("tr", {}, entetes.map((t) => el("th", { scope: "col" }, t)))), el("tbody", {}, lignes)));
}
/** Met en gras les mots qui changent entre deux versions d'un texte. */
function difference(avant, apres) {
  const [a, b] = [avant, apres].map((t) => t.match(/\w+|\s+|[^\w\s]/g) ?? []);
  let i = 0, j = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  const rendre = (m, balise) => el("pre", {}, m.slice(0, i).join(""), el(balise, {}, m.slice(i, m.length - j).join("")), m.slice(m.length - j).join(""));
  return el("div", { class: "diff" }, rendre(a, "del"), rendre(b, "ins"));
}
function lignesResultat(s) {
  const valeur = (o, v) => (o.genre === "indicateur" ? nombre(v) : v ?? "—");
  const touchesDabord = [...s.objets].sort((a, b) => TOUCHES.includes(b.observe) - TOUCHES.includes(a.observe));
  return touchesDabord.map((o) => el("tr", {},
    el("th", { scope: "row" }, o.genre === "vue" ? el("code", {}, o.nom) : o.nom),
    el("td", {}, mot(o.predit), o.raisons.map((r) => el("span", { class: "note" }, r.texte))),
    el("td", {}, mot(o.observe), o.erreur && el("span", { class: "note mono" }, o.erreur), o.concordance === "contredit" && el("strong", { class: "note" }, "La prédiction était fausse.")),
    el("td", {}, o.genre === "dynamique" ? "—" : [valeur(o, o.avant), " → ", el("strong", {}, o.erreur ? "erreur" : valeur(o, o.apres))])));
}
export function etapeEssayer({ agir, aller, essayer }) {
  const s = E.etat.simulation;
  const donnees = blocDonnees(agir);
  if (!s) return el("div", {}, el("div", { class: "vide" },
    el("p", {}, "L'essai se fait dans une copie. L’outil y renomme la colonne, laisse les vues telles quelles, puis interroge chacune. Vos fichiers ne changent pas."),
    bouton("Essayer ce renommage", "essai", essayer.lancer, { class: "principal" })), donnees);
  const aCorriger = s.reparations.filter((r) => !r.faite);
  const vuesCreees = s.objets.filter((o) => o.creation_ok).length, muettes = s.objets.filter((o) => o.genre === "vue" && o.creation_ok && o.erreur).length;
  return el("div", {}, el("div", { class: "deux" },
    el("div", {}, el("h2", {}, "Prédit, puis vérifié"),
      tableau(["Objet", "Prédit en lisant", "Observé en interrogeant", "Départ → copie"], lignesResultat(s)),
      muettes > 0 && el("p", { class: "aide" }, `Les ${vuesCreees} vues ont été créées sans erreur, mais ${pluriel(muettes, "ne répond pas", "ne répondent pas")}. Une création réussie ne prouve rien.`),
      el("p", { class: "aide" }, s.original_preserve ? "Original relu après l'essai : inchangé." : "ATTENTION : l'original a changé pendant l'essai."),
      el("details", {}, el("summary", { "data-cle": "requetes" }, "Requêtes exécutées"), el("pre", {}, s.objets.filter((o) => o.requete).map((o) => o.requete + ";").join("\n")))),
    el("div", {}, el("h2", {}, aCorriger.length ? "Ce qu'il faut corriger" : "Corrections"),
      s.reparations.map((r) => el("div", { class: `correction ${r.faite ? "faite" : ""}` }, el("p", {}, el("code", {}, r.fichier), r.faite ? " : corrigé dans la copie" : ""),
        difference(r.avant, r.apres),
        !r.faite && bouton(`Corriger ${r.vue} dans la copie`, "reparer:" + r.vue, () => agir({ action: "reparer", vue: r.vue }, `${r.vue} est corrigée. Les mêmes requêtes ont été relancées.`), { class: "principal" }))),
      !s.reparations.length && el("p", {}, "Aucune vue ne cite cette colonne avec certitude : rien à corriger automatiquement."),
      !aCorriger.length && bouton("Passer à la décision", "vers-decision", () => aller("decider"), { class: "principal" }))), donnees);
}
function blocDonnees(agir) {
  const zone = el("details", { class: "donnees" }, el("summary", { "data-cle": "donnees" }, "Et avec d'autres données ? Change une valeur fictive"));
  for (const t of E.etat.donnees) {
    const cellule = (ligne, c) => {
      const valeur = ligne[c.nom], retouche = t.retouches.find((r) => r.cle === ligne[t.cle] && r.colonne === c.nom);
      const commun = { "aria-label": `${c.nom}, ${ligne[t.cle]}`, "data-cle": `d:${t.table}:${ligne[t.cle]}:${c.nom}`, class: retouche ? "retouche" : "" };
      const envoyer = (v) => agir({ action: "donnee", table: t.table, cle: ligne[t.cle], colonne: c.nom, valeur: v }, () =>
        Object.entries(E.etat.depart.indicateurs).map(([n, x]) => `${n} : ${x.erreur ? "erreur" : nombre(x.valeur)}`).join(". ") + ".");
      const avant = retouche && el("span", { class: "note" }, `fichier : ${nombre(retouche.avant)}`);
      if (c.saisie === "choix") return el("td", {}, el("select", { ...commun, onchange: (e) => envoyer(e.target.value) },
        valeur === null && el("option", { value: "", selected: true, disabled: true }, "vide"), c.choix.map((v) => el("option", { selected: v === valeur }, v))), avant);
      if (c.saisie === "entier") return el("td", {}, el("input", { ...commun, type: "number", step: 1, value: valeur, placeholder: "vide", onchange: (e) => envoyer(e.target.value === "" ? null : Number(e.target.value)) }), avant);
      return el("td", {}, nombre(valeur));
    };
    zone.append(el("h3", {}, el("code", {}, t.table)), t.cle ? "" : el("p", { class: "aide" }, "Lecture seule : déclare une clé dans donnees/cles.json pour modifier cette table."),
      t.lignes.length ? tableau(t.colonnes.map((c) => c.nom), t.lignes.map((l) => el("tr", {}, t.colonnes.map((c) => cellule(l, c))))) : el("p", {}, "Aucune ligne."));
  }
  zone.append(el("h3", {}, "Ce que renvoient les vues au départ"), el("div", { class: "resultats" }, E.etat.ordre.map((n) => {
    const v = E.etat.depart.vues[n];
    return el("div", {}, el("p", {}, el("code", {}, n)), v.erreur ? el("p", { class: "note mono" }, v.creation_erreur ?? v.erreur)
      : tableau(v.colonnes, v.lignes.map((l) => el("tr", {}, l.map((x) => el("td", { class: typeof x === "number" ? "nombre" : "" }, nombre(x)))))));
  })));
  return zone;
}

/* --- 3. Décider ------------------------------------------------------------------------------------ */

const VERDICTS = {
  pret: "Vous pouvez renommer. Aucune inconnue dans les fichiers du projet.",
  sous_reserve: "Vous pouvez renommer, mais l'ancien nom est peut-être encore lu ailleurs.",
  a_corriger: "Pas encore : au moins un objet reste à corriger à la main.",
};
const POUR = {
  directe: "Simple et définitif. Tout consommateur oublié tombe en erreur le jour même.",
  transition: "L'ancien nom devient une copie en lecture seule. Vous la retirez quand tout le monde a suivi.",
};
export function etapeDecider({ agir, aller, essayer, rafraichir }) {
  const { plan, decision, simulation: s } = E.etat;
  if (!plan) return el("div", { class: "vide" }, el("p", {}, "La décision s'appuie sur un essai. Lancez-le d'abord."), bouton("Essayer ce renommage", "essai", essayer.lancer, { class: "principal" }));
  const choix = E.strategie ?? decision?.strategie ?? plan.conseil ?? "directe";
  const essai = plan.essais.find((e) => e.strategie === choix);
  const fait = (ok, oui, non) => el("li", { class: ok ? "bon" : "mauvais" }, `${ok ? "✓" : "✕"} ${ok ? oui : non}`);
  const carte = (e) => el("label", { class: `strategie ${e.strategie === choix ? "choisie" : ""}` },
    el("input", { type: "radio", name: "strategie", value: e.strategie, checked: e.strategie === choix, "data-cle": "s:" + e.strategie, onchange: () => { E.strategie = e.strategie; E.script = 0; rafraichir(); } }),
    el("strong", {}, e.titre), plan.conseil === e.strategie && el("span", { class: "conseil" }, "conseillé"),
    el("p", {}, POUR[e.strategie]),
    e.erreur ? el("ul", {}, fait(false, "", `Le script échoue : ${e.erreur}`)) : el("ul", {},
      fait(!e.a_reprendre.length, "Tous les chiffres de départ sont retrouvés", `À corriger : ${e.a_reprendre.map((o) => o.nom).join(", ")}`),
      fait(e.sondes.lecture, "L'ancien nom répond encore en lecture", "L'ancien nom ne répond plus en lecture"),
      fait(e.sondes.ecriture, "L'ancien nom accepte encore une écriture", "Écrire dans l'ancien nom échoue"),
      fait(e.retour.identique, "Le retour arrière rend exactement le départ", "Le retour arrière ne rend pas le départ"),
      e.fin && fait(!e.fin.erreur && !e.fin.a_reprendre.length, "L'ancien nom peut ensuite être retiré", "L'ancien nom ne pourra pas être retiré en l'état")));
  const motif = el("textarea", { id: "motif", rows: 3, maxlength: 500, "data-cle": "motif-decision", placeholder: "Pourquoi ce choix, et ce qui te ferait changer d'avis", oninput: (e) => { E.brouillons.decision = e.target.value; } });
  motif.value = E.brouillons.decision ?? decision?.motif ?? "";
  const script = essai.scripts[Math.min(E.script, essai.scripts.length - 1)];
  const enregistree = decision?.strategie === choix && decision.motif === motif.value.trim();
  const attente = s.reparations.filter((r) => !r.faite).length;
  return el("div", {}, el("h2", { class: "verdict" }, VERDICTS[plan.verdict]),
    attente > 0 && el("p", { class: "aide" }, `Le plan ci-dessous inclut déjà ${pluriel(attente, "correction", "corrections")} que vous n'avez pas encore essayée${attente > 1 ? "s" : ""} à l'étape 2. `, bouton("Y revenir", "vers-essai", () => aller("essayer"), { class: "lien" })),
    plan.inconnues.length > 0 && el("ul", { class: "inconnues" }, plan.inconnues.map((i) => el("li", {}, el("strong", {}, i.nom), ` : ${i.texte}`, i.responsable && el("span", { class: "qui" }, ` À demander à : ${i.responsable}.`)))),
    el("fieldset", { class: "strategies" }, el("legend", {}, "Comment déployer ? Les deux scripts ont été exécutés en entier dans une base jetable."), plan.essais.map(carte)),
    el("div", { class: "deux" },
      el("form", { onsubmit: (e) => { e.preventDefault(); delete E.brouillons.decision; agir({ action: "decider", strategie: choix, motif: motif.value }, "Décision enregistrée dans le rapport."); } },
        el("label", { for: "motif" }, el("h3", {}, "Votre décision, en une phrase")), motif,
        el("div", { class: "actions" }, el("button", { type: "submit", class: enregistree ? "" : "principal", "data-cle": "retenir" }, enregistree ? "✓ Décision enregistrée" : `Retenir : ${essai.titre.toLowerCase()}`),
          bouton("Télécharger le dossier", "dossier", () => essayer.tenter(() => telecharger("/api/dossier?jeton=" + E.etat.jeton, "dossier-renommage.zip")), { class: enregistree ? "principal" : "" })),
        el("p", { class: "aide" }, plan.conseil ? "Le dossier contient le rapport, les scripts essayés et les vues corrigées." : "Le dossier ne contient que le rapport : aucun script n'est livré tant qu'un objet reste à corriger.")),
      el("div", {}, el("div", { class: "onglets", role: "group", "aria-label": "Scripts" }, essai.scripts.map((x, i) => bouton(x.nom, "script:" + i, () => { E.script = i; rafraichir(); }, { "aria-pressed": String(x === script) }))),
        el("pre", { class: "script" }, script.texte))));
}

export function dessinerPanneau(outils) {
  const ouverts = new Set([...document.querySelectorAll("#panneau details[open] > summary")].map((x) => x.dataset.cle));
  const { etape } = E;
  $("etapes").replaceChildren(...ETAPES.map(([id, numero, titre]) => bouton([el("span", { class: "numero" }, numero), titre], "etape:" + id, () => outils.aller(id), {
    role: "tab", id: "onglet-" + id, "aria-selected": String(etape === id), "aria-controls": "panneau", tabindex: etape === id ? 0 : -1 })));
  $("panneau").setAttribute("aria-labelledby", "onglet-" + etape);
  const contenu = { suivre: etapeSuivre, essayer: etapeEssayer, decider: etapeDecider }[etape](outils);
  $("panneau").replaceChildren(contenu, etape === "suivre" ? listeComplete() : "");
  for (const x of $("panneau").querySelectorAll("details > summary")) if (ouverts.has(x.dataset.cle)) x.parentElement.open = true;
}
