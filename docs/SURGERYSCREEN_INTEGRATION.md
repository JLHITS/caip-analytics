# SurgeryScreen integration

[SurgeryScreen](https://surgery-screen.vercel.app) waiting-room displays can show
a "Practice data" slide: a few plain-English figures from the latest national
data (appointments, missed appointments, call-backs, online requests, the
practice team). caip.app provides those figures as one small JSON file per
practice, built at deploy time.

## Choosing practices

Only practices you enable get a file. Set this environment variable in Vercel
(Production), then redeploy:

```
SURGERYSCREEN_PRACTICES=C82040, C84086, U12563
```

- ODS practice codes (`C82040`) and/or PCN codes (`U12563` — enables every
  practice in that PCN), separated by commas or spaces.
- Takes effect on the next deploy. Monthly data releases redeploy anyway, so
  the files always carry the latest month.
- Codes not found in the data, or not valid codes, are listed in the index file
  and the build log. They never fail the build.

Why an environment variable rather than an admin page: the files are made at
build time, so the list has to be known when Vercel builds — an admin page would
still need a redeploy (plus Firestore access during the build) to take effect.

## Output

Built by `scripts/build-surgeryscreen-summaries.js` (run as part of
`npm run build`; locally: `npm run surgeryscreen -- --practices=C82040`) into
`public/surgeryscreen/v1/` (git-ignored):

| URL | Contents |
| --- | --- |
| `/surgeryscreen/v1/index.json` | Enabled practices, their latest data month, and any codes not found. |
| `/surgeryscreen/v1/practices/{ODS}.json` | One practice's summary (schema `caip.app/surgeryscreen-practice-summary`, version 1). |

Each summary has `appointments`, `telephony`, `onlineConsultations` and
`workforce` blocks, each with its own `month`, or `null` when the practice has
no data in that dataset. Percentages are 0–100, rounded to one decimal place.
Served with `s-maxage=3600` and `Access-Control-Allow-Origin: *`.

### National rankings

`national.rankings` says where the practice stands among every practice in
England (all ~6,100 are summarised at build time; only enabled ones get a
file). Each entry: `value`, `better` (`higher`/`lower`), `rank`, `of`,
`topPct` and `nationalMedian`.

| Key | Measure | Better |
| --- | --- | --- |
| `appointmentsPer1000` | Appointments per 1,000 registered patients | higher |
| `gpAppointmentsPer1000` | GP appointments per 1,000 registered patients | higher |
| `urgentSameDayPct` | Urgent appointments on the day booked (published measure) | higher |
| `sameDayPct` | Appointments on the day booked | higher |
| `withinTwoWeeksPct` | Appointments within two weeks of booking | higher |
| `faceToFacePct` | Face-to-face appointments | higher |
| `missedAppointmentsPct` | Missed appointments (DNA) | lower |
| `missedCallsPct` | Inbound calls not answered | lower |
| `onlinePer1000` | Online consultation submissions per 1,000 patients | higher |

`topPct` counts the practices doing at least as well, ties included, rounded
up (minimum 1) — so a value many practices share, such as 100%, can't claim
"top 1%". Practices with fewer than 100 appointments or calls, or a list under
1,000, aren't ranked on those measures, and a measure isn't ranked at all with
fewer than 500 comparable practices. SurgeryScreen only shows patients the
good news (for example "Top 5% in England").

The files only contain published NHS England statistics for the practice — no
patient data. The schema lives in `scripts/lib/surgeryScreenSummaries.js`
(tests: `tests/surgeryScreenSummaries.test.js`); bump the version if a field is
removed or changes meaning.
