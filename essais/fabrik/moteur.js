/*
 * Fabrik · moteur de calcul. Aucune dépendance, aucun accès à la page.
 * Chargé par index.html (window.Moteur) et par les tests Node (require).
 */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique();
  else racine.Moteur = fabrique();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MACHINES = ["pc1", "pc2", "mac"];
  const TACHES = ["A", "B", "C"];
  const PREREQUIS = { A: [], B: [], C: ["A", "B"] };
  const REFERENCE = "pc1";
  const T_MAX = 120;
  const DUREE_MAX = 1000000;

  const NOMS_MACHINES = { pc1: "PC 1", pc2: "PC 2", mac: "Mac" };
  const NOMS_TACHES = { A: "Préparer l’image", B: "Traiter le son", C: "Assembler" };

  /* Jeux fictifs. Seules les entrées sont stockées, jamais les résultats. */
  const JEUX = {
    video: {
      nom: "Vidéo personnelle (jeu du mandat)",
      durees: {
        A: { pc1: 60, pc2: 50, mac: 80 },
        B: { pc1: 40, pc2: 45, mac: 20 },
        C: { pc1: 30, pc2: 40, mac: 35 },
      },
    },
    domine: {
      nom: "PC 1 domine (contre-exemple)",
      durees: {
        A: { pc1: 30, pc2: 70, mac: 80 },
        B: { pc1: 20, pc2: 60, mac: 75 },
        C: { pc1: 25, pc2: 60, mac: 70 },
      },
    },
  };

  /* Arrondi à la milliseconde : évite de rater une égalité à cause de 0,1 + 0,2. */
  const net = (x) => Math.round(x * 1000) / 1000;

  function hypotheses(jeu = "video", T = 10) {
    return {
      durees: JSON.parse(JSON.stringify(JEUX[jeu].durees)),
      T,
      actives: { pc1: true, pc2: true, mac: true },
    };
  }

  /*
   * Seule porte d'entrée du texte. Accepte « 52,5 » ou « 52.5 », refuse les
   * écritures d'informaticien (0x10, 1e2), une case vide et ce que l'arrondi à
   * la milliseconde transformerait en zéro.
   */
  function lireDuree(saisie) {
    const refus = (message) => ({ ok: false, message });
    if (typeof saisie !== "number" && typeof saisie !== "string") return refus("La durée est vide. Une case vide n’est pas zéro.");
    const texte = String(saisie).trim().replace("−", "-");
    if (texte === "") return refus("La durée est vide. Une case vide n’est pas zéro.");
    if (/^-\d/.test(texte)) return refus("Une durée ne peut pas être négative (" + texte + ").");
    if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(texte)) return refus("« " + texte + " » n’est pas un nombre de secondes. Écrire par exemple 52,5.");
    const valeur = Number(texte.replace(",", "."));
    if (valeur > DUREE_MAX) return refus("La durée dépasse le maximum accepté (" + DUREE_MAX + " s).");
    if (valeur > 0 && net(valeur) === 0) return refus("La durée est plus courte qu’une milliseconde. Écrire 0 si elle est négligeable.");
    return { ok: true, valeur: net(valeur) };
  }

  /* Le moteur ne convertit rien : un texte est refusé, sinon « + » concatènerait. */
  function verifierNombre(v, ou) {
    if (typeof v !== "number" || !Number.isFinite(v))
      throw new RangeError(ou + " : le moteur attend un nombre, reçu « " + String(v) + " ». Convertir avec lireDuree.");
    if (v < 0) throw new RangeError(ou + " : une durée ne peut pas être négative (" + v + ").");
  }

  function verifier(h) {
    for (const t of TACHES) for (const m of MACHINES)
      verifierNombre(h.durees?.[t]?.[m], "Tâche " + t + " sur " + NOMS_MACHINES[m]);
    verifierNombre(h.T, "Durée d’un transfert");
    if (!h.actives) throw new RangeError("La liste des postes disponibles manque.");
  }

  const postesActifs = (h) => MACHINES.filter((m) => h.actives[m]);
  const toutSur = (m) => ({ A: m, B: m, C: m, ordre: "AB" });
  const memePoste = (plan) => plan.A !== null && plan.A === plan.B;

  /* L'ordre ne compte dans l'identité d'un plan que si A et B partagent un poste. */
  const clePlan = (p) => [p.A, p.B, p.C, memePoste(p) ? p.ordre : "-"].join("|");

  /* Répartition d'essai : une tâche par poste actif tant qu'il y en a. Ce n'est pas un optimum. */
  function planEssai(h) {
    const a = postesActifs(h);
    if (!a.length) return { A: null, B: null, C: null, ordre: "AB" };
    return { A: a[1 % a.length], B: a[2 % a.length], C: a[0], ordre: "AB" };
  }

  /*
   * Date chaque tâche au plus tôt. Une tâche sans poste actif, ou dont un
   * prérequis n'est pas daté, reste dans « nonDatees » et la fin vaut null.
   */
  function dater(h, plan) {
    const sequence = plan.ordre === "BA" ? ["B", "A", "C"] : ["A", "B", "C"];
    const libre = {};
    const occupePar = {};
    const taches = {};
    const transferts = [];
    const attentes = [];
    const nonDatees = [];

    for (const m of MACHINES) libre[m] = 0;

    for (const t of sequence) {
      const m = plan[t];
      if (!m || !h.actives[m] || PREREQUIS[t].some((p) => !taches[p])) {
        nonDatees.push(t);
        continue;
      }
      const entrees = PREREQUIS[t].map((p) => {
        const source = taches[p];
        const locale = source.machine === m;
        const arrivee = locale ? source.fin : net(source.fin + h.T);
        if (!locale) transferts.push({ tache: p, de: source.machine, vers: m, debut: source.fin, duree: h.T, fin: arrivee });
        return { tache: p, de: source.machine, finSource: source.fin, transfert: locale ? null : h.T, arrivee };
      });
      const derniereArrivee = entrees.length ? Math.max(...entrees.map((e) => e.arrivee)) : 0;
      const debut = Math.max(libre[m], derniereArrivee);
      if (debut > libre[m]) attentes.push({ tache: t, machine: m, debut: libre[m], fin: debut });
      const duree = h.durees[t][m];
      taches[t] = {
        machine: m,
        debut,
        duree,
        fin: net(debut + duree),
        posteLibreA: libre[m],
        apres: occupePar[m] ?? null,
        entrees,
        retardataires: entrees.filter((e) => e.arrivee === derniereArrivee).map((e) => e.tache),
      };
      libre[m] = taches[t].fin;
      occupePar[m] = t;
    }

    const complet = nonDatees.length === 0;
    return {
      complet,
      taches,
      transferts,
      attentes,
      nonDatees: nonDatees.sort(),
      fin: complet ? Math.max(...TACHES.map((t) => taches[t].fin)) : null,
      cumulTransferts: net(transferts.reduce((s, x) => s + x.duree, 0)),
    };
  }

  function simuler(h, plan) {
    verifier(h);
    return dater(h, plan);
  }

  /* Toutes les affectations, et les deux ordres quand A et B partagent un poste. */
  function enumererPlans(h) {
    const actifs = postesActifs(h);
    const plans = [];
    for (const A of actifs) for (const B of actifs) for (const C of actifs) {
      plans.push({ A, B, C, ordre: "AB" });
      if (A === B) plans.push({ A, B, C, ordre: "BA" });
    }
    return plans;
  }

  /* À fin égale, moins de transferts d'abord, puis l'ordre d'énumération (tri stable). */
  function chercher(h) {
    verifier(h);
    const classement = enumererPlans(h)
      .map((plan) => {
        const s = dater(h, plan);
        return { plan, cle: clePlan(plan), fin: s.fin, nbTransferts: s.transferts.length };
      })
      .sort((x, y) => x.fin - y.fin || x.nbTransferts - y.nbTransferts);
    const fin = classement.length ? classement[0].fin : null;
    const suivant = classement.find((c) => c.fin > fin);
    return {
      nbPlans: classement.length,
      fin,
      meilleurs: classement.filter((c) => c.fin === fin),
      suivante: suivant ? suivant.fin : null,
      classement,
    };
  }

  /* Remonte depuis C les tâches qui fixent la fin. */
  function chaine(sim) {
    if (!sim.complet) return [];
    const maillons = [];
    let t = "C";
    while (t) {
      const x = sim.taches[t];
      const entree = x.entrees.find((e) => e.arrivee === x.debut);
      maillons.unshift({ tache: t, machine: x.machine, duree: x.duree, transfert: entree ? entree.transfert : null });
      t = entree ? entree.tache : x.debut > 0 ? x.apres : null;
    }
    return maillons;
  }

  /*
   * Seuil d'égalité d'un plan avec la référence. La fin d'un plan vaut
   * max(c0 ; c1 + T) : aucun chemin ne traverse plus d'un transfert. On lit c1
   * en simulant un T assez grand pour que le transfert domine.
   */
  function seuil(h, plan, finReference) {
    verifier(h);
    const a = (T) => dater({ ...h, T }, plan);
    const sansEchange = a(0);
    if (!sansEchange.complet || finReference === null) return { type: "indisponible" };
    if (!sansEchange.transferts.length) return { type: "sans-transfert" };
    if (sansEchange.fin > finReference) return { type: "jamais" };
    const grand = net(TACHES.reduce((s, t) => s + h.durees[t][plan[t]], 0) + 1);
    const T = net(finReference - (a(grand).fin - grand));
    return { type: sansEchange.fin === finReference ? "egalite-puis-perte" : "seuil", T };
  }

  /* Tout ce qu'affiche l'écran pour un plan, à partir des seules hypothèses. */
  function bilan(h, plan) {
    verifier(h);
    const sim = dater(h, plan);
    const finReference = h.actives[REFERENCE] ? dater(h, toutSur(REFERENCE)).fin : null;
    const finSansEchange = dater({ ...h, T: 0 }, plan).fin;
    const ecart = (x, y) => (x === null || y === null ? null : net(x - y));
    return {
      sim,
      fin: sim.fin,
      finReference,
      gain: ecart(finReference, sim.fin),
      finSansEchange,
      gainSansEchange: ecart(finReference, finSansEchange),
      coutEchanges: ecart(sim.fin, finSansEchange),
      cumulTransferts: sim.cumulTransferts,
      seuil: seuil(h, plan, finReference),
    };
  }

  return {
    MACHINES, TACHES, PREREQUIS, REFERENCE, T_MAX, NOMS_MACHINES, NOMS_TACHES, JEUX,
    hypotheses, net, lireDuree, postesActifs, toutSur, memePoste, clePlan, planEssai,
    simuler, enumererPlans, chercher, chaine, seuil, bilan,
  };
});
