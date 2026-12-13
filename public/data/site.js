/* Shared site settings: loaded by the browser (window.MS_SITE) and by the
   serverless community function (module.exports). Keep one source of truth. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MS_SITE = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  return {
    brand: "Favour Solutions",
    tag: "ATGSS2026",
    syllabus: "ECZ O-Level",
    forms: [1, 2, 3, 4],
    prize: { amount: 50, currency: "ZMW", label: "kwacha" },
    points: { question: 1, answer: 2, accepted: 5, note: 3 }
  };
});
