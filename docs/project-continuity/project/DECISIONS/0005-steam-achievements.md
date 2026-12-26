# 0005. Steam achievement refresh

Date: 2026-12-26

Status: Accepted

## Context

Steam supplies achievement counts through a separate request for each game. Private profiles, missing data or partial responses could erase useful CSV progress or an earlier reading.

## Decision

After a successful Steam library import or refresh, check up to 12 games per account. Skip previews. Prioritize current games and changed activity, then favor played titles for background checks. Allow one batch per account every five minutes, with at most three requests at once and six seconds shared across the batch.

Keep Steam counts by account and app, separate from the CSV fields. Track the latest attempt and the latest success independently. Preserve earlier counts when a request fails, returns no usable evidence or reports fewer total or unlocked achievements. A verified zero unlocked is valid.

## Consequences

Apply migration 0009 before deployment. Large libraries fill in over multiple syncs. A legitimate reset can leave an earlier count visible with an incomplete result. Progress is informational and never changes status, rotation membership or queue order.
