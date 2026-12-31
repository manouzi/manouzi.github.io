/*
 * Fabrik · projet. Ce que l'utilisateur saisit : noms, essais chronométrés, postes, marge.
 * Lit les saisies, prépare les nombres du moteur, enregistre et relit le travail.
 */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique(require("./moteur.js"));
  else racine.Projet = fabrique(racine.Moteur);
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";

  const VERSION = 2;
  const ESSAIS_MAX = 50;
  const MARGE_MAX = 50;
  const NOM_MAX = 40;

  const seul = (durees) => Object.fromEntries(M.TACHES.map((t) => [t, Object.fromEntries(M.MACHINES.map((m) => [m, [durees[t][m]]]))]));

  /* Jeux fictifs. Une liste de plusieurs valeurs représente plusieurs essais. */
  const JEUX = {
    video: { nom: "Vidéo personnelle", mesures: seul(M.JEUX.video.durees), T: [10] },
    domine: { nom: "PC 1 plus rapide partout", mesures: seul(M.JEUX.domine.durees), T: [0] },
    chronos: {
      nom: "Vidéo, avec plusieurs chronos",
      mesures: {
        A: { pc1: [58, 60, 61, 64, 60], pc2: [50, 47, 55, 52, 49], mac: [80, 78, 85] },
        B: { pc1: [40, 38, 43, 41, 40], pc2: [45, 44, 49], mac: [20, 19, 26, 21, 20] },
        C: { pc1: [30, 29, 33, 31, 30], pc2: [40, 39, 44], mac: [35, 34, 38] },
      },
      T: [38, 35, 52, 40, 36],
    },
  };

  const copie = (x) => JSON.parse(JSON.stringify(x));

  function nouveau(jeu = "video") {
    return { noms: { ...M.NOMS_TACHES }, mesures: copie(JEUX[jeu].mesures), T: [...JEUX[jeu].T], marge: 0, actives: { pc1: true, pc2: true, mac: true } };
  }

  function etatInitial() {
    return {
      projet: nouveau(), plan: M.toutSur(M.REFERENCE), avant: null, figees: [null, null],
      faits: { reparti: false, T: false, cherche: false, marge: false },
    };
  }

  const memesMesures = (a, b) => M.TACHES.every((t) => M.MACHINES.every((m) => String(a[t][m]) === String(b[t][m])));
  const jeuDe = (p) => Object.keys(JEUX).find((j) => memesMesures(JEUX[j].mesures, p.mesures)) ?? null;

  function mediane(valeurs) {
    const v = [...valeurs].sort((a, b) => a - b);
    const i = v.length >> 1;
    return v.length % 2 ? v[i] : M.net((v[i - 1] + v[i]) / 2);
  }

  /* « 1:32 » ou « 1:02:03 », tel que lu sur un chronomètre. */
  function lireChrono(texte) {
    const c = /^(?:(\d+):)?(\d+):(\d{2}(?:[.,]\d+)?)$/.exec(texte);
    if (!c) return M.lireDuree(texte);
    const s = Number(c[3].replace(",", "."));
    if (s >= 60 || (c[1] !== undefined && Number(c[2]) >= 60)) return { ok: false, message: "« " + texte + " » n’est pas une durée de chronomètre." };
    return M.lireDuree(M.net((Number(c[1] ?? 0) * 60 + Number(c[2])) * 60 + s));
  }

  /* « 48 ; 52 ; 50 » : plusieurs essais. L'espace est refusé, car « 1 000 » serait lu comme deux essais. */
  function lireEssais(saisie) {
    const morceaux = String(saisie ?? "").split(";").map((x) => x.trim());
    if (morceaux.length > 1 && morceaux.at(-1) === "") morceaux.pop();
    if (morceaux.length > ESSAIS_MAX) return { ok: false, message: "Pas plus de " + ESSAIS_MAX + " essais par case." };
    const valeurs = [];
    for (const x of morceaux) {
      if (/\d\s+\d/.test(x)) return { ok: false, message: "« " + x + " » est ambigu. Séparer les essais par un point-virgule, écrire mille sans espace." };
      const lu = lireChrono(x);
      if (!lu.ok) return lu;
      valeurs.push(lu.valeur);
    }
    return { ok: true, valeurs };
  }
  const ecrireEssais = (valeurs) => valeurs.map((v) => String(v).replace(".", ",")).join(" ; ");

  /* Hypothèses numériques du moteur. Sans autre choix, chaque durée vaut la médiane de ses essais. */
  function hypotheses(p, choisir = (t, m, essais) => mediane(essais)) {
    return {
      durees: Object.fromEntries(M.TACHES.map((t) => [t, Object.fromEntries(M.MACHINES.map((m) => [m, choisir(t, m, p.mesures[t][m])]))])),
      T: choisir("T", null, p.T),
      actives: { ...p.actives },
    };
  }

  /* ---------- Relire un travail enregistré. Tout est vérifié, rien n'est réparé en silence. ---------- */

  const exiger = (ok, message) => { if (!ok) throw new RangeError(message); };
  const objet = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

  function lireListe(x, ou) {
    exiger(Array.isArray(x) && x.length >= 1 && x.length <= ESSAIS_MAX, ou + " : liste d’essais absente ou vide.");
    return x.map((v) => {
      const lu = typeof v === "number" ? M.lireDuree(v) : { ok: false, message: "« " + v + " » n’est pas un nombre." };
      exiger(lu.ok, ou + " : " + lu.message);
      return lu.valeur;
    });
  }

  function lireNom(x, t) {
    const nom = typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, NOM_MAX) : "";
    return nom || M.NOMS_TACHES[t];
  }

  function lireProjet(x) {
    exiger(objet(x) && objet(x.mesures) && objet(x.actives), "Les hypothèses manquent.");
    exiger(typeof x.marge === "number" && x.marge >= 0 && x.marge <= MARGE_MAX, "La marge d’erreur est invalide.");
    return {
      noms: Object.fromEntries(M.TACHES.map((t) => [t, lireNom(x.noms?.[t], t)])),
      mesures: Object.fromEntries(M.TACHES.map((t) => [t, Object.fromEntries(M.MACHINES.map((m) =>
        [m, lireListe(x.mesures[t]?.[m], "Tâche " + t + " sur " + M.NOMS_MACHINES[m])]))])),
      T: lireListe(x.T, "Transfert"),
      marge: x.marge,
      actives: Object.fromEntries(M.MACHINES.map((m) => {
        exiger(typeof x.actives[m] === "boolean", "Disponibilité inconnue pour " + M.NOMS_MACHINES[m] + ".");
        return [m, x.actives[m]];
      })),
    };
  }

  function lirePlan(x, actives) {
    exiger(objet(x), "Le plan manque.");
    for (const t of M.TACHES) exiger(x[t] === null || M.MACHINES.includes(x[t]), "Poste inconnu pour la tâche " + t + ".");
    exiger(x.ordre === "AB" || x.ordre === "BA", "Ordre de A et B inconnu.");
    const poste = (t) => (x[t] !== null && actives[x[t]] ? x[t] : null);
    return { A: poste("A"), B: poste("B"), C: poste("C"), ordre: x.ordre };
  }

  function lireExperience(x) {
    exiger(objet(x), "Une expérience figée est illisible.");
    const projet = lireProjet(x.projet);
    return { projet, plan: lirePlan(x.plan, projet.actives) };
  }

  function lireEtat(x) {
    try {
      exiger(objet(x) && x.application === "fabrik", "Ce contenu ne vient pas de cet outil.");
      exiger(x.version === VERSION, "Version " + x.version + " non prise en charge.");
      const e = lireExperience(x);
      exiger(Array.isArray(x.figees) && x.figees.length === 2, "Les expériences figées manquent.");
      return { ok: true, etat: {
        ...e,
        avant: x.avant ? lirePlan(x.avant, { pc1: true, pc2: true, mac: true }) : null,
        figees: x.figees.map((f) => (f === null ? null : lireExperience(f))),
        faits: Object.fromEntries(["reparti", "T", "cherche", "marge"].map((k) => [k, x.faits?.[k] === true])),
      } };
    } catch (e) {
      if (e instanceof RangeError) return { ok: false, message: e.message };
      throw e;
    }
  }

  const ecrireEtat = (etat) => ({ application: "fabrik", version: VERSION, ...etat });

  /* Le fichier exporté se lit dans Obsidian et se rouvre dans l’outil : les données sont dans un bloc en fin de note. */
  const blocDonnees = (etat) => "```json fabrik\n" + JSON.stringify(ecrireEtat(etat)).replaceAll("`", "\\u0060") + "\n```";

  function relire(texte) {
    const bloc = /```json fabrik\r?\n([\s\S]*?)\r?\n```/.exec(texte);
    if (!bloc) return { ok: false, message: texte.includes("# Fabrik")
      ? "Cette note vient de la première version : elle ne contient pas les données à relire."
      : "Aucune donnée de l’outil dans ce fichier." };
    try { return lireEtat(JSON.parse(bloc[1])); }
    catch { return { ok: false, message: "Le bloc de données est abîmé." }; }
  }

  return { JEUX, MARGE_MAX, NOM_MAX, copie, nouveau, etatInitial, jeuDe, mediane, lireEssais, ecrireEssais, hypotheses, lireNom, lireEtat, ecrireEtat, blocDonnees, relire };
});
