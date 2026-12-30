# Syllabus data

- index.json: list of subjects with file paths and counts
- subjects/<slug>.json: subject, slug, level, forms[] > topics[] > subtopics[] > competences[]; plus introduction[] and appendices[] ({title, content[]})
- competence: code, title, learning_activities[], expected_standards[], original_code (only when the code was changed)
- form is a number, or the string "3-4" for the combined Literature section
- code is unique within a subject, not across subjects: use slug + code as the key
- changes_log.json: every renumbered code and automatic word correction

## IDs and aliases
- every topic, subtopic and competence has `id` = slug:code
- `aliases` / aliases.json hold earlier IDs. Look up a live `id` first, then aliases. An alias with `also_a_live_id` true or several `targets` is ambiguous: show the choices or check the item title
- `provenance` is per subject; `source_page` is on Chemistry competences; `needs_review` marks known gaps; see VALIDATION.md
