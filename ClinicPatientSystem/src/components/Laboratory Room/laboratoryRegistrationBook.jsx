const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const identifiersFor = (test) => [
  test?.testCode,
  test?.testName,
  test?.category,
].map(normalize).filter(Boolean);

const matchesAlias = (test, aliases) => {
  const identifiers = identifiersFor(test);
  return aliases.some((alias) => {
    const normalizedAlias = normalize(alias);
    if (!normalizedAlias) return false;
    return identifiers.some((identifier) => (
      identifier === normalizedAlias
      || (normalizedAlias.length < 4
        ? identifier.startsWith(normalizedAlias)
        : identifier.includes(normalizedAlias))
    ));
  });
};

export const registrationBookSections = [
  {
    id: 'parasitology',
    name: 'PARASITOLOGY',
    aliases: ['parasitology', 'parasite', 'malaria', 'stool', 'ova', 'blood film', 'bf'],
    fields: [
      { label: 'Slide ID for BF', aliases: ['slide id for bf', 'bf slide id'], dataKeys: ['slideId', 'slideID', 'slideNumber'] },
      { label: 'Hemo Parasite (Neg./Malaria Positive)', aliases: ['hemo parasite', 'hemoparasite', 'malaria', 'blood film', 'bf'], detailKeys: ['species', 'stage', 'parasiteCount'] },
      { label: 'Stool Appearance & Consistency', aliases: ['stool appearance', 'stool consistency'] },
      { label: 'Ova & Parasites', aliases: ['ova', 'stool direct', 'direct stool', 'concentration method', 'stool concentration'] },
    ],
  },
  {
    id: 'urinalysis',
    name: 'URINALYSIS',
    aliases: ['urinalysis', 'urine'],
    fields: [
      { label: 'Macroscopic Exam', aliases: ['macroscopic', 'urine color', 'urine appearance', 'clarity', 'specific gravity', 'urine ph', 'ph'] },
      { label: 'Urine Findings', aliases: ['protein', 'nitrate', 'urine blood', 'nba', 'sugar', 'urobilinogen', 'ketone', 'bilirubin', 'leukocyte', 'microscopic', 'urine glucose'] },
    ],
  },
  {
    id: 'hematology',
    name: 'HEMATOLOGY',
    aliases: ['hematology', 'cbc', 'blood count', 'wbc', 'hgb', 'hct', 'diff', 'esr', 'platelet'],
    fields: [
      { label: 'WBC', aliases: ['wbc', 'white blood cell'] },
      { label: 'Hgb', aliases: ['hgb', 'hemoglobin'] },
      { label: 'Hct', aliases: ['hct', 'hematocrit'] },
      { label: 'Diff. Count', aliases: ['diff', 'differential'] },
      { label: 'ESR', aliases: ['esr'] },
    ],
  },
  {
    id: 'bloodGlucoseRapid',
    name: 'BLOOD GLUCOSE / RAPID',
    aliases: ['fbs', 'rbs', 'vdrl', 'rpr', 'hcg', 'pregnancy test', 'pregnancy', 'blood chemistry'],
    fields: [
      { label: 'FBS / RBS', aliases: ['fbs', 'rbs'] },
      { label: 'VDRL / RPR', aliases: ['vdrl', 'rpr'] },
      { label: 'HCG', aliases: ['hcg', 'pregnancy test', 'pregnancy'] },
    ],
  },
  {
    id: 'serology',
    name: 'SEROLOGY',
    aliases: ['serology', 'serum', 'h pylori', 'hpylori', 'hbs ag', 'hbsag', 'hepatitis', 'hiv', 'hcv', 'rf'],
    fields: [
      { label: 'H. pylori', aliases: ['h pylori', 'hpylori'] },
      { label: 'HBs Ag', aliases: ['hbs ag', 'hbsag', 'hepatitis b'] },
    ],
  },
  {
    id: 'bloodBank',
    name: 'BLOOD BANK',
    aliases: ['blood bank', 'blood group', 'rh factor', 'cross match', 'crossmatch'],
    fields: [
      { label: 'Blood Group & Rh Factor', aliases: ['blood group', 'rh factor', 'rh'] },
      { label: 'Cross match', aliases: ['cross match', 'crossmatch'] },
    ],
  },
  {
    id: 'microbiology',
    name: 'MICROBIOLOGY',
    aliases: ['microbiology', 'bacteriology', 'widal', 'weil felix', 'wet mount', 'wet smear', 'afb', 'gram stain', 'koh'],
    fields: [
      { label: 'Widal Test / Weil Felix', aliases: ['widal', 'weil felix'] },
      { label: 'Wet Mount', aliases: ['wet mount', 'wet smear'] },
    ],
  },
];

const uncategorizedSection = { id: 'other', name: 'OTHER / UNCLASSIFIED', aliases: [], fields: [] };

export const classifyRegistrationTest = (test) => (
  ['parasitology', 'bloodBank', 'bloodGlucoseRapid', 'microbiology', 'urinalysis', 'hematology', 'serology']
    .map((id) => registrationBookSections.find((section) => section.id === id))
    .find((section) => section && matchesAlias(test, section.aliases))
    ?.id || 'other'
);

const testDetails = (test, field = {}) => {
  const result = String(test?.result ?? test?.value ?? test?.observation ?? '').trim();
  const resultWithUnit = [result, test?.unit].filter(Boolean).join(' ');
  const details = (field.detailKeys || [])
    .map((key) => test?.[key] && `${key === 'parasiteCount' ? 'Parasite count' : key[0].toUpperCase() + key.slice(1)}: ${test[key]}`)
    .filter(Boolean);
  const value = [resultWithUnit || '—', ...details].join(' · ');
  return `${test?.testName || test?.testCode || 'Laboratory test'}: ${value}`;
};

export const mapRegistrationBookTests = (tests = [], metadata = {}) => {
  const entries = Array.isArray(tests) ? tests : [];
  const groups = registrationBookSections.map((section) => {
    const sectionTests = entries.filter((test) => classifyRegistrationTest(test) === section.id);
    const consumed = new Set();
    const fields = section.fields.map((field) => {
      const fieldTests = sectionTests.filter((test) => (
        matchesAlias(test, field.aliases)
        || (field.dataKeys || []).some((key) => Boolean(test?.[key]))
      ));
      fieldTests.forEach((test) => consumed.add(test));
      const metadataValue = field.dataKeys
        ?.map((key) => metadata?.[key])
        .find(Boolean);
      return {
        label: field.label,
        tests: fieldTests,
        values: [
          ...(metadataValue ? [String(metadataValue)] : []),
          ...fieldTests.map((test) => testDetails(test, field)),
        ],
      };
    });
    const otherTests = sectionTests.filter((test) => !consumed.has(test));
    fields.push({
      label: 'Others',
      tests: otherTests,
      values: otherTests.map((test) => testDetails(test)),
    });
    return { ...section, fields };
  });

  const otherTests = entries.filter((test) => classifyRegistrationTest(test) === 'other');
  if (otherTests.length) {
    groups.push({
      ...uncategorizedSection,
      fields: [{
        label: 'Other / Unclassified Tests',
        tests: otherTests,
        values: otherTests.map((test) => testDetails(test)),
      }],
    });
  }
  return groups;
};

export const completedLaboratoryStatus = (visit) => (
  visit?.examination?.labStatus
  || visit?.examination?.labRequests?.[0]?.status
  || 'Pending'
);

export const completedLaboratoryDate = (visit) => (
  visit?.examination?.labResultReadyAt
  || visit?.examination?.labEnteredAt
  || visit?.examination?.labApprovedAt
  || visit?.visitDate
);

export const registrationBookRoom = (visit) => (
  visit?.emergency || /emergency/i.test(String(visit?.department || ''))
    ? 'Emergency Room'
    : 'Examination Room'
);

export const isCompletedLaboratoryVisit = (visit) => (
  ['Results Ready', 'Reviewed'].includes(completedLaboratoryStatus(visit))
);
