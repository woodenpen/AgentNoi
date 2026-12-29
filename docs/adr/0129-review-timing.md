# 0129. Offer a local review time preference

Status: Accepted in AgentNoi

## Decision

The calendar keeps each flexible review's earliest requested time. Recompute free slots when a relevant schedule changes. Place flexible reviews in deadline order, leaving the owner's fixed appointments untouched. If no slot is free, keep the intent and check for space on the next calendar change.

Only a desktop edit moving a future review to a different future time counts as timing feedback. Keep the latest move per plan for up to eight distinct plans over 30 days. A proposed local hour needs at least three supporting plans across at least two target dates and at least 80% of eligible moves. These are local design choices. They are not a measure of model quality.

The desktop shows the dates and times behind the suggestion. No inferred preference changes a schedule before the owner accepts it. The owner may also set an hour directly, ignore the evidence, disable collection or clear the preference. Decisions use a version check and start a new evidence window. Turning suggestions off clears the observations and keeps a confirmed hour. Only the local planner reads these signals.

A preferred hour can delay a flexible review by at most two hours relative to its first valid slot, on the same local date and leaving at least 30 minutes before the deadline. Fallback is the first available slot. Creation, fixed reminders, explicit pins, evidence gates and the owner's quiet hours retain their original meaning.

## Prior art

[Reclaim's scheduling model](https://help.reclaim.ai/en/articles/6207587-how-reclaim-manages-your-schedule-automatically) illustrates flexible work moving around commitments. [Always-On Personal Intelligence](https://always-on-intelligence.github.io/) motivates retaining user preferences across interactions. [MemPABench](https://arxiv.org/abs/2610.30485) highlights evaluating actual behavior when preferences change.

## Consequences

No model, profile export or new service is needed for a suggestion. Only numeric times, a local hour and date, a sequence number and an internal plan reference are stored for each move. No goal text or reaction history is supplied to a model for timing inference. The preference is per local profile.
