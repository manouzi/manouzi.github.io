/*
 * Fabrik · doute. Jusqu'où les durées peuvent-elles être fausses sans changer la décision ?
 * Bornes exactes, sans tirage au hasard : voir docs/RESULTATS-ATTENDUS.md.
 */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique(require("./moteur.js"), require("./projet.js"));
  else racine.Doute = fabrique(racine.Moteur, racine.Projet);
})(typeof self !== "undefined" ? self : this, function (M, P) {
  "use strict";

  /* Plusieurs essais : du plus court au plus long. Un seul : la marge d'erreur choisie. */
  function plage(essais, marge) {
    const v = P.mediane(essais);
    if (essais.length > 1) return { min: Math.min(...essais), valeur: v, max: Math.max(...essais) };
    return { min: M.net(v * (1 - marge / 100)), valeur: v, max: M.net(v * (1 + marge / 100)) };
  }

  /* Le gain varie toujours dans le même sens : il baisse quand une durée propre au plan monte,
     il baisse quand une durée de PC 1 seul descend, y compris si le plan l'utilise aussi. */
  const cas = (p, sens) => P.hypotheses(p, (t, m, essais) => {
    const q = plage(essais, p.marge);
    return (m === M.REFERENCE) === (sens === "pire") ? q.min : q.max;
  });

  function gains(p, plan) {
    const gain = (h) => {
      const fin = M.simuler(h, plan).fin;
      return fin === null || !h.actives[M.REFERENCE] ? null : M.net(M.simuler(h, M.toutSur(M.REFERENCE)).fin - fin);
    };
    return { pire: gain(cas(p, "pire")), typique: gain(P.hypotheses(p)), mieux: gain(cas(p, "mieux")) };
  }

  /* Fin du plan au plus tôt et au plus tard, pour la frise. */
  function fins(p, plan) {
    const fin = (borne) => M.simuler(P.hypotheses(p, (t, m, essais) => plage(essais, p.marge)[borne]), plan).fin;
    return { tot: fin("min"), tard: fin("max") };
  }

  const estReference = (plan) => M.TACHES.every((t) => plan[t] === M.REFERENCE);

  function conclure(plan, g) {
    if (g.typique === null) return "inconnu";
    if (estReference(plan)) return "reference";
    if (g.pire === 0 && g.mieux === 0) return "egal";
    if (g.pire > 0) return "gagne";
    if (g.mieux <= 0) return "perd";
    return "indecis";
  }

  /* Durées dont dépend la comparaison : celles du plan, celles de PC 1 seul, et T s'il y a un échange. */
  function entrees(p, plan) {
    const l = [];
    for (const t of M.TACHES) for (const m of M.MACHINES) {
      const auPlan = plan[t] === m, aReference = m === M.REFERENCE;
      if (auPlan || aReference) l.push({ cle: t + "|" + m, tache: t, machine: m, auPlan, aReference, essais: p.mesures[t][m] });
    }
    if (M.TACHES.some((t) => plan[t] !== plan.C)) l.push({ cle: "T", tache: null, machine: null, auPlan: true, aReference: false, essais: p.T });
    return l.map((e) => ({ ...e, ...plage(e.essais, p.marge) }));
  }

  /* Plus grande marge entière qui ne change pas le signe du gain. */
  function resistance(p, plan) {
    const g = gains({ ...p, marge: 0 }, plan);
    if (g.typique === null || estReference(plan)) return { type: "sans-objet" };
    if (entrees(p, plan).every((e) => e.essais.length > 1)) return { type: "mesure" };
    const tient = (q) => (g.typique > 0 ? q.pire > 0 : g.typique < 0 && q.mieux < 0);
    if (!tient(g)) return { type: g.typique === 0 ? "egalite" : "deja-indecis" };
    let pct = 0;
    while (pct < 100 && tient(gains({ ...p, marge: pct + 1 }, plan))) pct++;
    return { type: "resiste", pct };
  }

  /*
   * Valeur d'une seule durée x qui annule le gain, les autres gardant leur valeur.
   * La fin du plan vaut max(f0 ; c1 + x) et celle de PC 1 seul r0 + x ou r0.
   */
  function bascule(p, plan, e) {
    const avec = (x) => P.hypotheses(p, (t, m, essais) => (t === (e.tache ?? "T") && m === e.machine ? x : P.mediane(essais)));
    const h0 = avec(0);
    const f0 = M.simuler(h0, plan).fin, r0 = M.simuler(h0, M.toutSur(M.REFERENCE)).fin;
    const grand = M.net(1 + h0.T * 2 + M.TACHES.reduce((s, t) => s + M.MACHINES.reduce((u, m) => u + h0.durees[t][m], 0), 0));
    const c1 = e.auPlan ? M.net(M.simuler(avec(grand), plan).fin - grand) : null;
    let x = null;
    if (e.auPlan && !e.aReference) x = f0 <= r0 ? r0 - c1 : null;
    else if (!e.auPlan) x = f0 - r0;
    else x = r0 >= c1 ? f0 - r0 : null;
    return x === null || x < 0 ? null : M.net(x);
  }

  /* Ce que coûte au gain (ou à la perte) l'écart d'une seule durée, les autres gardant leur valeur. */
  function poids(p, plan, e, typique) {
    const h = (x) => P.hypotheses(p, (t, m, essais) => (t === (e.tache ?? "T") && m === e.machine ? x : P.mediane(essais)));
    const bornes = [e.min, e.max].map((x) => M.net(M.simuler(h(x), M.toutSur(M.REFERENCE)).fin - M.simuler(h(x), plan).fin));
    return M.net(typique > 0 ? typique - Math.min(...bornes) : Math.max(...bornes) - typique);
  }

  function bascules(p, plan) {
    const g = gains(p, plan);
    if (g.typique === null || g.typique === 0 || estReference(plan)) return [];
    return entrees(p, plan)
      .map((e) => {
        const seuil = bascule(p, plan, e);
        return { ...e, seuil, ecart: seuil === null || e.valeur === 0 ? null : Math.round((seuil / e.valeur - 1) * 100),
          atteint: seuil !== null && seuil >= e.min && seuil <= e.max, poids: poids(p, plan, e, g.typique) };
      })
      .sort((a, b) => (a.ecart === null) - (b.ecart === null) || Math.abs(a.ecart) - Math.abs(b.ecart));
  }

  function analyser(p, plan) {
    const h = P.hypotheses(p);
    const g = gains(p, plan);
    return { h, ...M.bilan(h, plan), gains: g, fins: fins(p, plan), conclusion: conclure(plan, g), resistance: resistance(p, plan), bascules: bascules(p, plan) };
  }

  /*
   * Recherche complète, puis tri des plus rapides par solidité. Deux plans qui ne
   * diffèrent que par l'ordre de A et B sont regroupés s'ils finissent en même temps.
   */
  function chercher(p) {
    const r = M.chercher(P.hypotheses(p));
    const groupes = new Map();
    for (const x of r.meilleurs) {
      const cle = [x.plan.A, x.plan.B, x.plan.C].join("|");
      if (groupes.has(cle)) groupes.get(cle).ordres++;
      else groupes.set(cle, { ...x, ordres: 1, gains: gains(p, x.plan), resistance: resistance(p, x.plan) });
    }
    const rang = (x) => (x.resistance.type === "resiste" ? x.resistance.pct : -1);
    const meilleurs = [...groupes.values()].sort((x, y) =>
      (y.gains.pire ?? 0) - (x.gains.pire ?? 0) || rang(y) - rang(x) || x.nbTransferts - y.nbTransferts);
    return { ...r, meilleurs, prudent: prudent(p, r, meilleurs[0]) };
  }

  /* Plan un peu plus lent en temps typique, mais qui garde un meilleur gain au pire. */
  function prudent(p, r, premier) {
    if (!premier || premier.gains.pire === null) return null;
    let choix = null;
    for (const x of r.classement) {
      if (x.fin === r.fin) continue;
      const g = gains(p, x.plan);
      if (g.pire > (choix ?? premier).gains.pire && g.pire > 0) choix = { ...x, gains: g };
    }
    return choix;
  }

  return { plage, gains, fins, conclure, entrees, resistance, bascule, bascules, analyser, chercher, estReference };
});
