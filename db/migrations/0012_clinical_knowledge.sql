-- Drafts are never executable. New revisions immediately supersede prior ones.
CREATE TABLE app.clinical_definitions (
  topic text NOT NULL, revision integer NOT NULL CHECK (revision > 0),
  body jsonb NOT NULL, state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','approved','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(), author text NOT NULL DEFAULT 'CAIP',
  approved_at timestamptz, reviewer text, reason text,
  baseline jsonb, observation jsonb, checked_at timestamptz, research jsonb,
  PRIMARY KEY (topic,revision)
);
COMMENT ON TABLE app.clinical_definitions IS 'Versioned clinical review criteria, public source checks and local code mappings. No patient records.';
CREATE TABLE app.clinical_activity (
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'Europe/London')::date,
  event text NOT NULL, topic text NOT NULL DEFAULT '', hits integer NOT NULL DEFAULT 0,
  cost_gbp numeric(14,7) NOT NULL DEFAULT 0, searches integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day,event,topic)
);
COMMENT ON TABLE app.clinical_activity IS 'Daily report and research totals and estimates without prompts, identities or patient details.';
INSERT INTO app.clinical_definitions(topic,revision,body) VALUES
('shingles',1,$seed${
 "title": "Shingles vaccination",
 "aliases": [
  "shingles",
  "herpes zoster",
  "shingrix",
  "zoster"
 ],
 "summary": "England • First dose review. Check phased birth cohorts, previous vaccination by any provider, severe immunosuppression including treatment and resolution, and contraindications. A single risk code cannot establish current severe immunosuppression. Review repeat vaccination separately.",
 "from": "2025-09-01",
 "until": "2027-12-31",
 "sources": [
  "https://www.nhs.uk/vaccinations/shingles-vaccine/",
  "https://www.gov.uk/government/publications/shingles-vaccination-guidance-for-healthcare-professionals/shingles-immunisation-programme-information-for-healthcare-practitioners",
  "https://www.gov.uk/government/publications/shingles-herpes-zoster-the-green-book-chapter-28a"
 ],
 "invitation": "@Invitation",
 "sets": [],
 "routes": [
  {
   "name": "Routine cohort",
   "min": 70,
   "max": 79,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "SHVACGP12OHP",
     "exclude": true,
     "within": 0,
     "gap": 0
    },
    {
     "set": "SHCON",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  },
  {
   "name": "Phased cohort",
   "min": 65,
   "max": 69,
   "bornFrom": "1958-09-01",
   "bornTo": "",
   "conditions": [
    {
     "set": "SHVACGP12OHP",
     "exclude": true,
     "within": 0,
     "gap": 0
    },
    {
     "set": "SHCON",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  },
  {
   "name": "Clinically confirmed severe immunosuppression",
   "min": 18,
   "max": 130,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "@Severe",
     "exclude": false,
     "within": 0,
     "gap": 0
    },
    {
     "set": "SHVACGP12OHP",
     "exclude": true,
     "within": 0,
     "gap": 0
    },
    {
     "set": "SHCON",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  }
 ],
 "tests": [
  {
   "born": "1958-08-31",
   "asOf": "2027-01-02",
   "events": [],
   "expected": false
  },
  {
   "born": "1958-09-01",
   "asOf": "2027-01-02",
   "events": [],
   "expected": true
  },
  {
   "born": "1952-06-10",
   "asOf": "2027-01-02",
   "events": [],
   "expected": true
  },
  {
   "born": "1952-06-10",
   "asOf": "2027-01-02",
   "events": [
    {
     "set": "SHVACGP12OHP",
     "ago": 3
    }
   ],
   "expected": false
  },
  {
   "born": "1985-05-23",
   "asOf": "2027-01-02",
   "events": [
    {
     "set": "@Severe",
     "ago": 3
    }
   ],
   "expected": true
  },
  {
   "born": "1985-05-23",
   "asOf": "2027-01-02",
   "events": [],
   "expected": false
  },
  {
   "born": "1958-09-01",
   "asOf": "2027-01-02",
   "events": [
    {
     "set": "SHCON",
     "ago": 3
    }
   ],
   "expected": false
  }
 ]
}$seed$),
('flu',1,$seed${
 "title": "Seasonal flu vaccination",
 "aliases": [
  "flu",
  "influenza"
 ],
 "summary": "England • Adult winter eligibility. Check the season cut-off, pregnancy, carers, clinical risk groups and this season’s vaccine history. Exclude previous doses for this season only.",
 "from": "2027-01-02",
 "until": "2027-03-31",
 "sources": [
  "https://www.nhs.uk/vaccinations/flu-vaccine/"
 ],
 "invitation": "@Invitation",
 "sets": [],
 "routes": [
  {
   "name": "Age cohort by 31 March 2027",
   "min": 0,
   "max": 130,
   "bornFrom": "",
   "bornTo": "1962-03-31",
   "conditions": [
    {
     "set": "@SeasonDose",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  },
  {
   "name": "Other eligible adults",
   "min": 18,
   "max": 130,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "@OtherFluRisk",
     "exclude": false,
     "within": 0,
     "gap": 0
    },
    {
     "set": "@SeasonDose",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  }
 ],
 "tests": []
}$seed$),
('rsv',1,$seed${
 "title": "RSV vaccination",
 "aliases": [
  "rsv",
  "respiratory syncytial virus"
 ],
 "summary": "England • Review older adult and clinical risk cohorts, prior vaccination and pregnancy pathways separately. Check current age cut-offs.",
 "from": "2027-01-02",
 "until": "2027-12-31",
 "sources": [
  "https://www.nhs.uk/vaccinations/rsv-vaccine/"
 ],
 "invitation": "@Invitation",
 "sets": [],
 "routes": [
  {
   "name": "Older adults",
   "min": 75,
   "max": 130,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "RSVADMIN",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  },
  {
   "name": "Additional risk cohort",
   "min": 65,
   "max": 74,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "@RSVRisk",
     "exclude": false,
     "within": 0,
     "gap": 0
    },
    {
     "set": "RSVADMIN",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  }
 ],
 "tests": []
}$seed$),
('pneumococcal',1,$seed${
 "title": "Pneumococcal vaccination",
 "aliases": [
  "pneumococcal",
  "pneumococcus",
  "ppv23",
  "pcv20"
 ],
 "summary": "England • Adult eligibility. Review previous products, dose intervals, clinical risk and repeat-dose indications.",
 "from": "2027-01-02",
 "until": "2027-12-31",
 "sources": [
  "https://www.nhs.uk/vaccinations/pneumococcal-vaccine/"
 ],
 "invitation": "@Invitation",
 "sets": [],
 "routes": [
  {
   "name": "Routine adults",
   "min": 65,
   "max": 130,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "PNEUVACGP2",
     "exclude": true,
     "within": 0,
     "gap": 0
    },
    {
     "set": "PNEUVACOHP1",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  },
  {
   "name": "Clinical risk",
   "min": 18,
   "max": 64,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "@PneumococcalRisk",
     "exclude": false,
     "within": 0,
     "gap": 0
    },
    {
     "set": "@PreviousDose",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  }
 ],
 "tests": []
}$seed$),
('covid',1,$seed${
 "title": "COVID-19 vaccination",
 "aliases": [
  "covid",
  "covid 19",
  "covid-19",
  "coronavirus"
 ],
 "summary": "England • Seasonal campaign. Confirm the age cut-off, care home status, immunosuppression, dose intervals and campaign end date.",
 "from": "2027-01-02",
 "until": "2027-01-31",
 "sources": [
  "https://www.nhs.uk/vaccinations/covid-19-vaccine/"
 ],
 "invitation": "@Invitation",
 "sets": [],
 "routes": [
  {
   "name": "Age cohort by 31 January 2027",
   "min": 0,
   "max": 130,
   "bornFrom": "",
   "bornTo": "1952-01-31",
   "conditions": [
    {
     "set": "@SeasonDose",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  },
  {
   "name": "Other eligible groups",
   "min": 0,
   "max": 130,
   "bornFrom": "",
   "bornTo": "",
   "conditions": [
    {
     "set": "@CovidRisk",
     "exclude": false,
     "within": 0,
     "gap": 0
    },
    {
     "set": "@SeasonDose",
     "exclude": true,
     "within": 0,
     "gap": 0
    }
   ]
  }
 ],
 "tests": []
}$seed$);
