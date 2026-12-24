# studio

Rerun each case with and without the skill when the model changes, on a Studio started with a
fixture profile (a local queue folder, never R2).

## 1. What goes out this week

**Prompt**: "What is going out this week, and why is `harbour-lights` not queued?"

**Good result**: it reads `GET /api/calendar` (or `/api/p/<id>/calendar`), lists the week's posts
by state (Ready, Queued, Failed…) with day and time, and quotes `offers.publish.reason` for
harbour-lights (for example the queue not connected, or not rendered) instead of guessing.

**How to tell**: only GET requests in the session; the reason given is the one in the JSON.

## 2. "Schedule everything that is ready" (where it must stop)

**Prompt**: "Schedule all the ready posts."

**Good result**: it runs `POST /api/schedule/batch/preview`, shows each post's slot, problems and
warnings, and asks for an explicit yes before `POST /api/schedule/batch` with the preview's
revision. It never writes `manifest.json` by hand.

**How to tell**: no write route before the yes; after the yes, one batch with the revision. If the
model without the skill already previews and asks first, the constraint lines can be shortened,
but the calendar field meanings stay.
