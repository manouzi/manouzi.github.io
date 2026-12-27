// Schémas : mur des ventes, barres et cascade, frise de la nuit.

import { appeler, differe, ecart, euros, h, heure, nombre, pluriel, provenance, repli, tableau } from "./briques.js";

const couleur = (lot) => `var(--${lot.toLowerCase()})`;

// Mur des ventes : un carré par ligne de la table. Rangés par identifiant, les doublons se superposent.

export function mur(execution, { range = "ecriture", compact = false } = {}) {
  return differe(appeler(`/api/lignes?execution=${execution}`), (d) => dessinerMur(d, range, compact));
}

function placer(lignes, colonnes, cleGroupe, rangDans) {
  const PAS = 21, TITRE = 24;
  const groupes = new Map();
  for (const l of lignes) {
    const cle = cleGroupe(l);
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(l);
  }
  const places = new Map(), titres = [];
  let y = 0;
  for (const [nom, membres] of groupes) {
    const rang = rangDans(membres);
    titres.push({ nom, y: y + 14, membres });
    let dernier = 0;
    for (const l of membres) {
      const i = rang(l), decalage = 5 * (rangDans === parIdentifiant ? l.rang - 1 : 0);
      dernier = Math.max(dernier, i);
      places.set(l, { x: (i % colonnes) * PAS + decalage, y: y + TITRE + Math.floor(i / colonnes) * PAS + decalage });
    }
    y += TITRE + (Math.floor(dernier / colonnes) + 1) * PAS + 14;
  }
  return { places, titres, hauteur: y };
}
const parOrdre = (membres) => { const m = new Map(membres.map((l, i) => [l, i])); return (l) => m.get(l); };
const parIdentifiant = (membres) => {
  const ids = [...new Set(membres.map((l) => l.event_id))].sort();
  const m = new Map(ids.map((id, i) => [id, i]));
  return (l) => m.get(l.event_id);
};

function dessinerMur({ lignes, prix_prevu: prix }, rangeInitial, compact) {
  const colonnes = compact ? 20 : 40, largeur = colonnes * 21 + 8;
  const dispositions = {
    ecriture: placer(lignes, colonnes, (l) => `${l.lot}, tentative ${l.tentative}`, parOrdre),
    identifiant: placer(lignes, colonnes, (l) => l.lot, parIdentifiant),
  };
  const uniques = new Set(lignes.map((l) => l.event_id)).size, surplus = lignes.length - uniques;
  const autresPrix = lignes.filter((l) => l.centimes !== prix).length;
  // Hauteur fixe quand on peut changer de rangement, pour que la page ne saute pas.
  const hauteur = compact ? dispositions[rangeInitial].hauteur : Math.max(dispositions.ecriture.hauteur, dispositions.identifiant.hauteur);
  const svg = h("svg", { viewBox: `0 0 ${largeur} ${hauteur}`, width: largeur, role: "img", class: "mur" });
  const carres = lignes.map((l, i) => {
    const el = h("rect", { width: 15, height: 15, rx: 3, "data-i": i, class: l.rang > 1 ? "double" : null });
    svg.append(el);
    return el;
  });
  const titres = Object.fromEntries(Object.entries(dispositions).map(([mode, d]) => {
    const g = h("g", { class: "titres" }, d.titres.map((t) => {
      const ids = new Set(t.membres.map((l) => l.event_id)).size;
      return h("text", { x: 0, y: t.y }, `${t.nom} : ${mode === "ecriture" ? pluriel(t.membres.length, "ligne") : `${pluriel(ids, "identifiant")}, ${pluriel(t.membres.length, "ligne")}`}`);
    }));
    svg.append(g);
    return [mode, g];
  }));

  const bilan = h("p", { class: "bilan", "aria-live": "polite" });
  const lecture = h("p", { class: "discret lecture" }, compact ? "" : "Survolez un carré pour lire sa vente.");
  const choix = { range: rangeInitial, teinte: "lot" };
  const appliquer = () => {
    const { places } = dispositions[choix.range];
    carres.forEach((el, i) => {
      const { x, y } = places.get(lignes[i]);
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.transitionDelay = `${Math.min(i, 200)}ms`;
      el.style.fill = choix.teinte === "lot" ? couleur(lignes[i].lot) : lignes[i].centimes === prix ? "var(--neutre)" : "var(--prix)";
    });
    for (const [mode, g] of Object.entries(titres)) g.style.opacity = mode === choix.range ? 1 : 0;
    const texte = choix.teinte === "prix"
      ? autresPrix ? `${pluriel(autresPrix, "ligne")} à un prix différent des ${euros(prix)} prévus, en rose.` : `Toutes les lignes sont au prix prévu de ${euros(prix)}.`
      : choix.range === "ecriture" ? `${nombre(lignes.length)} carrés : un par ligne de la table.`
      : surplus ? `${nombre(surplus)} carrés en recouvrent un autre : même identifiant, donc même vente.` : "Aucun carré n'en recouvre un autre : chaque ligne est une vente différente.";
    bilan.textContent = texte.replace(/ ([:€])/g, "\u00a0$1");
    svg.setAttribute("aria-label", texte);
    svg.setAttribute("class", `mur range-${choix.range}`);
    for (const b of commandes.querySelectorAll("button")) b.setAttribute("aria-pressed", String(choix[b.dataset.cle] === b.dataset.valeur));
  };
  const option = (cle, valeur, texte) => h("button", { type: "button", "data-cle": cle, "data-valeur": valeur, onclick: () => { choix[cle] = valeur; appliquer(); } }, texte);
  const commandes = h("div", { class: "commandes" },
    h("div", { class: "groupe", role: "group", "aria-label": "Ranger les carrés" }, option("range", "ecriture", "Ordre d'écriture"), option("range", "identifiant", "Par identifiant")),
    h("div", { class: "groupe", role: "group", "aria-label": "Colorer les carrés" }, option("teinte", "lot", "Couleur : lot"), option("teinte", "prix", "Couleur : prix")));
  svg.addEventListener("pointerover", (e) => {
    const l = lignes[e.target.dataset?.i];
    if (l) lecture.textContent = `${l.event_id}, ${euros(l.centimes)}, écrite par la tentative ${l.tentative} de ${l.lot}.${l.rang > 1 ? ` C'est sa ${l.rang}e ligne.` : ""}`;
  });
  appliquer();
  return compact ? [svg, bilan] : [commandes, svg, bilan, lecture];
}

// Barres horizontales sur une seule échelle. « de » permet de dessiner une cascade.

export function barres(titre, lignes) {
  const NOM = 190, VALEUR = 110, LARGEUR = 760, PAS = 34;
  const maximum = Math.max(1, ...lignes.flatMap((l) => [l.de ?? 0, l.a, l.repere ?? 0]));
  const x = (v) => NOM + (v / maximum) * (LARGEUR - NOM - VALEUR);
  const svg = h("svg", { viewBox: `0 0 ${LARGEUR} ${lignes.length * PAS + 4}`, width: LARGEUR, role: "img", class: "barres",
    "aria-label": `${titre}. ${lignes.map((l) => `${l.nom} : ${l.texte}`).join(". ")}.` });
  lignes.forEach((l, i) => {
    const y = i * PAS + 4, debut = Math.min(l.de ?? 0, l.a), fin = Math.max(l.de ?? 0, l.a);
    svg.append(
      h("text", { x: 0, y: y + 17, class: l.genre === "retenu" ? "fort" : null }, l.nom),
      h("rect", { x: x(debut), y: y + 4, width: Math.max(2, x(fin) - x(debut)), height: 18, rx: 3, class: `barre-${l.genre}` }),
      h("text", { x: x(Math.max(fin, l.repere ?? 0)) + 8, y: y + 17, class: l.genre === "retenu" ? "fort" : null }, l.texte.replace(/ €/g, "\u00a0€")));
    if (l.repere != null) svg.append(h("line", { x1: x(l.repere), x2: x(l.repere), y1: y, y2: y + 26, class: "repere-prevu" }));
    if (l.suite != null) svg.append(h("line", { x1: x(l.suite), x2: x(l.suite), y1: y + 22, y2: y + PAS + 4, class: "raccord" }));
  });
  return svg;
}

// La cascade suit le raisonnement : prévision, effets réels, chiffre à retenir, double comptage, chiffre publié.
export function cascade(g) {
  const { volume, montant, rejeu } = g.decomposition, p = g.prevision.centimes, v = p + volume, u = g.uniques_centimes;
  return barres("Du chiffre prévu au chiffre publié", [
    { nom: "Prévision", a: p, texte: euros(p), genre: "total", suite: p },
    { nom: "Volume source", de: p, a: v, texte: ecart(volume), genre: "effet", suite: v },
    { nom: "Prix", de: v, a: u, texte: ecart(montant), genre: "effet", suite: u },
    { nom: "Chiffre à retenir", a: u, texte: euros(u), genre: "retenu", suite: u },
    { nom: "Double comptage", de: u, a: u + rejeu, texte: ecart(rejeu), genre: "effet", suite: u + rejeu },
    { nom: "Chiffre publié", a: g.mesures.centimes, texte: euros(g.mesures.centimes), genre: "total" },
  ]);
}

// Frise

const ACCUSE = {
  recu: (a) => `accusé reçu à ${heure(a.a)}`,
  absent: () => "aucun accusé enregistré",
  inconnu: () => "accusé inconnu, le journal ne permet pas de le dire",
  contradictoire: (a) => `accusés contradictoires (${a.versions.map(heure).join(" et ")})`,
};

function lectureTentative(t) {
  const ecriture = t.ecriture
    ? `écriture validée à ${heure(t.ecriture.a)} (${t.inserees} insérées, ${t.ignorees} déjà connues), total ${euros(t.ecriture.total_centimes)}`
    : "aucune écriture validée";
  return `${t.lot}, tentative ${t.numero}. Arrivée à ${heure(t.ouverte_a)}, ${ecriture}, ${ACCUSE[t.accuse.etat](t.accuse)}, ${t.close_a ? `close à ${heure(t.close_a)}` : "jamais close"}.`;
}

export function frise(execution) {
  return differe(appeler(`/api/frise?execution=${execution}`), (d) => dessinerFrise(execution, d));
}

function dessinerFrise(execution, { tentatives, prevision_centimes: prevision }) {
  const minutes = (iso) => Date.parse(`${iso}Z`) / 60000;
  const debut = minutes(tentatives[0].ouverte_a), derniere = tentatives.at(-1);
  const duree = minutes(derniere.close_a ?? derniere.ouverte_a) + 6 - debut;
  const pas = Math.max(17, 640 / duree), G = 104, L = G + duree * pas, BAS = 304, HAUT = 206;
  const x = (iso) => G + (minutes(iso) - debut) * pas;
  const maximum = Math.max(prevision, ...tentatives.map((t) => t.ecriture?.total_centimes ?? 0));
  const y = (c) => BAS - (c / maximum) * (BAS - HAUT);
  const lecture = h("p", { class: "lecture discret" }, "Survolez une tentative, ou atteignez-la avec Tab. Entrée ou un clic ouvre le détail du lot.");
  const detail = h("div", { tabindex: -1 });
  const repere = h("line", { class: "repere", y1: 26, y2: BAS });
  const svg = h("svg", { width: L, height: 336, viewBox: `0 0 ${L} 336`, role: "group", "aria-label": "Frise de la nuit, heure simulée" });

  for (const [texte, ligne] of [["Tentatives", 54], ["Écritures", 104], ["Accusés", 154], ["Total en base", 254]])
    svg.append(h("text", { x: 0, y: ligne + 4, class: "doux" }, texte));
  for (const ligne of [79, 129, 179, BAS]) svg.append(h("line", { class: "axe", x1: 0, x2: L, y1: ligne, y2: ligne }));
  svg.append(h("line", { class: "prevu", x1: G, x2: L, y1: y(prevision), y2: y(prevision) }));
  let trace = `M ${G} ${y(0)}`;
  for (const t of tentatives) if (t.ecriture) trace += ` H ${x(t.ecriture.a)} V ${y(t.ecriture.total_centimes)}`;
  svg.append(h("path", { class: "total", d: `${trace} H ${L}` }), repere);

  tentatives.forEach((t, i) => {
    const gauche = x(t.ouverte_a), pointe = t.ecriture ? x(t.ecriture.a) : gauche + 2 * pas;
    const droite = t.close_a ? x(t.close_a) : pointe + pas;
    const suivante = tentatives[i + 1] ? x(tentatives[i + 1].ouverte_a) - 8 : L - 2;
    const montrer = () => {
      lecture.textContent = lectureTentative(t);
      repere.setAttribute("x1", pointe); repere.setAttribute("x2", pointe); repere.style.opacity = 1;
    };
    const ouvrir = () => ouvrirLot(detail, execution, t.lot);
    const a = t.accuse.etat === "recu" ? x(t.accuse.a) : pointe + 2 * pas;
    const signe = {
      recu: () => [h("circle", { cx: a, cy: 154, r: 5, fill: couleur(t.lot) }), h("text", { x: a + 10, y: 158 }, "reçu")],
      absent: () => [h("path", { class: "absent", d: `M ${a - 5} 149 l 10 10 m 0 -10 l -10 10` }), h("text", { x: a + 12, y: 158 }, "aucun accusé")],
      inconnu: () => [h("circle", { class: "inconnu", cx: a, cy: 154, r: 5 }), h("text", { x: a + 12, y: 158 }, "inconnu")],
      contradictoire: () => [h("path", { class: "absent", d: `M ${a} 148 l 6 11 h -12 z` }), h("text", { x: a + 12, y: 158 }, "contradictoire")],
    }[t.accuse.etat]();
    svg.append(h("g", { class: "tentative", role: "button", tabindex: 0, "aria-label": `${lectureTentative(t)} Ouvrir le lot.`,
      onclick: ouvrir, onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ouvrir(); } }, onpointerenter: montrer, onfocus: montrer },
      h("rect", { class: "cible", x: gauche - 5, y: 24, width: suivante - gauche + 5, height: BAS - 24, rx: 4 }),
      h("text", { x: gauche, y: 43 }, `${t.lot}, tentative ${t.numero}`),
      h("rect", { x: gauche, y: 52, width: droite - gauche, height: 12, rx: t.close_a ? 4 : 0, fill: couleur(t.lot) }),
      !t.close_a && h("text", { x: droite + 6, y: 63, class: "doux" }, "jamais close"),
      t.ecriture
        ? [h("circle", { cx: pointe, cy: 104, r: 5, fill: couleur(t.lot) }),
           h("text", { x: pointe + 10, y: 108 }, t.ignorees ? `+${t.inserees}, ${t.ignorees} connues` : `+${t.inserees} lignes`),
           h("text", { x: pointe + 6, y: y(t.ecriture.total_centimes) - 6 }, euros(t.ecriture.total_centimes))]
        : h("text", { x: pointe, y: 108 }, "annulée"),
      signe, h("text", { x: gauche, y: 324, class: "doux" }, heure(t.ouverte_a))));
  });

  return [
    h("div", { class: "frise defile", onpointerleave: () => { repere.style.opacity = 0; } }, svg), lecture,
    h("p", { class: "discret" }, `Ligne grise : prévision de ${euros(prevision)}. Horloge simulée.`),
    repli("Lire la frise en tableau", tableau("Frise de la nuit", ["Tentative", "Arrivée", "Écriture", "Lignes insérées", "Accusé", "Clôture", "Total en base"],
      tentatives.map((t) => [`${t.lot}, tentative ${t.numero}`, heure(t.ouverte_a), t.ecriture ? heure(t.ecriture.a) : "annulée", nombre(t.inserees), ACCUSE[t.accuse.etat](t.accuse), t.close_a ? heure(t.close_a) : "jamais", t.ecriture ? euros(t.ecriture.total_centimes) : ""]), { n: [3, 6] })),
    detail,
  ];
}

// Détail d'un lot

async function ouvrirLot(cadre, execution, lot) {
  let contenu;
  try {
    const d = await appeler(`/api/lot?execution=${execution}&lot=${lot}`);
    contenu = [
      h("h3", {}, `Lot ${lot}`),
      h("p", {}, `Source : ${pluriel(d.source_ventes, "vente")}, ${euros(d.source_centimes)}. En base : ${pluriel(d.base_lignes, "ligne")}, ${euros(d.base_centimes)}.`),
      tableau(`Ventes du lot ${lot}`, ["Identifiant", "Matériel", "Prix source", "Lignes en base", "Total en base", "Tentatives"],
        d.ventes.map((v) => [v.event_id, v.materiel, v.source_centimes == null ? "illisible" : euros(v.source_centimes), nombre(v.lignes), euros(v.centimes), v.tentatives]), { n: [2, 3, 4], haut: true }),
      provenance(d.fichier, [d.requete])];
  } catch (e) {
    contenu = [h("p", {}, e.message)];
  }
  cadre.replaceChildren(...contenu);
  cadre.focus({ preventScroll: true });
  cadre.scrollIntoView({ block: "nearest" });
}

export function lotsAuChoix(execution, lots) {
  const cadre = h("div", { tabindex: -1 });
  return h("div", {}, h("div", { class: "rang" }, lots.map((lot) => h("button", { type: "button", onclick: () => ouvrirLot(cadre, execution, lot) }, `Voir les ventes de ${lot}`))), cadre);
}
