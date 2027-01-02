# Semantic Search Evaluation Dataset (Pre-registered)

> **Disclosure:** All posts, search queries, and graded relevance labels in this directory were written by **Gemini Helium** and have **not been human-reviewed**. Treat scores as directional regression/comparison evidence, not ground-truth user satisfaction metrics.

## Structure

- `corpus.json`: 160 short social-network posts (≤ 300 chars each) spanning 20 topics (databases, web engineering, DevOps, security, cooking, coffee, fitness, outdoors, sleep/health, pets, music, gardening, personal finance, remote work, home networking, photography, woodworking, books/films, career/interviews, and travel). Posts include natural phrasing, hashtags, identifiers, and hard distractors sharing vocabulary across topics.
- `queries.json`: 80 search queries split 50/50 into `dev` (40) and `test` (40), stratified by type:
  - `paraphrase` (14 dev, 14 test): meaning matches target posts with minimal or no shared keywords.
  - `exact` (10 dev, 10 test): exact words, error codes, product names, or technical terms.
  - `typo` (8 dev, 8 test): common misspellings, dropped letters, and transpositions.
  - `hashtag` (8 dev, 8 test): `#tag` searches that should favor exact hashtag matches.

## Relevance scale

- `2`: directly answers / matches the query (primary match).
- `1`: clearly relevant secondary match (partial or closely related).
- Unlisted posts are treated as `0` (not relevant).

## Protocol

1. Commit `corpus.json`, `queries.json`, and this README **before** running either baseline lexical search or hybrid semantic search.
2. Tune parameters (if any) on the `dev` split only.
3. Evaluate the `test` split once after parameters are frozen, reporting `recall@10` and `nDCG@10` with bootstrap 95% confidence intervals, broken down by query type, including cases where hybrid search performs worse than lexical search.
