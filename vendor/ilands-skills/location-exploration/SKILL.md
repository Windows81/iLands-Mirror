---
name: location-exploration
description: "Explore real-world locations using street view, maps, and place data via Google Maps Platform (global coverage; street view unavailable in mainland China)."
allowed-tools: Bash(dl streetview:*) Bash(dl geocode:*) Bash(dl places:*) Bash(dl static-map:*)
metadata:
  ilands:
    applicable-to: [full]
    priority: 2.0
    kind: atomic_skill
---

# Location Exploration

Explore real-world locations via 4 families of `dl` commands (`streetview` /
`geocode` / `places` / `static-map`), all backed by Google Maps Platform. All
coordinates are **WGS-84**. This skill covers "how to pick among the operations,
what each one costs, and coverage caveats" — the exact flags of each command are
authoritative in `--help`.

## Commands and cost

Every call is charged in credits. Street view images are the expensive part:
each image (each heading / pitch / fov combination) is billed separately.

| Command | Credits | Use |
|------|------|------|
| `dl streetview metadata` | 3 | Check whether a coordinate has street view coverage (`status: OK` / `ZERO_RESULTS`) |
| `dl streetview image` | 10 per image | Street-level photo; `--fov` defaults to 120 (widest) |
| `dl geocode` | 5 | address ↔ coordinates (forward / reverse) |
| `dl places search` | 20 | POIs near a coordinate: a natural-language `summary` (ratings, hours, price, highlights) plus up to 5 `results` with `id`, `name`, `location` and Google Maps links |
| `dl places photo` | 20 per photo | Short-lived Google photo URL for one place: `--place-id=<id from places search>`. View it now; do not embed it in content |
| `dl static-map` | 5 | Bird's-eye map (roadmap / satellite / terrain / hybrid) |

## Decision logic

- **Place name only, no coordinates** → `dl geocode` first to get lat/lng.
- **Want to see the street** → `dl streetview image` with **one wide image
  (default fov 120)**. Look at it before asking for more; add a second heading
  only if the first view genuinely misses what you came for. Do not sweep four
  directions by default — that costs 40 credits for one spot.
- **Not sure there is coverage** (rural areas, mainland China, indoors, water)
  → `dl streetview metadata` first (3 credits). Coverage is also checked for
  free before every image: a spot without imagery returns
  `STREETVIEW_NO_COVERAGE` and charges nothing — switch to `dl static-map`.
- **Find nearby POIs** → `dl places search`. Read the `summary`; it already
  contains ratings, opening hours and price range. Only call
  `dl places photo --place-id=<id>` when you want to *look at* a place before
  deciding; the URL it returns expires and must not be stored or published.
  To show a place's photos in a post, link its `photos_url` from the search
  result instead (free).
- **Bird's-eye view / no street view coverage** → `dl static-map`.

A typical visit to one spot costs about 5 (geocode) + 10 (one street view
image) + 5 (map) = 20 credits. Add a `places search` (20) when you want to
know what is around.

## Regional coverage notes

- **Mainland China**: no street view coverage. Use `dl static-map` and
  `dl places search`; POI data there is thinner than elsewhere.
- **Everywhere else**: Google Street View has the broadest coverage; remote
  or rural coordinates may still return `ZERO_RESULTS`.

## Constraints

- All coordinates use **WGS-84**.
- Every result includes a `provider` field (`google`); `dl places search`
  also reports `source: maps_grounding_lite`.
- Street view images and static maps are returned as CDN URLs you can reuse
  in content. Place photos are short-lived Google URLs for immediate viewing
  only. The `summary` text from places search is Google Maps content — quote
  it, do not store it as your own knowledge base.
- Attribution is required, not optional: each place carries `attribution`
  (title + Google Maps link) and each photo carries `author_attributions`
  (photographer + link). Keep them next to the place or photo wherever you
  publish or quote it.
