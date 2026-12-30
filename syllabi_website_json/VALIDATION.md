# Validation report

## Result
- Chemistry added: 18 topics, 84 subtopics, 122 competences (Forms 1-4)
- Checks passed on all 14 subjects: no duplicate IDs, codes match their parents, index counts match the files, every earlier code in the 13 supplied files still exists
- 435 text-correction entries and 10 Chemistry renumberings are recorded in changes_log.json
- 32 aliases in aliases.json; 10 of them are ambiguous

## Ambiguous aliases
These old codes are also a live ID, or point to more than one item. The app must look up live IDs first.
- mathematics-i:4.5.1 -> mathematics-i:4.5.2.1
- biology:2.5.1 -> biology:2.5.1.1
- biology:3.1.1.2 -> biology:3.1.2.1
- physics:3.2.1.1 -> physics:3.3.2.1
- physics:4.2.1 -> physics:4.2.2
- physics:4.2.1.1 -> physics:4.2.2.1
- civic-education:2.3.1.1 -> civic-education:2.2.3.1
- chemistry:4.3.3 -> chemistry:4.3.5
- chemistry:4.3.3.1 -> chemistry:4.3.5.1
- chemistry:4.3.3.2 -> chemistry:4.3.5.2

## Gaps not filled (no text was invented)
- Mathematics II 1.2.2.1 “Apply the concept of set operations in real life”: no expected standards
- Physics 4.4 “Renewable energy system” (Form 4): topic has no subtopics
- Physical Education 2.3 “fitness activities” (Form 2): topic has no subtopics
- Mathematics II: no ISBN found in the data
- Civic Education: no ISBN found in the data

## Please check against the printed syllabuses
- Chemistry formulas were rebuilt by hand (subscripts, fractions, nuclide notation). The silicone chain diagram is described in words.
- Chemistry wording kept as printed although it looks doubtful: silicon dioxide as a fire extinguisher (4.2.8.1); sodium ions listed under toxic metals with high blood pressure and Alzheimer's (4.1.3.2); "anthropological activities" (4.4.1.1); "Manufacturing of limestone" (4.2.7.3).
- The barcode digits on the Chemistry cover do not match the printed ISBN. The printed ISBN was used.
- Introduction and appendices of the 13 earlier files were not proofread. Appendices titled with single letters are marked needs_review.
- The 13 earlier files were not compared with their source PDFs, which were not part of this upload.
- Spelling variants (British/American) were left as printed.
