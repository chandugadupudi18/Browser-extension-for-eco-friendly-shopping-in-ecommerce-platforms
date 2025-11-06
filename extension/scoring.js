// // Simple keyword heuristic for instant local scoring (no network)
// (function () {
//   const POS = {
//     biodegradable: 10,
//     recycled: 9,
//     recyclable: 8,
//     organic: 8,
//     compostable: 9,
//     "fair trade": 7,
//     gots: 7,
//     bamboo: 6,
//     hemp: 7,
//     linen: 6,
//     lyocell: 6,
//     tencel: 6,
//     fsc: 6,
//     "oeko-tex": 6,
//   };
//   const NEG = {
//     polyester: -6,
//     nylon: -6,
//     pvc: -8,
//     "pu ": -6,
//     acrylic: -5,
//     polystyrene: -6,
//     "virgin plastic": -8,
//   };

//   function scoreText(text) {
//     const t = (text || "").toLowerCase();
//     let score = 50; // baseline
//     const counts = { pos: {}, neg: {} };
//     for (const [k, w] of Object.entries(POS)) {
//       const c = (t.match(new RegExp(`\\b${k}\\b`, "g")) || []).length;
//       if (c) {
//         score += c * w;
//         counts.pos[k] = c;
//       }
//     }
//     for (const [k, w] of Object.entries(NEG)) {
//       const c = (t.match(new RegExp(`\\b${k}\\b`, "g")) || []).length;
//       if (c) {
//         score += c * w;
//         counts.neg[k] = c;
//       }
//     }
//     score = Math.max(0, Math.min(100, Math.round(score)));
//     const category = score >= 80 ? "green" : score >= 55 ? "yellow" : "red";
//     return { score, category, breakdown: counts };
//   }

//   window.EcoScoring = {
//     computeEcoScore(text) {
//       return scoreText(text);
//     },
//   };
// })();
