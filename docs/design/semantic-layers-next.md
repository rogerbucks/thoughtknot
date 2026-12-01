---
status: a proposal for the owner to decide on, nothing built
date: 1 Dec 2026
---

# Semantic layers, next: tools that specify the layers, views by layer, and a projection layer

A proposal, not decisions. The owner, rogerbucks, asked on 1 Dec 2026 for deep research on three things. Nothing here
is built, and no rule is changed. The terms and the decisions so far are in [semantic-layers.md](semantic-layers.md).

- **Part 1.** Tools and methods that could specify each layer for a person, as proposals.
- **Part 2.** Every view the product has today, by the layer it reads.
- **Part 3.** Whether a projection layer is the right thing to add.

## The short answer

- **Specify the layers from the data first, and by AI second.** Counting what a graph already holds is mature, cheap
  and explainable. Published tests say a language model's taxonomy or ontology still needs a person. Build a code-only
  proposer for Lists, Kinds and Numbers first. Confidence: fairly sure.
- **No view says which layer it reads today.** About 75 views, view types and panels were found. Most read the
  knowledge graph alone. Six read more than one layer, and nine work out their own categories. Convert them through one shared table,
  starting with the graph card. Confidence: confident on the inventory, fairly sure on the order.
- **Do not add a projection layer.** Name what the semantic layer hands to a view, and make every view read it. The
  word "projection" already has five meanings in this repo. The proposed name is the **found graph**. Confidence:
  fairly sure.

## How this was researched

- **Sources.** Published sources were read on 1 Dec 2026: papers, W3C documents, vendor documents and licence files.
  The "Sources" section links about 150 of them, and marks each one read only as a summary.
- **Confidence words.** Each finding says confident, fairly sure or guessing. A number is given only as its paper
  states it.
- **Checked twice where it matters.** A licence or a date was checked in two places where both could be reached. Where
  only one was reached, the line says "one source".
- **Not reached.** Some papers could be read only as an abstract. Those lines say "numbers not read". Nothing is
  filled in from memory.
- **The repo.** The view inventory comes from the code and the spec on main at commit 75f0fbeef.
- **Vendor tests.** A test run by a vendor on its own product is marked "vendor-run".

## Part 1: tools and methods that specify the layers

### The rule every method must fit

A model's output is only a proposal. A person accepts it. That is already how ThoughtKnot works, and every method
below is judged against it.

- **One check on what a model may write.** `packages/core/src/author-ban.ts` refuses a model's line that declares an
  author kind or a provenance link (`author_ban_one_check`). The core sets who proposed a change
  (`proposer_set_by_core`).
- **Shown, never applied.** A proposed change is shown over the graph with nothing written
  (`proposal_shown_not_applied`). A person decides (`person_decides`). Nothing is sent to an AI unless the person
  sends it (`never_in_background`).
- **By block.** Each change names its block, and the review groups changes by layer (`proposal_by_block`). A new kind
  is its own change, apart from the things that use it (`new_kind_apart`).
- **The code.** The flow is `packages/core/src/proposals.ts`, `packages/core/src/proposals-review.ts` and the files
  beside them. The card is `packages/core/src/display/proposals/proposal-strip.ts`.
- **What this adds for code.** A proposal made by code, with no AI, should use the same card. It is marked as made by
  code, as a saved phrase is. It needs no send, so it works offline.

### What ThoughtKnot already works out

The product already finds structure in a graph. Most of it is drawn straight away, and never offered as a change.

- **Groups from links.** `packages/core/src/louvain.ts` finds clusters. `packages/core/src/detail-levels.ts` turns
  them into subject, area and topic levels. Applied as a view.
- **Categories from a property.** `gridProperty` in `packages/core/src/view-types/grid-view.ts` picks the property
  most things carry, with two to twelve values. Applied as a view.
- **Measures from numbers.** `packages/core/src/measures.ts` treats a number that two things share as a measure.
  Applied as a view.
- **Columns from a table.** `proposeMapping` in `packages/core/src/csv-mapping.ts` guesses the key, kind and number
  columns. A proposal the person saves.
- **Kinds that are used but not declared.** `packages/core/src/schema-checks.ts` warns of them as GN715 and GN716. A
  warning with a fix, not a proposal.
- **A type change from its instances.** `packages/core/src/type-suggestion.ts` offers one when most instances share a
  value (`type_suggestion_bundle`). A proposal.
- **Names, values and levels by AI.** `packages/core/src/ai-suggestions.ts` suggests a category or an intent link
  (`ai_suggest_values`). AI level names are kept only once saved (`ai_levels`). Proposals.
- **The same thing in two graphs.** `packages/graph-spec/src/mesh/same-as.js` lists matching names as guesses.
- **The gap.** Each of these stops at a view or a warning. None writes a Lists, Kinds or Numbers line for review.
  The spec already allows it for lists: `list_offered_from_levels` is a "may".

### Taxonomy: classic induction

These build a tree of terms from a large body of text. All are research code. None runs in JavaScript.

- **Hearst patterns (1992).** Phrases such as "X such as Y" give "Y is a kind of X". The paper is the foundation.
  - **Maturity and licence.** A method, not a product. Trivial to write as patterns.
  - **Evaluation.** Numbers not read.
  - **Fit.** Poor for short notes, which seldom hold such phrases. This is a judgement, not a published result.
  - **Confidence.** Confident on what it is, guessing on the fit.
- **TExEval, the benchmark (SemEval-2015 Task 17 and SemEval-2016 Task 13).** The shared tests for taxonomy
  extraction. Later papers still report on their Environment and Science sets.
- **TAXI (2016).** Patterns, substrings and a focused crawl. A later paper reports it at 0.167 accuracy on
  Environment. One source.
- **TaxoGen (2018).** Clusters term embeddings level by level, with no training labels.
  - **Licence.** The repo shows none, so it cannot be reused.
  - **Evaluation.** Numbers not read.
  - **Fit.** The idea is close to what `packages/core/src/detail-levels.ts` does with links.
- **Confidence for this group.** Fairly sure. These need far more text than a personal vault holds.

### Taxonomy: growing a tree from a seed

These attach new terms to a tree a person has started. That matches a vault with a few lists already.

- **HiExpan (2018).** Grows a seed tree from a corpus. GPL-3.0, so its code cannot go into an MPL-2.0 project. The
  seed idea is free to use.
- **CoRel (2020).** Grows a seed topic tree by learning the relation. No licence shown. Numbers not read.
- **TaxoExpan and STEAM (2020).** Learn where a new term goes from the tree itself. STEAM is reported at 0.361
  accuracy on Environment and 0.365 on Science, by a later paper. One source.
- **TMN and TaxoEnrich (2021 and 2022).** Later methods of the same kind. Numbers not read here.
- **Maturity.** All are research prototypes in Python, most needing a GPU.
- **Fit.** Guessing. They were tested on trees of thousands of terms. A vault has tens or hundreds.

### Taxonomy: with a language model

- **TaxoInstruct (2024, preprint).** Tunes one model to give a term's parent and its siblings.
  - **Evaluation.** It reports 0.5115 accuracy on Environment and 0.6165 on Science. An untuned Llama-3.1 70B scored
    0.3654 and 0.4471 on the same sets.
  - **Maturity and licence.** Research code that needs a GPU. No licence shown.
  - **Reuse.** The two questions it asks: "what is this under?" and "what sits beside this?".
  - **Confidence.** Confident on the numbers as stated. One source.
- **Chain-of-Layer (CIKM 2024).** A model builds the tree top down, one layer at a time, from a given set of terms. A
  small ranking model filters out terms the model made up.
  - **Evaluation.** With GPT-4 and five examples, edge F1 was 96.43 on Wiki, 47.96 on DBLP and 51.59 on
    SemEval-Sci.
  - **Its own limits.** The authors say results fall past about 80 terms. They say the model invents terms and wrong
    parent links.
  - **Reuse.** The layered prompt is easy to write in TypeScript against the AI the person chose.
  - **Confidence.** Confident.
- **"Prompting or fine-tuning?" (2023).** Prompting beat fine-tuning with little data. But a prompted tree broke more
  structural rules. Numbers not read.
- **TnT-LLM (Microsoft, KDD 2024).** A model writes a label taxonomy in stages, then labels the data with it.
  - **Evaluation.** People agreed only moderately on its accuracy: Fleiss kappa 0.476 and 0.478. The raters were three
    of the authors.
  - **Reuse.** The idea of labelling things with a proposed list, to show its fit before it is kept.
- **TaxoAdapt (ACL 2025).** Grows a tree to fit a corpus, in several dimensions. Apache-2.0. Its gains were judged by
  a model, and were read here from a summary only.
- **Newer work (2026).** BoostTaxo, SPARROW and TIGA were read as abstracts only. SPARROW targets the fall in quality
  as the set grows. TIGA's authors say it costs far more tokens and time.

### Taxonomy: where language models fail

- **TaxoGlimpse (VLDB 2024).** It asked 18 models about 10 real taxonomies.
  - **Evaluation.** On its hard questions, GPT-4 scored 0.921 on eBay's tree and 0.857 on Google's. It scored 0.708
    on ACM-CCS, 0.653 on NCBI and 0.626 on Glottolog.
  - **The pattern.** Accuracy falls from the root to the leaves, and on specialised subjects.
- **Made-up terms and wrong parents.** Reported by the Chain-of-Layer authors.
- **Worse as the set grows.** Reported by Chain-of-Layer and SPARROW.
- **What it means here.** A model's tree is a useful first draft for common subjects. It is weakest where a vault is
  most its own. So each edge must be shown with what it rests on, and accepted one branch at a time.
- **Confidence.** Confident on the pattern. No source was found on rare terms being dropped.

### SKOS: the standard and its tools

The Lists block already follows SKOS (Q-35). The tools round SKOS mostly check and publish. They do not invent.

- **SKOS Reference (W3C Recommendation, 18 Aug 2009).** Concept schemes, broader, narrower and related. It also has
  five mapping links, from exact match to related match. Only exact match is transitive.
- **Skosify.** Cleans and converts a vocabulary to SKOS. Python, MIT. Its last release was 31 Aug 2021.
- **qSKOS.** Finds quality problems: loops, orphan concepts and clashing labels. Java, GPL-3.0. Released 1 Jun 2024.
  - **Reuse.** The list of checks, written again in the core. Not the code, because of the licence.
- **Skosmos.** A browser for SKOS vocabularies. PHP, MIT. Released 18 Nov 2026.
- **Annif.** Assigns concepts from an existing vocabulary to documents. Python, Apache-2.0. Released 12 Nov 2026. It
  tags with a list. It does not make one.
- **SSSOM.** A plain table format for mappings, with a field for what each mapping rests on. BSD-3-Clause.
  - **Reuse.** Its fields are a good model for the record behind a proposed `matches` line.
- **VocBench and PoolParty.** Not checked. Nothing is claimed about them.
- **Confidence.** Confident on SKOS and the licences. Each licence is from one place, except Skosify and SSSOM.

### Aligning to an outside vocabulary

This is the `matches` line: an entry or a kind matched to a standard term.

- **OAEI.** The yearly test of ontology matchers. In 2024 it ran 13 tracks with 13 systems. Its results pages are
  marked preliminary.
- **LogMap and AML.** The long-standing matchers. Java, Apache-2.0, from one source. LogMap is still pushed to.
- **BERTMap and DeepOnto.** A tuned BERT model for matching, and its library. Python, Apache-2.0. It "often beat"
  LogMap and AML on three biomedical tasks. Numbers not read.
- **OLaLa and LLMs4OM (2023 and 2024).** Find candidates with embeddings, then let a model decide. Both claim results
  near trained systems. Numbers not read. LLMs4OM's code is OntoAligner, Apache-2.0.
- **MILA (2025).** Asks the model only about borderline pairs. It reports the best F-measure in 5 of 7 OAEI
  biomedical tasks. Self-reported.
- **Agent-OM (VLDB 2024).** Two agents with tools. It ranked third of 13 on the 2022 Conference track. Its authors
  say made-up answers cannot be removed entirely. Its code's licence is unclear.
- **OpenRefine reconciliation.** A plain web interface for matching names to a service such as Wikidata. A W3C
  Community Group report, not a standard.
- **Reuse.** The pattern from MILA: code finds candidates, and a model is asked only about the close calls.
- **Fit with the rules.** A library is never fetched (`source_versioned`). So matching works only against libraries
  on hand. Reconciling against a web service would need the person's own yes each time.
- **Confidence.** Fairly sure.

### Entity and type resolution

This is finding that two things are one, and what kind a thing is.

- **Classic record linkage.** Splink is MIT, in Python, and released 18 Sep 2026. dedupe is MIT. Zingg is AGPL-3.0,
  so its code cannot be used. All are made for rows in tables.
- **Trained matchers.** Ditto (Apache-2.0) and DeepMatcher (BSD-3-Clause) tune a language model on labelled pairs.
- **Language models with no training (Peeters and Bizer).** GPT-4 scored F1 89.61 on WDC Products, against 84.90 for
  Ditto. It scored 76.38 on Amazon-Google, below Ditto's 80.07.
  - **The useful finding.** Trained matchers fell badly on products they had not seen. The model did not.
- **Jellyfish (EMNLP 2024).** A local model tuned for matching and cleaning. It needs a GPU. Numbers not read.
- **Kind of a column (ArcheType, VLDB 2024).** A model names a column's type. MIT. It scored 66.0 micro-F1 on
  SOTAB-27 with GPT-3.5, with no training. It scored only 27.2 to 35.8 on a specialised label set.
- **Linking to Wikidata (ReFinED).** Apache-2.0, Python, with a large model to download.
- **What ThoughtKnot has.** Names are one after normalising (`name_identity`). `SAME_AS` is written by a person. Near
  names are found by a spelling distance (`category_from_scheme`).
- **Reuse.** Offer `SAME_AS` and `also` lines from the spelling distance first. Ask a model only about close pairs.
- **Confidence.** Confident on the numbers. Fairly sure on the reuse.

### Ontology: learning from text

- **The layer cake (Buitelaar, Cimiano and Magnini, 2005).** The classic order of work: terms, synonyms, concepts, a
  concept tree, relations, then rules. Each step is harder than the last.
- **A survey of the classic methods (Asim and others, 2018).** Most systems need seed words or a base ontology. It
  names relation extraction as the hard part.
- **Surveys of language model methods (2024 and 2025).** Three were found. They agree that models help most with the
  lower steps of the cake.
- **Text2Onto and OntoLearn.** No primary source was reached. Nothing is claimed about them.
- **What it means here.** The cake's lower steps are what the notation already captures as a person types. The upper
  steps are where a proposal helps: the kind tree and the link types' ends.
- **Confidence.** Fairly sure.

### Ontology: language model evaluations

- **LLMs4OL (ISWC 2023).** It tested models with no training on three jobs: naming a term's kind, finding the tree,
  and finding other relations.
  - **Evaluation.** Naming a kind scored 91.7% on WordNet but 16.1% on NCI, a medical set, by MAP@1. The tree scored F1 78.1 on
    UMLS. Other relations scored F1 49.5 on UMLS.
  - **The authors' conclusion.** Models are "not sufficiently suitable for ontology construction" where the subject
    is hard. Tuned, they "might work as suitable assistants".
  - **Confidence.** Confident. The paper's text and its table differ on one GeoNames number.
- **The LLMs4OL challenges (ISWC 2024 and 2025).** The 2025 round added extracting terms from raw text. Its overview
  says mixed pipelines did best. Scores not read.
- **OntoLearner.** A Python library for the four jobs, MIT. Its versions differ between sources.
- **Reuse.** The prompts and the test sets. Text2KGBench (ISWC 2023) is a ready test of whether extracted facts keep
  to a given ontology.

### Ontology: end-to-end builders

- **OLLM (NeurIPS 2024).** Tunes a model to write a whole kind tree.
  - **Evaluation.** On Wikipedia it scored fuzzy F1 0.915 and graph F1 0.644. An untuned model was close: 0.871 and
    0.639. Plain memorising won on two of the measures.
  - **Fit.** It needs tuning on a GPU. Read it as a reference, not a part.
- **NeOn-GPT (ESWC 2024).** A chain of prompts that follows a known method. Its authors say models lack the reasoning
  and domain skill. A follow-up found its trees shallow in the life sciences.
- **Ontogenia (2024 and 2025).** Starts from the questions the ontology must answer. It claims results better than
  novice engineers. Numbers not read.
- **DRAGON-AI (Journal of Biomedical Semantics, 2024).** Proposes new terms, definitions and links for an existing
  ontology, from what is already there.
  - **Evaluation, in words only.** Proposed links were precise, a little below a logic reasoner. Definitions were
    acceptable but below human ones.
  - **Its conclusion.** Curators must stay in charge. This is the closest published match to the propose and accept
    flow.
- **OntoGPT and SPIRES (2024).** Fills a given schema from text. It does not learn the schema.
- **How often people accept.** No overall acceptance rate was found in print. One 2026 workshop paper measures it for
  each proposal. It was read from a summary only.
- **Confidence.** Fairly sure. Most numbers were not read.

### Ontology: schema found while extracting

These tools pull facts from text and settle the kinds as they go. ThoughtKnot's text to graph is the same job.

- **EDC: extract, define, canonicalise (EMNLP 2024).** Extract freely. Write a definition for each kind and link
  type. Then merge the ones that mean the same. Numbers not read.
  - **Reuse.** The third step fits `new_kind_apart`: a new kind is offered apart, next to the nearest kind there is.
- **GraphRAG prompt tuning (Microsoft).** Reads a sample of the documents and proposes the kinds to extract. No test
  of that step was found.
- **KGGen (2025).** Extracts, then clusters like names. Python, MIT. Its claims were not checked.
- **AutoSchemaKG (2025).** Schema and facts together, at web scale. Its abstract claims about 92% agreement with
  hand-made schemas. One source. Too heavy to use.
- **LangChain's graph transformer and Neo4j's graph builder.** Both take a list of allowed kinds. Neither proposes
  one. The Neo4j tool is Apache-2.0 and marked experimental.
- **Confidence.** Fairly sure on what each does. Guessing on quality.

### Kinds from the data: SHACL shape extraction

These read a graph and write down the rules it already keeps. They use no AI.

- **QSE (VLDB 2023).** For each kind, it counts the properties, their value types and how many each thing has.
  - **Support and confidence.** Each found rule carries how many things back it, and what share. A weak rule is
    dropped.
  - **Evaluation.** Its abstract reports a 12 times cut in extraction time. It filtered up to 93% of invalid or
    spurious shapes.
  - **Maturity and licence.** Research code in Java, MIT. It asks for a large memory. No releases listed.
  - **Reuse.** The method, written again in the core. On a few thousand things it is plain counting.
  - **Confidence.** Confident. The abstract was read on two pages.
- **SHACTOR (SIGMOD 2023, a demo).** A screen over QSE: extract, look, then clean the data that breaks a shape. The
  third step matters. A rule found from data repeats the data's mistakes.
- **sheXer.** Extracts ShEx or SHACL from RDF. Python, Apache-2.0. Its test results were not read.
- **Astrea (ESWC 2020).** Not from data. It turns an ontology's rules into SHACL shapes by a fixed table.
  - **Reuse.** The same step the Kinds export needs: Kinds lines out as SHACL.
- **SHACLearner.** Learns shapes by rule mining. Heavier than a small graph needs.
- **"SHACL and ShEx in the wild" (2022).** A survey of users. It concludes that a person must review extracted
  shapes.
- **Language models writing shapes (2025 and 2026).** Three papers were found. Accuracy numbers were not read.
- **The standards.** SHACL is a W3C Recommendation of 2017. SHACL 1.2 Core is still a working draft.
- **SHACLGEN.** No source was found. Nothing is claimed.

### Kinds from the data: property graphs

ThoughtKnot's graph is a property graph, so these fit most closely.

- **PG-Schema (SIGMOD 2023).** A schema language for property graphs: node types, edge types, a kind tree and keys.
  It was written to feed GQL.
- **GQL (ISO/IEC 39075, April 2024).** The standard has graph types. Its text was not read, as it is paid for.
- **"Common foundations" (WWW 2025).** A formal comparison of SHACL, ShEx and PG-Schema. It defines the part all
  three share.
  - **Reuse.** A check list for the Kinds export: what will survive in all three.
- **Schema inference for property graphs (EDBT 2021) and GMMSchema (EDBT 2022).** Find node types by grouping things
  with like labels and properties.
- **PG-HIVE (November 2025).** Finds node and edge types, value types and counts, and writes PG-Schema. MIT. It needs
  Neo4j and Spark, so only the idea is usable.
- **Neo4j's schema procedure, apoc.meta.schema.** Samples a database and reports its form. Results can differ between runs.
- **JSON schema inference (Baazizi and others, VLDB Journal 2019).** Infers a schema from JSON, with a setting for
  how exact or how short it is.
  - **Reuse.** That setting is the right control for a proposal: strict or loose.
- **Confidence.** Confident on what each is. Numbers for the EDBT papers were not read.

### Semantic model: the vendors' formats

Each writes measures and dimensions as text. None is a fit to embed, but the words and one format are worth having.

- **dbt MetricFlow.** Semantic models with entities, dimensions and metrics, in YAML.
  - **Licence.** Apache-2.0, announced 14 Oct 2025. Two sources.
  - **A change to note.** Its latest form drops "measures": simple metrics replace them. ThoughtKnot keeps both
    words, as decided.
- **Cube.** Cubes hold measures, dimensions and joins. Views sit over cubes as what a user asks. Its README says the
  backend is Apache-2.0.
- **LookML (Google Looker).** Views map to tables, and explores are what a user asks. Proprietary, by inference.
- **AtScale SML.** A YAML modelling language, Apache-2.0, opened on 10 Sep 2024. Rich and heavy.
- **Malloy.** A language of sources, measures, dimensions and views, MIT. Its "view" is a saved query on a source.
- **Apache Ossie, once OSI.** Launched by Snowflake and others on 23 Sep 2025. It joined the Apache Incubator in July
  2026. Apache-2.0, with a JSON schema. It has no formal release yet.
- **Snowflake semantic views, Databricks metric views, Power BI's TMDL, Rill.** Each is the same idea in its own
  file form.
- **Reuse.** The words, which semantic-layers.md already matched. Ossie stays parked until 1.0, as decided on 30 Nov
  2026. Nothing here changes that.
- **Confidence.** Confident on licences and dates with two sources. Fairly sure on the rest.

### Semantic model: generators

Every large vendor now drafts a model with AI. Every one keeps a person's approval.

- **dbt Copilot.** "Generate Semantic Model" and "Generate Metrics" give a change the person approves, file by file.
  No accuracy claim is made.
- **Cube.** Its agent drafts models from tables and converts LookML. Cube's own guidance is that AI drafts and people
  approve.
- **Snowflake.** A wizard drafts a semantic view and mines past queries for joins. Its older open generator is
  Apache-2.0 and now replaced.
- **Looker.** Gemini drafts dimensions and measures from plain words. Still marked preview in the page read.
- **Databricks.** Its assistant drafts a metric view from plain words.
- **The gap in the evidence.** No independent test of a generated semantic model was found. That is said plainly: the
  quality of these drafts is not published.
- **What it means here.** The pattern is the one ThoughtKnot has. The proposal card is the right home for it.
- **Confidence.** Fairly sure on the features. Confident that no independent test was found.

### Semantic model: suggesting measures from value types

A measure can be suggested with no AI, from what sort of value a property holds.

- **APT (Mackinlay, 1986) and Tableau's Show Me (2007).** The first rules for choosing a chart from the types of the
  data.
- **Voyager, CompassQL and Draco (2016 to 2018).** List the charts a data set allows, and rank them by rules of
  perception.
- **QuickInsights (Microsoft, SIGMOD 2019).** Mines notable patterns from a table. Tested on 447 data sets, and
  shipped in Power BI.
- **LIDA (ACL 2023).** A model summarises the data, proposes goals, then writes the chart.
- **Reuse.** The rule all share: a number is a candidate measure. A value from a short list, or a date, is a
  candidate dimension.
- **What ThoughtKnot has.** `packages/core/src/measures.ts` and `packages/core/src/facet-counts.ts` already apply
  that rule, as a view. A proposed Numbers line is one step on.
- **A limit.** None of these judges whether a measure means anything to the business. Only the person can.
- **Confidence.** Confident on the papers. Fairly sure on the reuse.

### Semantic layer: what the evidence says

The claim tested is this: a model answers questions better through defined metrics than from raw tables.

- **Sequeda, Allemang and Jacob (2023).** GPT-4 scored 16% on SQL alone and 54% over a knowledge graph. One insurance
  schema. Vendor-run.
- **dbt Labs (7 Apr 2026).** Text to SQL scored 64.5% and its semantic layer 72.7%, on 11 questions. Vendor-run.
- **Rumiantsau and Fokeev (April 2026).** With a hand-written model document, 67.7 to 68.7%. Without, 45.5 to 50.5%.
  100 questions.
- **AtScale (28 Oct 2026).** Its layer raised each model's score on 410 questions. Vendor-run, and not yet checked by
  the benchmark's owners.
- **The pattern.** Every test shows a gain. Almost all are vendor-run and small. In each, people built the model by
  hand.
- **dbt's own caution.** A semantic layer answers only what has been modelled.
- **What it means here.** It supports `metric_named` and `ask_catalogue`: an AI asks by name. It does not show that
  a generated model is good enough.
- **Confidence.** Fairly sure on the direction. Guessing on the size.

### What to reuse, build and avoid

- **Reuse as standards.** SKOS for lists, SHACL for checks and PG-Schema's ideas for the Kinds export. SSSOM's fields
  for the record behind a `matches` line.
- **Reuse as methods, written again.** QSE's counting with support and confidence. qSKOS's checks. The JSON
  inference setting for strict or loose. Chain-of-Layer's layered prompt. EDC's merge step. MILA's "ask only the
  close calls".
- **Reuse as test sets.** TExEval, the LLMs4OL sets and Text2KGBench, to measure the proposer before it ships.
- **Build.** The proposer itself, in the core, in TypeScript and Python as the readers are.
- **Avoid as code.** Anything GPL or AGPL: HiExpan, qSKOS and Zingg. Anything with no licence: TaxoGen, CoRel,
  TaxoInstruct and TaxoGlimpse. ThoughtKnot is MPL-2.0.
- **Avoid as parts.** Anything that needs Python, a GPU, Spark or a database to run: OLLM, PG-HIVE, QSE as shipped,
  BERTMap and ReFinED.
- **Nothing mature runs in TypeScript.** Every tool found is Python or Java. So the choice is to write the methods
  again, not to embed a tool.

### Options for the first build

All figures are estimates. They assume the Lists and Numbers blocks exist, which is SN2 and SN4 work.

#### Option 1: offer from what is there, by code

A code-only proposer. It counts what the graph holds and offers lines for Lists, Kinds and Numbers.

- **Pros.** Works offline and sends nothing. Every proposal shows its counts. It is the same each time. It gives a
  later AI step its list of candidates.
- **Cons.** It only describes the data, so a mistake in the data becomes a proposal. It cannot name a broader entry
  that is not written anywhere.
- **Estimates.** Cost: about 3 to 4 weeks. Risk: low to medium. Time: after SN4.

#### Option 2: ask the AI first

A layered prompt proposes the lists and the kind tree from the note's text.

- **Pros.** Finds broader entries and kinds nobody has typed. The most striking result on a new vault.
- **Cons.** The published failures apply: made-up terms, weak leaves and worse results past about 80 terms. It needs a
  send each time. It has no counts to show.
- **Estimates.** Cost: about 3 to 5 weeks. Risk: medium to high. Time: after SN4.

#### Option 3: match to outside vocabularies first

Offer `matches` lines against shipped libraries.

- **Pros.** Makes exports richer. Uses the best-tested family of tools.
- **Cons.** Helps only a person who wants a standard. Few libraries ship today. It leaves the lists themselves
  unwritten.
- **Estimates.** Cost: about 2 to 3 weeks. Risk: medium. Time: after `use_line`.

#### Option 4: wait

Build no proposer until the layer tabs are in use.

- **Pros.** No cost now. Real use would show which layer people leave empty.
- **Cons.** The Lists and Numbers tabs open empty on every existing vault. People type by hand what the code can
  already see.
- **Estimates.** Cost: none. Risk: the tabs look unfinished. Time: none.

### Recommended first build

**Option 1, then a narrow slice of option 2.** Confidence: fairly sure.

#### Stage A: lists from values

- **What it offers.** A `Priority: High, Medium, Low` line, for a property that most things of a kind carry. The same
  test as `gridProperty`: two to twelve values.
- **What it shows.** How many things carry each value, and which values are one edit apart.
- **What it also offers.** A near-miss value as a correction, by the spelling distance of `category_from_scheme`.
- **The rule it builds.** `list_offered_from_levels`, which is a "may" today.
- **Estimates.** Cost: about 1 week. Risk: low.

#### Stage B: kinds from use

- **What it offers.** A Kinds line for each kind, link type and property in use but not declared. Today these are
  only the warnings GN715 and GN716.
- **What it works out.** A property's owner and value type. Whether every thing of the kind has it. A link type's two
  ends.
- **Support and confidence, as QSE has them.** Each line shows how many things back it, and what share.
- **A strict or loose setting.** Loose offers only what nearly all things keep.
- **A guard from SHACTOR.** A proposed check lists the things that would break it, before it is accepted.
- **Estimates.** Cost: about 1 to 2 weeks. Risk: medium, as a wrong "required" annoys.

#### Stage C: numbers from value types

- **What it offers.** A Measure line for a number property, with sum or average left for the person to pick. A
  Dimension line for each accepted list and each date.
- **What it reuses.** The guesses of `packages/core/src/measures.ts` and `proposeMapping`.
- **Estimates.** Cost: about 1 week. Risk: low.

#### Stage D: one AI question, where code cannot answer

- **What it asks.** Only this: given these accepted entries, what broader entry sits over them? One list at a time,
  and at most about 80 entries, as the paper found.
- **How.** A layered prompt, as Chain-of-Layer. The answer is in the notation, and is read and checked as any AI
  answer (`notation_ai_output`).
- **What it shows.** Each proposed parent with the entries under it. Accept is one branch at a time.
- **Guards.** The author ban, the AI mark and the send dialog apply unchanged.
- **Estimates.** Cost: about 2 to 3 weeks. Risk: medium to high.

#### Across the stages

- **One card.** Every stage uses the proposal card, grouped by block (`proposal_by_block`, `proposal_shows_line`).
- **Made by code is marked as such.** Stages A to C carry "code", not the AI mark.
- **Measure it.** Record accept, edit and reject for each kind of proposal, on the device only. No published
  acceptance rate exists, so this is the only way to know.
- **Both readers.** The counting is written in TypeScript and Python, with shared cases, as the readers are.
- **Total.** About 5 to 8 weeks for A to D, as an estimate. A to C alone are about 3 to 4 weeks.
- **Not in the first build.** Matching to outside vocabularies, offering `SAME_AS`, and a kind tree by AI.

## Part 2: existing views mapped to their layers

### How a view gets its data today

- **One reading.** `readNote` in `packages/core/src/drawing.ts` reads the note. Each graph becomes a drawing, held in
  `packages/core/src/note-reading.ts`.
- **One shared form, for some.** `shapeOf` in `packages/core/src/types-shape.ts` turns a drawing into a `GraphShape`:
  the things drawn, their links and their groups. Twenty or so views read it.
- **Who skips it.** The table, the Graphviz diagram types, the overview of a large graph, the 3D views and the board
  each read something else.
- **Saved filters reach one view.** The style graph's Filter line is read only by the overview of a large graph.
  Elsewhere a filter is a mark put on after layout.
- **The six parts of a view are described, not used.** `viewLayers` in `packages/core/src/view-layers.ts` has no
  caller.
- **Confidence.** Confident, from the code. "No caller" was checked by search.

### The words used here

- **Layer read.** The layer whose lines hold the data the view shows.
- **Band.** One of Story, Screen, Layout and Looks. D-29 already split today's seven diagram types. Graph, table,
  timeline and board are screens. Network, tree, flow, radial and lanes are layouts.
- **Says its layer.** Whether the view tells the person, in words, which layer it reads. That is `view_says_layer`.
- **The finding for all of them.** No view says its layer today. The screens' words name only the graph, as in
  "Drawing of graph". So the lines below do not repeat it.
- **Keyboard.** A view drawn as marks gets the card's keyboard focus and outline, through
  `packages/core/src/view-types/view-parts.ts`. That was checked for the shared path, not view by view.

### Reads the knowledge graph

These read things and links only. Converting each is a label and one entry in a shared table.

- **Network, tree, flow, radial and lanes.** The five layouts of a graph (`diagram_type_set`). Band: Layout. They
  read the drawing directly. Converting: the label.
- **Force, ego, block, arc and containment.** Mark views in `packages/core/src/view-types/` (`view_types_offered`,
  `projection_arc`). Band: Layout, as each only places things. Converting: the label.
- **Pole.** Reads only SUPPORTS and CONTRADICTS links (`intent_pole_view`). Band: Layout.
- **Map.** Reads latitude and longitude as numbers (`projection_map`). Band: Layout. It keeps its name.
- **Plan and timeline.** Read dates and links. Band: Screen. Plan also prompts for missing dates
  (`views_as_scaffolds`), which is a kind of check.
- **Explore from here.** A tree of links from one thing (`explore_from_here`). Band: Layout.
- **Walked paths and play.** Read the path blocks (`record_and_play`). Band: Story. The steps are presentation, and
  what they show is the knowledge graph.
- **2.5D, 3D, globe and headset.** Read the marks a flat view drew, not the data (`scale_space_view`, `globe_view`).
  Band: Layout, as a space. They take their layer from the view they show.
- **Quick info and the mini-map.** Read what is drawn (`quick_info`, `mini_map`). Band: Screen.

### Reads the ontology

- **The schema picture.** `packages/core/src/schema-picture.ts` draws the declared kinds (`schema_drawn`). Band:
  Screen. It is the only picture of the ontology today.
  - **Converting.** It becomes the Kinds view (`kinds_tab_tree`): the kind tree, each property's kind, and loops
    marked.
- **The inspector's value types.** `packages/core/src/inspector.ts` reads a property's declared value type to pick an
  input. It is part of the details panel, below.
- **Nothing else.** No other view reads the declared kinds. Views that group by kind read the kind written on each
  thing, which is knowledge graph data.
- **A risk in converting.** Once a kind tree exists, each of those views must ask one function for a thing's kinds.
  The review recorded this as M-03.

### Reads a taxonomy that is not written

No list is authored yet, so no view reads the taxonomy. These views work out categories for themselves.

- **Grid.** Columns are the values of a property that code picks, and rows are kinds (`projection_grid`). Band:
  Screen. It also writes: a drag changes the property.
  - **Converting.** Columns come from a list when the property names one, in list order. The picked property becomes
    a proposal, as in Part 1.
- **Chord and hive.** Group or place things by kind. Band: Layout.
- **Treemap.** Boxes by group, else by kind, sized by link count (`view_types_offered`). Band: Screen.
- **Matrix.** Rows and columns ordered so groups form blocks (`projection_matrix`). Band: Screen. Arc shares the
  order.
- **Centroid.** One circle for each cluster, written or found. Band: Screen.
- **Density.** Squares shaded by how many things fall in each. Band: Screen. The count is worked out, and is not a
  declared measure.
- **Level clouds, roads and colours.** Found levels, a person's own grouping, or AI names (`level_clouds`,
  `own_levels`, `ai_levels`). Bands: Layout and Looks.
- **Group by, in the View menu.** A person picks a property or a kind. Band: Layout.
- **Converting all of them.** Each should say "grouped by", and name a list where one exists. Where it finds groups, it
  should say "found groups", so no one takes them for a written list.

### Reads the semantic model

- **Table totals and calculated columns.** `packages/core/src/table-totals.ts` and
  `packages/core/src/table-calculated.ts` (`table_view`, `calc_set_totals`). Part of the table, below.
- **Calculated rows in the details panel.** Part of the details panel, below.
- **Facet totals on the overview.** `packages/core/src/facet-totals.ts` (`scale_facet_counts`). Part of the overview,
  below.
- **A data set's table on a box.** Reads the file a DataSet thing names (`format_content_node`). Band: Screen.
- **No view of the model alone.** The Numbers view is planned (`numbers_tab_cards`).
- **Converting.** Totals are picked from declared measures first, as `numbers_tab_cards` already asks. A guessed
  total is labelled as guessed.

### Reads the semantic layer

- **A named view.** A query block whose header names it (`view_is_query`, `five_view_kinds`). Band: Screen.
  - **Converting.** It moves to Questions and Screen under `style_block_split`. Its label names the lens.
- **The filter panel and "ask in words".** Saved queries and AI-written ones (`untangle_ask_filter`). Band: Screen.
  - **Converting.** The label says "filtered by", with the question's name.
- **Rules and highlights.** A look that names a lens or a condition (`rule_look_builder`). Band: Looks.
- **The intent overlay.** Marks what supports or contradicts an intent (`intent_overlay`). Band: Looks.
- **Claude's pane: show, present and decide.** A tool picks things by a lens or a query (`claude_shows`,
  `claude_presents`, `claude_asks_decision`). Bands: Screen and Story.
  - **Converting.** A tool answer must say its graph and layer too. `view_says_layer` names tool answers.
- **Filtered views for sharing.** `packages/boundary/src/filtered-views.ts` (`corporate_filtered_views`), shown by
  `packages/web/src/site.ts`. The shared page must say its layer too.

### Reads presentation only

These show no layer of meaning by themselves. Their label should say so, or name the graph they sit on.

- **The board.** Reads its own block (`board_view`). Band: Screen. Its items are not graph data until decomposed.
- **Graph views on a board.** A board item that draws a graph by a view type (`board_view_items`). It takes the layer
  of that view.
- **Sketches and ink.** Read the sketch block (`sketch_drawn`). Band: Screen.
- **Fisheye, hyperbolic and sphere.** Bend what a view drew, and read no data. Band: Layout.
- **Semantic zoom.** Steps the detail drawn as the person zooms. Band: Layout. Its nearest step shows properties.
- **Flow motion, certainty marks and images on boxes.** Band: Looks. Certainty reads a link's own properties, which
  is knowledge graph data.
- **The preset panel, the View menu and the side rail.** Controls, not views. Under `screen_layout_rail` the rail
  splits into Screen and Layout.
- **The picture for readers and the export form.** Write an image of a view (`picture_for_readers`). They take the
  layer of that view.

### Reads more than one layer

Six views mix layers. Each needs more than a label.

- **The table.** Things and their properties, plus calculated columns and totals (`table_view`). Knowledge graph and
  semantic model. It also writes cells.
  - **Converting.** Mark the worked-out columns and the totals row as Numbers. An edit there is refused with a
    reason, as now.
- **The details panel and inspector.** A thing's properties, its kind's value types, calculated values and problems
  (`tap_for_details`). Knowledge graph, ontology and semantic model.
  - **Converting.** Group the rows under block names: Things, Kinds and Numbers.
- **The overview of a large graph.** Index rows, facets, totals and the saved filter (`scale_overview`). Knowledge
  graph, semantic model and semantic layer.
  - **Converting.** The hardest. It reads the index, not the note. It waits on `index_every_layer`.
- **The grid.** Things, plus categories it picks, and it writes back. Covered above.
- **The proposal card and the changes view.** Show lines from any block (`proposal_shown_not_applied`,
  `changes_view`).
  - **Converting.** Already planned: grouped by layer under `proposal_by_block`.
- **The editor pane.** Shows the text of any block. The layer tabs are its conversion (`layer_tab_labelled`,
  `layer_tabs_calm`).

### Reads none cleanly

- **The process debugger.** Reads a test run of a process (`process_debugger`). A run is neither note data nor
  presentation. Proposed: it says "a run", and names the graph.
- **The Obsidian Bases graph view.** Reads notes and their links from the host, not a graph block
  (`bases_graph_view`). Proposed: it says "notes", not a layer.
- **Density, as a count.** It shows a number no layer defines. Proposed: label it "count of things".
- **Problems, notices and progress.** These report on the reading, not on a layer. A problem already names its line,
  and should name its block.

### Built but on no screen

Found in the core with no screen that uses them. They need no conversion now. Each should gain its label when it
gains a screen.

- **Lens library and gap lenses.** `packages/core/src/lens-library.ts` and `packages/core/src/gap-lenses.ts`
  (`lens_library`, `discover_gap_lenses`). Semantic layer.
- **The accessibility lens.** `packages/core/src/accessibility-lens.ts` (`accessibility_queryable`).
- **The process views.** `packages/core/src/process-views.ts`.
- **How this was found.** By search of what the hosts and the display code use. A module could still reach a screen
  under a name not searched. Confidence: fairly sure.

### What converting involves

- **One table in the core.** Each view type and panel gets an entry: the layers it reads, its band, and whether it
  finds groups itself. It sits beside the list of view types in `packages/core/src/view-types/view-types.ts`. A test fails for a view with no entry.
- **One label, made by one function.** It gives the words for the card, the pane, the tool answer and the shared
  page. The words come from the catalogue, in the person's language.
- **Shown and announced.** The label is in the card's bar and in its spoken name. Today that name gives only the
  graph.
- **Tab words follow D-21.** The label names blocks: Things, Kinds, Lists, Numbers and Questions. "Layers" stays the
  board's word.
- **The six mixed views.** Each needs its parts marked, as above.
- **The views that find categories.** Each needs "grouped by" words now. The list comes later, with the Lists block.
- **No view moves or changes its picture.** The label is added in a fixed place. That keeps principle 8 of the ethos.

### Conversion order

All figures are estimates.

- **1. The table of views and the label function.** No screen changes. Cost: about 3 days. Risk: low.
- **2. The graph card.** One change labels the 15 mark views, the five layouts and the timeline. Cost: about 3 days.
  Risk: low.
- **3. Tool answers and the shared page.** Claude's pane, the MCP answers and the web page. Cost: about 1 week. Risk:
  low. `view_says_layer` names these, and an AI reads them.
- **4. The table and the details panel.** The two most used mixed views. Cost: about 1 week. Risk: medium.
- **5. "Grouped by" on the views that find categories.** Words only, before the Lists block. Cost: about 3 days. Risk: low.
- **6. The board, sketches and pictures.** Cost: about 3 days. Risk: low.
- **7. The overview of a large graph.** After `index_every_layer`. Cost: about 1 to 2 weeks. Risk: medium to high.
- **8. Lists into the grid and the grouping views.** After the Lists block and Part 1's stage A. Cost: about 2 weeks.
  Risk: medium.
- **Why this order.** Steps 1 to 3 meet most of `view_says_layer` for about 2 weeks' work. The costly ones wait for
  the blocks they need.
- **Total.** About 6 to 8 weeks, as an estimate, spread across the SN waves.

## Part 3: is a projection layer appropriate?

### The question

The owner asked whether a projection layer should exist. Here that means a derived, read-only reshaping of the data.
It would sit apart from where the data is stored and from how it is drawn.

### The word is taken, five times

"Projection" already means five things in this repo. A sixth would be read as one of them.

- **A way a view is shown.** Section 68 of the spec calls the view forms projections: `projections_all_on`,
  `projection_fisheye`, `projection_matrix` and eight more. `projection_map` is one of them. In cartography, and in
  Vega-Lite and D3, a map projection turns latitude and longitude into a flat place.
- **The fourth of a view's six parts.** `layout_concept_layers` names "the projection". The code holds it as the
  diagram type, the space and the lens, in `packages/core/src/view-layers.ts`.
- **The flat projection.** A glossary term of the graph spec: one block for each thing. It is
  `packages/graph-spec/src/rules/projection.js`.
- **An audience projection.** How a thing reads for each audience profile, in
  `packages/graph-spec/src/altitude/altitude.js` (`audience_profiles_named`).
- **A part of the sync stack.** `packages/sync/src/projection.ts`, which `wiki/How-sharing-works.md` draws as the
  fourth part. D-21 calls those parts tiers.
- **Outside the repo, three more.** Choosing columns, in relational algebra. A read model built from events. An
  in-memory copy of a graph, in Neo4j.
- **"Lens" has the same trouble.** `packages/core/src/lenses.ts` is the fisheye and its kin. A Lens in the Questions
  block is a saved query. See question 9.
- **Confidence.** Confident. Each was found in the code or the spec.

### How others separate it: databases

- **A view and a materialised view.** A SQL view is a named, saved query, worked out when asked. A materialised view
  stores its rows. PostgreSQL says it is refreshed "upon demand".
  - **Where it sits.** In the database, beside the tables. It is not presentation.
  - **The cost of storing.** A stored view can be stale.
- **Three schemas (ANSI/SPARC, 1975).** Storage, one shared model, and a view for each group of users. The top one is
  the oldest form of this idea. Read from a secondary source.
- **Why read-only.** An update through a view can be ambiguous. That is the classic view-update problem. A read-only
  view avoids it.
- **What it means here.** A lens is a database view already: named, saved, virtual and read-only
  (`lens_is_saved_query`).
- **Confidence.** Confident on PostgreSQL. Fairly sure on the history.

### How others separate it: graphs

- **Neo4j Graph Data Science.** A "graph projection" is an in-memory copy of part of the database, kept by name in a
  catalogue. Algorithms run on it. It is lost on restart.
  - **Where it sits.** Between storage and algorithms, not before drawing.
  - **Not confirmed.** That it is never updated when the data changes. The page read did not say.
- **SQL/PGQ (SQL:2023).** A property graph declared over tables. It is described as like a view, with nothing stored.
  Read from search results only.
- **G-CORE (SIGMOD 2018).** A query language should be composable: "graphs are the input and the output of queries".
  - **Why it matters.** If what a lens gives is itself a graph, every view can take it. This is the strongest support
    found for one shared form.
- **Apache TinkerPop.** A subgraph strategy filters what a traversal can see. It is virtual and read-only, and has no
  saved name. Read from memory of its documents.
- **Confidence.** Confident on Neo4j and G-CORE. Guessing on the rest.

### How others separate it: RDF

- **SPARQL CONSTRUCT.** The W3C says it "returns an RDF graph". A template builds new statements from the ones
  matched. The result is derived, and is stored only if someone stores it.
- **Named graphs.** A way to name and keep graphs in one data set. They name. They do not derive.
- **R2RML and virtual graphs.** A named mapping presents tables as a graph. With Ontop, no statement is stored.
- **SHACL rules.** Rules that infer new statements. Semantic-layers.md already keeps these apart from checks.
- **What it means here.** RDF has the same split: a saved query gives a derived graph, and naming it is separate.
- **Confidence.** Confident on the W3C texts. Fairly sure on Ontop.

### How others separate it: semantic layers

- **Cube views.** Cube calls them "curated compositions of cube members". A view is a named front over cubes. It is
  part of the semantic layer.
- **LookML explores.** The named entry point a user asks. Also part of the semantic layer.
- **dbt saved queries.** A named pick of metrics and dimensions. An export may write it out as a table.
- **The logical and physical split.** Each vendor keeps tables, then a logical model, then what users ask. The third
  is inside the semantic layer in each one checked.
- **What it means here.** Where the industry has this thing, it is not a layer. It is the face of the semantic layer.
- **Confidence.** Confident on Cube. Fairly sure on the others.

### How others separate it: visualisation

This is where the split is clearest.

- **Card, Mackinlay and Shneiderman (1999).** Raw data, then data tables, then visual structures, then views. Three
  steps join them: data transformations, visual mappings and view transformations.
  - **Their names fit ThoughtKnot's.** A fisheye is a view transformation. That is what section 68 calls a
    projection. The reshaping asked about here is a data transformation.
  - **Read from a secondary source.**
- **Chi's data state model (2000).** Data, an "analytical abstraction", a visualisation abstraction, then the view.
  Chi found that techniques "share similar operating steps that can easily be reused".
- **Munzner's nested model (2009).** The second of four levels is the data and operation abstraction. She names
  derived data as a design choice. She warns that a wrong one spoils the levels below it.
- **Vega-Lite.** A view's transform is a list of data steps, such as filter, aggregate and fold. They run first,
  before the encodings.
- **ggplot2.** A layer has data, a mapping, a geom, a stat and a position. A stat "transforms the data, typically by
  summarising it".
- **D3 layouts.** A force simulation updates the nodes. Drawing them is left to the caller.
- **What it means here.** The field names the reshaped data as a stage between two steps. It does not make it a
  subsystem with its own store.
- **Confidence.** Confident on Vega-Lite, ggplot2 and Munzner. Fairly sure on Card and Chi.

### How others separate it: applications

- **CQRS.** Fowler defines it as using "a different model to update information than the model you use to read
  information". Microsoft's guide says a read model builds "DTOs or projections" for the presentation layer.
  - **The warning.** Both name added complexity and stale reads as the cost. Fowler advises caution.
  - **Where staleness comes from.** A read model that is stored apart. One worked out when asked has none.
- **Derived state.** Redux selectors compute what a screen needs from one store, by pure functions, and cache it.
  Read from memory of its documents.
- **What it means here.** ThoughtKnot already has the safe form. The text is the one store, and everything else is
  worked out again (`text_is_the_store`).
- **Confidence.** Confident on Fowler and Microsoft. Fairly sure on Redux.

### Accessibility

The rule says every view can be reached by keyboard. A shared form helps there too.

- **Olli (MIT, 2022).** Turns a chart into a tree a screen reader can walk by keyboard.
- **Zong and others (2022).** Such a structure can be built "from data, encodings, or annotations". A plain table is
  still needed, but is tiresome for large data.
- **W3C guidance on complex images.** Give a long description, with the data as a table.
- **What ThoughtKnot has.** The outline of a drawing, from `textVersion` in `packages/core/src/help.ts`. It is made
  from the drawing, not from each view.
- **An inference, not a finding.** No source argues for one shared form on these grounds. But one form would give
  every view the same outline and the same table. Confidence: guessing.

### What ThoughtKnot does today

~~~mermaid
flowchart LR
  text["Note text<br/>the one store"]
  read["Reading<br/>readNote"]
  drawing["Drawing"]
  shape["GraphShape<br/>things, links, groups"]
  marks["15 mark views"]
  dot["Network, tree, flow,<br/>radial, lanes"]
  table["Table"]
  index["Mesh index rows"]
  overview["Overview of a large graph"]
  space["3D, globe, headset"]
  after["Filters, rules, levels<br/>put on after layout"]

  text --> read --> drawing
  drawing --> shape --> marks
  drawing --> dot
  drawing --> table
  text --> index --> overview
  marks --> space
  dot --> space
  marks --> after
  dot --> after

  classDef shared fill:#e6f4ea,stroke:#2e7d32,color:#1b3d1f
  classDef skips fill:#fff4e0,stroke:#b26a00,color:#3d2a00
  classDef plain fill:#eef1f6,stroke:#4a5a78,color:#1f2a3d
  class shape,marks shared
  class dot,table,index,overview,after skips
  class text,read,drawing,space plain
~~~

- **Green.** The views that read the one shared form.
- **Amber.** The views and steps that skip it.
- **Grey-blue.** The rest.

#### What the picture shows

- **A shared form exists, half used.** `GraphShape` is a pure, read-only, derived form. The mark views read it.
- **A lens gives names, not a graph.** `lensFinds` in `packages/core/src/presentation.ts` returns a list of names.
  Each caller builds what it needs from that.
- **Filters, rules and levels are put on after layout.** So "what is shown" is decided in several places.
- **Grouping is decided in four places.** The View menu, the grid, the block order and the level clouds each work
  out groups.
- **So the gap is not a missing layer.** The parts exist. They do not meet at one named point.

### The six parts of a view, by band

Section 68 already splits a view into six parts (`layout_concept_layers`). This maps each to a layer or a band.

- **The data's dimensions.** What things are ordered and grouped by. Proposed home: the semantic layer, as part of
  what a lens gives.
- **The filters.** What is kept. Proposed home: the semantic layer. `style_block_split` already moves a saved filter
  to Questions.
- **The layout strategy and its variables.** Layout.
- **The projection.** The diagram type goes to Screen or Layout, by D-29. The space and the fisheye go to Layout.
- **The conditional formatting.** Looks.
- **The painter.** A choice of the host. It is not a band, and the person seldom sees it.
- **What this shows.** The first two parts are data steps. They are the "projection" the owner asked about. Section
  68 has them, under other names, inside the style graph.

### Options

All figures are estimates.

#### Option a: no new layer, and call lenses the projection

Say in the spec that a lens is the derived, read-only reshaping. Change no code.

- **Pros.** No cost. True for filtering, as a lens is a saved view in the database sense.
- **Cons.** A lens gives names today, not a reshaped graph. Grouping, order and totals stay scattered. It adds a
  sixth meaning to "projection", and a third to "lens".
- **Estimates.** Cost: about 1 day. Risk: low now, and the muddle stays. Time: now.

#### Option b: a projection band in presentation

Add a fifth band between Screen and Layout, to hold grouping, order and filters for each view.

- **Pros.** Matches section 68, which keeps dimensions and filters in the style graph. Small change to the spec.
- **Cons.** It puts data steps in presentation. Then a table, an AI and a picture could each get a different answer
  to one question. That breaks "governed". It also breaks the rule that nothing reads presentation.
- **Estimates.** Cost: about 2 to 3 weeks. Risk: medium to high. Time: with SL3.

#### Option c: a sixth layer

Add a layer between the semantic layer and presentation, with its own block and tab.

- **Pros.** The cleanest picture. It matches Card's data tables and Chi's analytical abstraction as a stage.
- **Cons.** A tenth block and another tab, against principle 8 of the ethos. No product checked makes it a layer.
  A lens and this layer would each filter. The owner would decide where every line goes, twice.
- **Estimates.** Cost: about 4 to 6 weeks. Risk: high. Time: after SL2b.

#### Option d: one named seam, no new layer (recommended)

The research turned this up. Keep five layers and four bands. Name what the semantic layer hands to presentation,
give it one form, and make every view read it.

- **What it is.** A lens, a question, a named view or "the whole graph" each give a **found graph**. It holds things,
  links, groups, their order and any totals asked for.
- **What it records.** The lens that gave it and the layers it read. So the label of `view_says_layer` is worked out,
  not typed for each view.
- **What it is in code.** `GraphShape`, grown a little. It is a type and a function, not a block. Nothing is stored.
- **Where grouping goes.** Into the Lens words that exist: `by`, `sort` and `limit` (`lens_questions_words`).
- **What a view may still do.** Place, bend and paint. A view never filters or groups by itself.
- **Pros.** One answer for the eye, the table, the outline and an AI. Views become simpler. The label comes for
  free. No new word on screen, and no new block. Nothing can go stale.
- **Cons.** Every view that skips the shared form must be moved onto it. The overview of a large graph is hard, as it
  reads the index. Some grouping is by layout, such as clusters from links, and must be given a home.
- **Estimates.** Cost: about 1 day for the words. Then 1 to 2 weeks for the form and the label. Then 3 to 5 weeks to move
  the views. Risk: medium. Time: the words now, and the rest with Part 2's steps.

### Recommendation

**Option d.** Confidence: fairly sure.

- **Why not a layer.** A layer here is something a person writes, in a block. The found graph is never written. It
  is worked out. Card and Chi name it as a stage, and Cube and Looker keep it inside the semantic layer.
- **Why not a band.** It is data, and must be the same for every reader. Presentation may differ for each view.
- **Why more than option a.** Naming a lens "the projection" leaves the real gap. That gap is the views that skip
  the shared form.
- **What settles it for certain.** Moving two hard views first: the table and the overview. If both fit the form, it
  holds. If the overview cannot, the form needs a paged kind, and the estimate grows.
- **What it changes in the design.** One glossary sentence and one rule. See question 7.

### A name

The step needs a word, and the thing it makes needs a word. Neither should be "projection".

- **Recommended: found graph.** The code already says a lens "finds" (`lensFinds`). Semantic-layers.md already says
  "found levels" for what code works out. So "found" means worked out, not written.
- **"View" is taken.** A named query block, a screen, and a SQL view.
- **"Shape" is taken.** Semantic-layers.md keeps it for a SHACL shape and the `shape:` look. The type name
  `GraphShape` is code, and can stay.
- **"Derived graph" is close.** It is the plain meaning, and G-CORE's. But "derived" already marks connector-made
  things (`connector_derived_kept_apart`).
- **"Read model" and "data table".** Each is honest to its source. The first is jargon. The second reads as the
  table view.
- **"Facet", "slice" and "extract".** Each is used already: facet totals, a spec slice, and a repo extract.
- **For section 68.** Keep "projection" there, for how a view is shown. `projection_map` keeps its name. The glossary
  should say that this is the only meaning on screen.
- **Confidence.** Guessing. A name is the owner's taste. See question 8.

## Not done, and assumed

- **Nothing built.** No code, rule or wave is changed by this file.
- **No rule is proved.** The nearest rule is `view_says_layer`. This file discusses it and proves nothing.
- **Estimates are estimates.** They come from the sizes of like work in `requirements/workstreams.json`.
- **The inventory is by search.** A screen reached only by a name not searched could be missing.
- **Keyboard reach was checked for the shared path only.** Not for each of the 15 mark views.
- **Papers read as abstracts are marked.** Their numbers are not given.
- **Not researched.** VocBench, PoolParty, Text2Onto, OntoLearn, SHACLGEN, OntoChat, Omni, Hex and Looker Modeler.
- **Dates.** Some sources are dated 2026. They were read on 1 Dec 2026 and are cited as found.
- **Assumed.** That the Lists and Numbers blocks land before any proposer, and that Ossie stays parked.

## Sources

Read on 1 Dec 2026. A source marked "summary" was read as a summary or an abstract. One marked "memory" was not read
this time, and is given so it can be checked.

### Taxonomy

- [Hearst, Automatic Acquisition of Hyponyms from Large Text Corpora (1992)](https://aclanthology.org/C92-2082/)
- [SemEval-2015 Task 17, TExEval](https://aclanthology.org/S15-2151/)
- [SemEval-2016 Task 13, TExEval-2](https://aclanthology.org/S16-1168/)
- [TAXI at SemEval-2016](https://aclanthology.org/S16-1206/)
- [TaxoGen (KDD 2018)](https://arxiv.org/pdf/1812.09551) and [its repo](https://github.com/franticnerd/taxogen)
- [HiExpan (KDD 2018)](https://arxiv.org/pdf/1910.08194) and [its repo](https://github.com/mickeystroller/HiExpan)
- [CoRel (KDD 2020)](https://arxiv.org/abs/2010.06714)
- [TaxoExpan (WWW 2020)](https://arxiv.org/abs/2001.09522)
- [STEAM (KDD 2020)](https://arxiv.org/abs/2006.10217)
- [TMN, a triplet matching network for taxonomy completion](https://arxiv.org/pdf/2101.01896)
- [TaxoEnrich (WWW 2022)](https://arxiv.org/abs/2202.04887)
- [TaxoInstruct](https://arxiv.org/abs/2402.13405) and [its repo](https://github.com/yanzhen4/TaxoInstruct)
- [Chain-of-Layer (CIKM 2024)](https://arxiv.org/abs/2402.07386)
- [Prompting or Fine-tuning? (2023)](https://arxiv.org/abs/2309.01715)
- [TnT-LLM (KDD 2024)](https://arxiv.org/abs/2403.12173)
- [TaxoAdapt (ACL 2025)](https://aclanthology.org/2025.acl-long.1442/) and
  [its repo](https://github.com/pkargupta/taxoadapt), summary
- [TaxoGlimpse (VLDB 2024)](https://arxiv.org/abs/2406.11131) and [its repo](https://github.com/ysunbp/TaxoGlimpse)
- [BoostTaxo](https://arxiv.org/abs/2605.12520), summary
- [SPARROW](https://arxiv.org/abs/2609.07307), summary
- [TIGA](https://arxiv.org/abs/2611.13966), summary

### SKOS, alignment and resolution

- [SKOS Reference, W3C Recommendation, 18 Aug 2009](https://www.w3.org/TR/skos-reference/)
- [Skosify](https://github.com/NatLibFi/Skosify)
- [qSKOS](https://github.com/cmader/qSKOS)
- [Skosmos](https://github.com/NatLibFi/Skosmos)
- [Annif](https://github.com/NatLibFi/Annif)
- [SSSOM](https://github.com/mapping-commons/sssom)
- [OAEI 2024 results](https://oaei.ontologymatching.org/2024/results) and
  [its overview](https://ceur-ws.org/Vol-3897/oaei2024_paper0.pdf)
- [LogMap](https://github.com/ernestojimenezruiz/logmap-matcher)
- [AgreementMakerLight](https://github.com/AgreementMakerLight/AML-Project)
- [BERTMap (AAAI 2022)](https://arxiv.org/abs/2112.02682) and [DeepOnto](https://github.com/KRR-Oxford/DeepOnto)
- [OLaLa (K-CAP 2023)](https://arxiv.org/abs/2311.03837), summary
- [LLMs4OM (2024)](https://arxiv.org/abs/2404.10317) and [OntoAligner](https://github.com/sciknoworg/OntoAligner)
- [MILA (2025)](https://arxiv.org/abs/2501.11441)
- [Agent-OM (VLDB 2024)](https://arxiv.org/abs/2312.00326)
- [Reconciliation Service API, W3C Community Group report](https://w3.org/community/reports/reconciliation/CG-FINAL-specs-0.2-20230410)
- [Splink](https://github.com/moj-analytical-services/splink)
- [Zingg](https://github.com/zinggAI/zingg)
- [dedupe](https://github.com/dedupeio/dedupe)
- [Ditto (VLDB 2021)](https://arxiv.org/abs/2004.00584) and [its repo](https://github.com/megagonlabs/ditto)
- [DeepMatcher](https://github.com/anhaidgroup/deepmatcher)
- [Peeters and Bizer, Entity Matching using Large Language Models](https://arxiv.org/abs/2310.11244)
- [Jellyfish (EMNLP 2024)](https://arxiv.org/abs/2312.01678), summary
- [ArcheType (VLDB 2024)](https://arxiv.org/abs/2310.18208) and [its repo](https://github.com/penfever/ArcheType)
- [ReFinED (NAACL 2022)](https://aclanthology.org/2022.naacl-industry.24) and
  [its repo](https://github.com/alexa/ReFinED)

### Ontology learning

- [Buitelaar, Cimiano and Magnini, Ontology Learning from Text (2005)](https://www.iospress.com/node15242/books/ontology-learning-from-text-methods-evaluation-and-applications),
  summary
- [Asim and others, A survey of ontology learning techniques and applications (2018)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6173224)
- [LLM-empowered knowledge graph construction: a survey (2025)](https://arxiv.org/abs/2510.20345v1), summary
- [Large Language Models for Ontology Engineering: a systematic review](https://semantic-web-journal.net/node/4001),
  summary
- [A Short Review for Ontology Learning: Stride to LLMs (2024)](https://arxiv.org/html/2404.14991v2), summary
- [LLMs4OL (ISWC 2023)](https://arxiv.org/abs/2307.16648)
- [LLMs4OL 2024 challenge overview](https://arxiv.org/abs/2409.10146), summary
- [LLMs4OL 2025 challenge overview](https://www.tib-op.org/ojs/index.php/ocp/article/view/2913), summary
- [OntoLearner](https://github.com/sciknoworg/OntoLearner)
- [Text2KGBench (ISWC 2023)](https://arxiv.org/abs/2308.02357)
- [OLLM (NeurIPS 2024)](https://arxiv.org/abs/2410.23584)
- [NeOn-GPT (ESWC 2024)](https://eprints.soton.ac.uk/511839/) and
  [LLMs4Life](https://arxiv.org/html/2412.02035v1), summary
- [Ontogenia, Ontology Generation using Large Language Models (2025)](https://arxiv.org/abs/2503.05388v1), summary
- [DRAGON-AI (Journal of Biomedical Semantics, 2024)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11484368/)
- [OntoGPT and SPIRES (Bioinformatics, 2024)](https://pmc.ncbi.nlm.nih.gov/articles/PMC10924283)
- [A benchmark of human decisions on proposed ontology updates (CEUR Vol-4316)](https://ceur-ws.org/Vol-4316/pd-short-8.pdf),
  summary
- [EDC: Extract, Define, Canonicalize (EMNLP 2024)](https://arxiv.org/abs/2404.03868), summary
- [GraphRAG prompt tuning](https://microsoft.github.io/graphrag/prompt_tuning/auto_prompt_tuning)
- [KGGen (2025)](https://arxiv.org/abs/2502.09956) and [its repo](https://github.com/stair-lab/kg-gen)
- [AutoSchemaKG (2025)](https://arxiv.org/abs/2505.23628), summary
- [LangChain LLMGraphTransformer](https://reference.langchain.com/python/langchain-neo4j/graph_transformers/llm/LLMGraphTransformer)
- [Neo4j LLM Knowledge Graph Builder](https://github.com/neo4j-labs/llm-graph-builder)

### Shapes and schemas from data

- [QSE (VLDB 2023), the paper's page](https://vldb.org/pvldb/volumes/16/paper/Extraction%20of%20Validating%20Shapes%20from%20very%20large%20Knowledge%20Graphs)
  and [its repo](https://github.com/dkw-aau/qse)
- [SHACTOR (SIGMOD 2023 demo)](https://relweb.cs.aau.dk/qse/files/shactor-demo-sigmod.pdf), summary
- [sheXer](https://github.com/DaniFdezAlvarez/shexer)
- [Astrea (ESWC 2020)](https://preprints.2020.eswc-conferences.org/121230450.pdf)
- [SHACLearner (Semantic Web Journal)](https://semantic-web-journal.net/system/files/swj3063.pdf), summary
- [SHACL and ShEx in the Wild (2022)](https://relweb.cs.aau.dk/validatingshapes/)
- [Language models generating ShEx for large knowledge graphs (2025)](https://arxiv.org/html/2506.04512v2), summary
- [SHACL, W3C Recommendation, 2017](https://www.w3.org/TR/shacl/), memory
- [SHACL 1.2 Core, working draft](https://www.w3.org/TR/shacl12-core/)
- [Common Foundations for SHACL, ShEx and PG-Schema (WWW 2025)](https://arxiv.org/abs/2502.01295)
- [PG-Schema (SIGMOD 2023)](https://arxiv.org/abs/2211.10962)
- [Schema Inference for Property Graphs (EDBT 2021)](https://dblp.uni-trier.de/rec/conf/edbt/LbathBH21.html), summary
- [GMMSchema (EDBT 2022)](https://hal.archives-ouvertes.fr/hal-03692293v1), summary
- [PG-HIVE (2025)](https://arxiv.org/abs/2512.01092) and [its repo](https://github.com/sophisid/PG-HIVE), summary
- [Neo4j apoc.meta.schema](https://neo4j.com/docs/apoc/current/overview/apoc.meta/apoc.meta.schema)
- [Baazizi and others, Parametric schema inference for massive JSON datasets (2019)](https://link.springer.com/content/pdf/10.1007/s00778-018-0532-7.pdf),
  summary

### Semantic models and layers

- [dbt semantic models](https://docs.getdbt.com/docs/build/semantic-models)
- [MetricFlow licence](https://github.com/dbt-labs/metricflow/blob/main/LICENSE) and
  [dbt's announcement](https://www.getdbt.com/blog/dbt-labs-affirms-commitment-to-open-semantic-interchange-by-open-sourcing-metricflow)
- [dbt Copilot](https://docs.getdbt.com/docs/cloud/studio-ide/develop-copilot)
- [dbt saved queries](https://docs.getdbt.com/docs/build/saved-queries)
- [Cube data model overview](https://docs.cube.dev/docs/data-modeling/overview) and
  [Cube views](https://docs.cube.dev/reference/data-modeling/view)
- [Cube on AI data modelling](https://cube.dev/articles/ai-data-modeling)
- [What is LookML](https://docs.cloud.google.com/looker/docs/what-is-lookml)
- [Gemini in Looker](https://docs.cloud.google.com/looker/docs/2608/gemini-overview-looker)
- [AtScale SML](https://github.com/semanticdatalayer/sml)
- [Malloy](https://github.com/malloydata/malloy)
- [Apache Ossie](https://github.com/apache/ossie) and
  [its move to the Apache Incubator](https://ossie.apache.org/updates/ossie-enters-apache-incubator/)
- [The Open Semantic Interchange launch, 23 Sep 2025](https://www.businesswire.com/news/home/20250923902448/en/Snowflake-Salesforce-dbt-Labs-and-More-Revolutionize-Data-Readiness-for-AI-with-Open-Semantic-Interchange-Initiative)
- [Snowflake semantic views](https://docs.snowflake.com/en/user-guide/views-semantic/overview)
- [Snowflake semantic model generator](https://github.com/Snowflake-Labs/semantic-model-generator)
- [Databricks metric views](https://docs.databricks.com/aws/en/metric-views/)
- [TMDL overview](https://learn.microsoft.com/analysis-services/tmdl/tmdl-overview)
- [Rill metrics views](https://docs.rilldata.com/reference/project-files/metrics-view)
- [Sequeda, Allemang and Jacob (2023)](https://arxiv.org/abs/2311.07509)
- [dbt Labs, semantic layer against text to SQL, 7 Apr 2026](https://docs.getdbt.com/blog/semantic-layer-vs-text-to-sql-2026)
- [Rumiantsau and Fokeev, a paired benchmark (2026)](https://arxiv.org/abs/2604.25149)
- [AtScale on BIRD-Interact, 28 Oct 2026](https://www.atscale.com/blog/semantic-layer-text-to-sql-accuracy/)
- [Show Me (2007)](https://www.tableau.com/research/publications/show-me-automatic-presentation-visual-analysis)
- [CompassQL](https://idl.uw.edu/papers/compassql) and [Draco](https://arxiv.org/pdf/1807.06641.pdf)
- [QuickInsights (SIGMOD 2019)](https://microsoft.com/en-us/research/?p=588988)
- [LIDA (ACL 2023)](https://aclanthology.org/2023.acl-demo.11)

### Projections and views

- [PostgreSQL, CREATE MATERIALIZED VIEW](https://www.postgresql.org/docs/current/sql-creatematerializedview.html)
- [PostgreSQL, CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html), memory
- [The three-schema approach](https://en.wikipedia.org/wiki/Three-schema_approach), memory
- [Neo4j Graph Data Science, projecting graphs](https://neo4j.com/docs/graph-data-science/current/management-ops/graph-creation/graph-project/)
  and [the graph catalogue](https://neo4j.com/docs/graph-data-science/current/management-ops/)
- [PostgreSQL, CREATE PROPERTY GRAPH](https://www.postgresql.org/docs/19/sql-create-property-graph.html), summary
- [G-CORE (SIGMOD 2018)](https://arxiv.org/pdf/1712.01550)
- [Apache TinkerPop reference](https://tinkerpop.apache.org/docs/current/reference/), memory
- [SPARQL 1.1, CONSTRUCT](https://www.w3.org/TR/sparql11-query/#construct)
- [RDF 1.2 Concepts](https://www.w3.org/TR/rdf12-concepts/)
- [R2RML](https://www.w3.org/TR/r2rml/)
- [Ontop](https://ontop-vkg.org/), memory
- [SHACL Advanced Features](https://www.w3.org/TR/shacl-af/), memory
- [The information visualisation reference model](https://en.wikipedia.org/wiki/Information_visualization_reference_model),
  summary
- [Chi, the Data State Reference Model (2000)](https://research.google/pubs/a-taxonomy-of-visualization-techniques-using-the-data-state-reference-model/),
  summary
- [Munzner, A Nested Model for Visualization Design and Validation (2009)](https://webspace.science.uu.nl/~telea001/uploads/VACourse/Munzner09.pdf),
  summary
- [Vega-Lite, transform](https://vega.github.io/vega-lite/docs/transform.html) and
  [Vega-Lite, projection](https://vega.github.io/vega-lite/docs/projection.html)
- [ggplot2, layers](https://ggplot2-book.org/layers.html)
- [D3, d3-force](https://d3js.org/d3-force)
- [Fowler, CQRS](https://martinfowler.com/bliki/CQRS.html)
- [Microsoft, the CQRS pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/cqrs)
- [Redux, deriving data with selectors](https://redux.js.org/usage/deriving-data-selectors), memory
- [Olli (MIT, 2022)](https://vis.csail.mit.edu/pubs/olli/)
- [Zong and others, Rich Screen Reader Experiences for Accessible Data Visualization (2022)](https://vis.csail.mit.edu/pubs/rich-screen-reader-vis-experiences/)
- [W3C, complex images](https://www.w3.org/WAI/tutorials/images/complex/)

## Questions for the owner

Each has a recommended answer. The owner took all twelve on 1 Dec 2026: see the next section.

1. **Which first build for Part 1?** Recommended: option 1 by code, stages A to C, then stage D. Fairly sure.
2. **May code make a proposal with no AI, on the same card?** Recommended: yes, marked as made by code. Confident.
3. **Should the proposer wait for the Lists and Numbers blocks?** Recommended: yes. Without them it has nowhere to
   write. Confident.
4. **Should accept, edit and reject be counted on the device?** Recommended: yes, on the device only and never sent.
   Fairly sure.
5. **Are the 15 mark views screens or layouts?** Recommended: matrix, treemap, grid, plan, centroid and density are
   screens. The other nine are layouts. Guessing, as D-29 did not cover them.
6. **Which conversion order for Part 2?** Recommended: the eight steps given, with steps 1 to 3 now. Fairly sure.
7. **Projection layer: which option?** Recommended: option d. One named seam, no new layer and no new band. Fairly
   sure.
8. **What is the seam called?** Recommended: found graph. Guessing.
9. **Should "lens" keep two meanings?** Recommended: no. Keep "lens" for a saved question, and call the fisheye and
   its kin "bends". A rename wave, as B8 was. Guessing.
10. **Should section 68's "projection" stay?** Recommended: yes, for how a view is shown, with a glossary line. The
    flat projection and the sync tier keep their names in code. Fairly sure.
11. **Should a view be barred from filtering or grouping by itself?** Recommended: yes, as a rule, once the found
    graph exists. Fairly sure.
12. **Should matching to outside vocabularies be planned now?** Recommended: no. Wait for `use_line` and a first
    shipped library. Fairly sure.

## Decided by the owner on 1 Dec 2026

Roger, 1 Dec 2026: "Go with all of your recommendations on the semantic layers next." So each question above takes
its recommended answer.

- **1. First build for Part 1.** Option 1, by code: stages A to C, then stage D.
- **2. Code on the proposal card.** Yes. A proposal made by code is marked as made by code.
- **3. Wait for the blocks.** Yes. The proposer is built after the Lists and Numbers blocks exist.
- **4. Counting accept, edit and reject.** Yes, on the device only. The counts are never sent.
- **5. The 15 mark views.** Matrix, treemap, grid, plan, centroid and density are screens. The other nine are
  layouts.
- **6. Part 2's order.** The eight steps as given. Steps 1 to 3 start now.
- **7. Projection layer.** Option d. One named seam, with no new layer and no new band.
- **8. The seam's name.** Found graph.
- **9. "Lens".** Kept for a saved question. The fisheye and its kin become "bends", in a rename wave like B8's.
- **10. Section 68's "projection".** Kept, for how a view is shown, with a glossary line. The flat projection and the
  sync tier keep their names in code.
- **11. A view filtering by itself.** Barred, as a rule, once the found graph exists.
- **12. Outside vocabularies.** Not planned now. They wait for `use_line` and a first shipped library.
