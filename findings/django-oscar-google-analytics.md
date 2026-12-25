# django-oscar: the Google Analytics option has no consent step

Not sent to anyone. Whether to send it is the owner's decision.

**Version:** django-oscar 4.2.1, unmodified source, sandbox shop. **Setting used:** `OSCAR_GOOGLE_ANALYTICS_ID`.

## What was seen
With that one documented setting, the shop loads Google's tag on every page and sends `page_view` before the visitor has been
asked anything. After an order it also sends `purchase` with the order number and its contents. For a signed-in customer the tag is
given `user_id`, the customer's database id. The recorded requests are in the report that `node scripts/outside.mjs` writes to
`.run/outside/django-oscar/report.html`; the counts are in `results/outside.json`.

## Where
- `src/oscar/templates/oscar/base.html`, block `tracking`, includes `partials/google_analytics.html` without a condition.
- `src/oscar/templates/oscar/partials/google_analytics.html` sets `user_id` for signed-in users.
- `src/oscar/templates/oscar/checkout/thank_you.html` adds the `purchase` event.

## How serious
This is a default, not a hidden defect. The setting does what its name says, and it is empty unless a shop sets it. A shop can
override the `tracking` block today. But its documentation (`docs/source/ref/settings.rst`) does not mention consent, so a shop that
only sets the id will track people before any choice.

## Possible change
Document the need for a consent step beside the setting, or read an optional template flag (for example
`{% if google_analytics_id and analytics_allowed|default:True %}`) so that a consent app can switch the tag off without copying templates.

## Limits of this observation
Google's script was replaced by a local stand-in written for this project. It turns the page's `gtag()` calls into requests; the
real script may send more, fewer or different events. The page's own calls are Oscar's.
