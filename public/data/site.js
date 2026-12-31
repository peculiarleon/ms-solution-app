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
    points: { question: 1, answer: 2, accepted: 5, note: 3 },
    levels: [
      { id: "gold", name: "Gold", min: 50 },
      { id: "silver", name: "Silver", min: 25 },
      { id: "bronze", name: "Bronze", min: 10 },
      { id: "rising", name: "Rising", min: 0 }
    ],
    quiz: {
      subjects: [
        { id: "math", name: "Mathematics", source: "math", typed: true, retakes: 2 },
        { id: "chem", name: "Chemistry", source: "chem" },
        { id: "phys", name: "Physics", source: "phys" },
        { id: "bio", name: "Biology", source: "bio" },
        { id: "eng", name: "English", source: "eng" },
        { id: "civic", name: "Civic Education", source: "civic" }
      ],
      durationMinutes: 6,
      weekOverrides: {
        "2026-12-28": [
          { id: "re", name: "Religious Education", source: "re", logical: true, durationMinutes: 0 },
          { id: "eng", name: "English", source: "eng", logical: true, durationMinutes: 0 },
          { id: "ict", name: "ICT", source: "ict", logical: true, hard: true, durationMinutes: 6, retakes: 2 },
          { id: "math2", name: "Mathematics II", source: "math2", logical: true, hard: true, durationMinutes: 6, typed: true, retakes: 2 }
        ]
      },
      questions: 10,
      days: 4,
      weight: 25,
      pass: 80,
      pointsPerCorrect: 1
    }
  };
});
