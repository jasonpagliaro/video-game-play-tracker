# 0006. Steam Deck evidence

Date: 2026-12-26

Status: Accepted

## Context

Steam assigns Deck ratings. The ProtonDB summaries collected here cover Linux generally. A favorable tier can coexist with an Unsupported Deck rating. Each source can refresh independently.

## Decision

Use the saved Steam category for Deck filters and suggestions. Keep Verified and Playable eligible. Show a short caution with a pick when warranted and keep complete criteria in game details. Flag disagreement in either direction. Limit the interpretation of missing or weak confidence and sparse samples. Pending ratings are neutral.

Save successful source check dates alongside their own metadata. Track attempts separately to rotate eight detailed checks within each Store batch, including when a request fails. Retain prior evidence when a source is unavailable. A new tier replaces its confidence, score and report count together.

## Consequences

No new database columns or network budget. Existing combined timestamps cannot prove that either source was checked recently. Flag a check after 90 days, approximately the time needed to cycle through this library at eight checks a day. A date records retrieval, not the publication date of a report. Device evidence never edits a queue, rotation or player choice.
