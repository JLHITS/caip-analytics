# Monthly Data Update Process

This document describes the monthly process for updating CAIP.app with the latest NHS Digital data releases.

## Overview

Each month, NHS Digital releases new data for:
- **GP Appointments** (GPAD) - Practice level appointment statistics
- **GP Telephony** - Call volumes and answer rates
- **Online Consultations** (OC) - Digital consultation submissions
- **GP Workforce** - Staff headcount and FTE
- **Practice Population** (PracPop) - Registered patient counts

## Step 1: Download Data from NHS Digital

### Appointments (GPAD)
- Source: [NHS Digital GP Appointments Data](https://digital.nhs.uk/data-and-information/publications/statistical/appointments-in-general-practice)
- Download: `Annex 1 - Practice Level Breakdown Summary` XLSX file
- Rename to: `GPAD_Annex1_Practice_Level_Breakdown_Summary_{Month}_{Year}.xlsx`
- Place in: `src/assets/appt/`

> **Keep the original NHS filename.** The preprocessor globs every file in each
> data subdirectory, and the React components import each file by its exact name,
> so do not rename the downloaded files — just drop them in the right folder and
> add the matching import/month entry in code (Step 2).

### Telephony
- Source: [NHS Digital GP Telephony](https://digital.nhs.uk/data-and-information/publications/statistical/gp-telephony-data)
- Download: Practice-level telephony XLSX (`Cloud Based Telephony Publication Summary {Month} {Year}.xlsx`)
- Place in: `src/assets/telephony/`

### Online Consultations
- Source: [NHS Digital Online Consultations](https://digital.nhs.uk/data-and-information/publications/statistical/online-consultation-in-general-practice)
- Download: Practice-level OC XLSX (`Submissions via OC Systems in General Practice - {Month} {Year}.xlsx`)
- Place in: `src/assets/oc/`

### Workforce
- Source: [NHS Digital GP Workforce](https://digital.nhs.uk/data-and-information/publications/statistical/general-practice-workforce)
- Download: Practice-level "Detailed" workforce CSV (`1 General Practice – {Month} {Year} Practice Level - Detailed.csv`)
- Place in: `src/assets/workforce/`

### Practice Population (Monthly)
- Source: [NHS Digital Patients Registered at a GP Practice](https://digital.nhs.uk/data-and-information/publications/statistical/patients-registered-at-a-gp-practice)
- Download: Practice-level CSV with patient counts
- Rename to: `PracPop{Mon}{YY}.csv` (e.g., `PracPopMay26.csv`)
- Place in: `src/assets/population/`

## Step 2: Update Code References

### 2.1 Appointments Index (`src/assets/appt/index.js`)

Add import for new month:
```javascript
import jun26 from './GPAD_Annex1_Practice_Level_Breakdown_Summary_June_2026.xlsx?url';
```

Add to `APPOINTMENT_FILES`:
```javascript
'June 2026': jun26,
```

Add to `MONTHS_ORDERED`:
```javascript
'June 2026',
```

Update `PRIORITY_MONTHS` to latest month:
```javascript
export const PRIORITY_MONTHS = [
  'June 2026',
];
```

Update `FULL_DATA_MONTHS` if telephony/OC data available:
```javascript
export const FULL_DATA_MONTHS = [
  // ... existing months
  'June 2026',
];
```

### 2.2 Default Selected Month (`src/components/NationalDemandCapacity.jsx`)

Update the default state:
```javascript
const [selectedMonth, setSelectedMonth] = useState('June 2026');
```

### 2.3 CAIP Prompt Month Order (`src/utils/caipAnalysisPrompt.js`)

Add to `MONTH_ORDER` array:
```javascript
const MONTH_ORDER = [
  // ... existing months
  'June 2026'
];
```

### 2.4 Population Data (`src/utils/pracPopUtils.js`)

Update the import to the new month's CSV (note the `population/` subfolder):
```javascript
import pracPopJun26Raw from '../assets/population/PracPopJun26.csv?raw';
```

Update `getPracPopData()` to use latest:
```javascript
cachedPractices = parsePracPopCSV(pracPopJun26Raw);
```

Also add the new population CSV import + `MONTH_DATA` entry in
`src/components/NationalTelephony.jsx` (telephony per-1000 rates use it).

### 2.5 Telephony Component (`src/components/NationalTelephony.jsx`)

Add the XLSX + population CSV imports, then update `MONTH_DATA`, `MONTHS_ORDERED`
and the default `localSelectedMonth`.

### 2.6 Online Consultations (`src/components/NationalOnlineConsultations.jsx`)

Add the XLSX import, then update `MONTH_DATA`, `MONTHS_ORDERED` and the default
`localSelectedMonth`.

### 2.7 Workforce (`src/components/NationalWorkforce.jsx`)

Point `workforceCsvUrl` at the new month's detailed practice-level CSV. The
preprocessor globs `src/assets/workforce/` so no index file needs editing.

## Step 3: Run Preprocessing

Generate JSON from XLSX/CSV files:

```bash
npm run preprocess
```

This will:
- Convert appointment XLSX files to JSON in `src/assets/data/appointments/`
- Convert telephony XLSX files to JSON in `src/assets/data/telephony/`
- Convert OC XLSX files to JSON in `src/assets/data/online-consultations/`
- Convert workforce XLSX files to JSON in `src/assets/data/workforce/`

Verify output shows correct practice counts for new month.

## Step 4: Test Locally

```bash
npm run dev
```

Verify:
1. National Data page loads with new month as default
2. Appointments tab shows data for new month
3. Telephony tab shows data (if available)
4. Online Consultations tab shows data (if available)
5. Workforce tab shows data (if available)
6. Practice selection works correctly
7. CAIP Analysis (if enabled) generates correctly

## Step 5: Build and Deploy

```bash
npm run build
```

Check for build errors, then commit and push:

```bash
git add .
git commit -m "Add {Month} {Year} data updates"
git push
```

## Data Availability Notes

| Data Type | Typical Release | Coverage |
|-----------|-----------------|----------|
| Appointments | Monthly, ~6 weeks lag | All GP practices |
| Telephony | Monthly, ~6 weeks lag | Practices with cloud telephony |
| Online Consultations | Monthly, ~6 weeks lag | Practices using OC systems |
| Workforce | Monthly, ~6 weeks lag | All GP practices |
| Population | Quarterly | All GP practices |

## Troubleshooting

### Preprocessing fails
- Check file naming matches expected pattern
- Verify XLSX structure hasn't changed (check column headers)
- Look for encoding issues in CSV files

### GPAD table layout changes
NHS England reshapes the Annex 1 workbook from time to time, and sheet position is
not a reliable identifier. Two changes worth knowing about:

- **June 2026**: Tables 2d and 2e now carry the published urgency measures —
  Table 2d is *clinically urgent* (General Consultation Acute) with a
  `% urgent appointments same day` column, Table 2e is *non-clinically urgent*
  (General Consultation Routine + Care Home Visit) with 7-day and 14-day columns.
- **Up to May 2026**: Table 2d held an unrelated measure (*appointments not usually
  booked in advance*) and there was no Table 2e.

`src/utils/gpadUrgencyTables.js` therefore identifies these tables by the presence of
NHS England's published percentage columns, not by sheet name, and returns nothing for
older months. If a future release renames those columns, that gate is the thing to
update — check the parsed output with:

```bash
node -e "const d=require('./public/data/appointments/June_2026.json');console.log(d.national.urgentBookingWait,d.national.nonUrgentBookingWait)"
```

The urgency table totals should reconcile exactly with the Table 3a national category
counts (2d total = General Consultation Acute; 2e total = Routine + Care Home Visit).

### Data not appearing
- Check imports are correct in index files
- Verify month strings match exactly (case-sensitive)
- Clear browser cache and reload

### Build fails
- Check for syntax errors in updated files
- Ensure all imports resolve correctly
- Run `npm run lint` to check for issues
