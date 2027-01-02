# SurgeryScreen integration

[SurgeryScreen](https://surgery-screen.vercel.app) waiting-room displays can show
a "Practice data" slide: a few plain-English figures from the latest national
data (appointments, missed appointments, call-backs, online requests, the
practice team). caip.app provides those figures as one small JSON file per
practice.

## Choosing practices

Only practices you choose get a file. Open **Tools → SurgeryScreen** in the
[admin portal](https://caip.app/admin/surgeryscreen):

- **To add one**, search by name, ODS code or postcode. Choosing a PCN adds every
  practice in it.
- **To take one off**, press **Remove** beside it.

Displays pick up a change within an hour, and a new month of data as soon as it
is published. "No figures found" means the national data has nothing for that
code.

## What the displays read

| Address | Contents |
| --- | --- |
| `https://caip.app/surgeryscreen/v1/index.json` | Chosen practices, their latest data month, and any codes not found |
| `https://caip.app/surgeryscreen/v1/practices/{ODS}.json` | One practice's summary (schema `caip.app/surgeryscreen-practice-summary`, version 1) |

Each summary has `appointments`, `telephony`, `onlineConsultations` and
`workforce` blocks, each with its own `month`, or `null` when the practice has
no data in that dataset. Percentages are 0–100, rounded to one decimal place.
Any website may read the files, and a practice that isn't chosen gets a 404.

### National rankings

`national.rankings` says where the practice stands among every practice in
England (all of them are compared, but only chosen ones get a file). Each
entry: `value`, `better` (`higher`/`lower`), `rank`, `of`,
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
patient data.

## Where the code is

| Part | Where |
| --- | --- |
| Works out the files and keeps them until the data or the list changes | `api/_lib/surgeryScreen/published.js` |
| What is in them, and the rankings | `api/_lib/surgeryScreen/summaries.js` |
| Answers `/surgeryscreen/v1/…` | `api/surgeryscreen.js` |
| The portal's page | `src/components/admin/sections/SurgeryScreen.jsx`, `api/admin/surgeryscreen.js` |
| Tests | `tests/surgeryScreen.test.js`, `tests/surgeryScreenSummaries.test.js` |

Raise the schema's version if a field is removed or changes meaning.

The `SURGERYSCREEN_PRACTICES` environment variable (codes separated by commas)
is only a starting point. It is ignored once the list has been changed in the
portal.
