const state = {
  data: null,
  mode: "mark",
  selectedYears: new Set(),
  selectedCities: new Set(),
  selectedCourses: new Set(),
  selectedColleges: new Set(),
  collegeNameByCode: new Map(),
  indexes: {
    records: [],
    cities: [],
    courses: [],
    colleges: [],
  },
  selectedGridBands: new Set(),
  recommendations: [],
  visibleRecommendations: [],
  shortlist: new Map(),
};

const elements = {
  modeSwitch: document.getElementById("modeSwitch"),
  userValue: document.getElementById("userValue"),
  userValueLabel: document.getElementById("userValueLabel"),
  caste: document.getElementById("caste"),
  years: document.getElementById("years"),
  rankingStyle: document.getElementById("rankingStyle"),
  minProbability: document.getElementById("minProbability"),
  resultLimit: document.getElementById("resultLimit"),
  shortlistLimit: document.getElementById("shortlistLimit"),
  runFilter: document.getElementById("runFilter"),
  resultSummary: document.getElementById("resultSummary"),
  recommendationBody: document.getElementById("recommendationBody"),
  recommendationCards: document.getElementById("recommendationCards"),
  gridSearch: document.getElementById("gridSearch"),
  gridBandFilters: document.getElementById("gridBandFilters"),
  gridMinProb: document.getElementById("gridMinProb"),
  gridMaxProb: document.getElementById("gridMaxProb"),
  addSelected: document.getElementById("addSelected"),
  metricHigh: document.getElementById("metricHigh"),
  metricGood: document.getElementById("metricGood"),
  metricAvg: document.getElementById("metricAvg"),
  shortlistSummary: document.getElementById("shortlistSummary"),
  shortlistBody: document.getElementById("shortlistBody"),
  shortlistCards: document.getElementById("shortlistCards"),
  clearShortlist: document.getElementById("clearShortlist"),
  downloadShortlist: document.getElementById("downloadShortlist"),
  citySearch: document.getElementById("citySearch"),
  cityList: document.getElementById("cityList"),
  citySelectAll: document.getElementById("citySelectAll"),
  cityClear: document.getElementById("cityClear"),
  courseSearch: document.getElementById("courseSearch"),
  courseList: document.getElementById("courseList"),
  courseSelectAll: document.getElementById("courseSelectAll"),
  courseClear: document.getElementById("courseClear"),
  collegeSearch: document.getElementById("collegeSearch"),
  collegeList: document.getElementById("collegeList"),
  collegeSelectAll: document.getElementById("collegeSelectAll"),
  collegeClear: document.getElementById("collegeClear"),
  refCutoffHeader: document.getElementById("refCutoffHeader"),
  shortlistRefCutoffHeader: document.getElementById("shortlistRefCutoffHeader"),
  recYearHeader2025: document.getElementById("recYearHeader2025"),
  recYearHeader2024: document.getElementById("recYearHeader2024"),
  recYearHeader2023: document.getElementById("recYearHeader2023"),
  shortYearHeader2025: document.getElementById("shortYearHeader2025"),
  shortYearHeader2024: document.getElementById("shortYearHeader2024"),
  shortYearHeader2023: document.getElementById("shortYearHeader2023"),
};

let scheduleRecalc = () => {};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function logistic(x) {
  return 100 / (1 + Math.exp(-x));
}

function computeYearWeights(years) {
  const ordered = [...years].sort((a, b) => a - b);
  if (!ordered.length) {
    return {};
  }

  const minYear = ordered[0];
  const raw = {};
  let total = 0;

  for (const year of ordered) {
    let weight = year - minYear + 1;
    if (year === 2025) {
      weight *= 1.4;
    }
    raw[year] = weight;
    total += weight;
  }

  const normalized = {};
  for (const year of ordered) {
    normalized[year] = raw[year] / total;
  }
  return normalized;
}

function chanceBand(probability) {
  if (probability >= 85) return "High";
  if (probability >= 65) return "Good";
  if (probability >= 40) return "Moderate";
  if (probability >= 20) return "Low";
  return "Very Low";
}

function chanceBandBadgeClass(band) {
  if (band === "High") return "bg-emerald-100 text-emerald-800";
  if (band === "Good") return "bg-cyan-100 text-cyan-800";
  if (band === "Moderate") return "bg-amber-100 text-amber-800";
  if (band === "Low") return "bg-orange-100 text-orange-800";
  return "bg-rose-100 text-rose-800";
}

function projectValue(record, mode, caste, years, weights) {
  let weighted = 0;
  let availableWeight = 0;

  for (const year of years) {
    const y = String(year);
    const value = record.cutoffs?.[mode]?.[y]?.[caste];
    if (typeof value === "number" && Number.isFinite(value)) {
      const weight = weights[year] || 0;
      weighted += value * weight;
      availableWeight += weight;
    }
  }

  if (!availableWeight) {
    return null;
  }

  return weighted / availableWeight;
}

function buildFilterList(container, items, selectedSet, labelBuilder) {
  container.innerHTML = "";
  for (const item of items) {
    const wrapper = document.createElement("label");
    wrapper.className = "flex items-start gap-2 rounded px-1 py-1 text-xs hover:bg-slate-100";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "mt-0.5";
    checkbox.checked = selectedSet.has(item.value);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        selectedSet.add(item.value);
      } else {
        selectedSet.delete(item.value);
      }
      scheduleRecalc();
    });

    const text = document.createElement("span");
    text.textContent = labelBuilder(item);

    wrapper.appendChild(checkbox);
    wrapper.appendChild(text);
    container.appendChild(wrapper);
  }
}

function filteredList(source, query, key) {
  const q = query.trim().toLowerCase();
  if (!q) return source;
  return source.filter((item) => String(item[key]).toLowerCase().includes(q));
}

function renderGridBandFilters() {
  if (!elements.gridBandFilters) {
    return;
  }

  const bands = ["High", "Good", "Moderate", "Low", "Very Low"];
  elements.gridBandFilters.innerHTML = "";

  bands.forEach((band) => {
    const label = document.createElement("label");
    label.className = `inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs ${chanceBandBadgeClass(band)}`;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "h-3 w-3";
    checkbox.checked = state.selectedGridBands.has(band);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        state.selectedGridBands.add(band);
      } else {
        state.selectedGridBands.delete(band);
      }
      renderRecommendations();
    });

    const text = document.createElement("span");
    text.textContent = band;

    label.appendChild(checkbox);
    label.appendChild(text);
    elements.gridBandFilters.appendChild(label);
  });
}

function debounce(fn, waitMs = 180) {
  let timerId = null;
  return (...args) => {
    if (timerId) {
      clearTimeout(timerId);
    }
    timerId = setTimeout(() => fn(...args), waitMs);
  };
}

function normalizeCityName(rawCity) {
  const source = String(rawCity || "").trim();
  if (!source) return "Unknown";

  let text = source
    .replace(/\b(dt|dist|district|tk|taluk)\b/gi, " ")
    .replace(/[^a-zA-Z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  if (!text) return "Unknown";

  // Normalize common spelling variants and short forms seen in source data.
  text = text
    .replace(/\bcomibatore\b/g, "coimbatore")
    .replace(/\bcoimbatore\s+dt\b/g, "coimbatore")
    .replace(/\bkallakkurichi\b/g, "kallakurichi")
    .replace(/\bnagappattinam\b/g, "nagapattinam")
    .replace(/\bkancheepuram\b/g, "kanchipuram")
    .replace(/\bkanchipuram\s+dist\b/g, "kanchipuram")
    .replace(/\bkarapakkam\s+ch\b/g, "chennai")
    .replace(/\bnear\s+wallajabad\s+kanchipuram\b/g, "kanchipuram")
    .replace(/\bnamakkal\s+tk\s+dt\b/g, "namakkal")
    .replace(/\s+/g, " ")
    .trim();

  const aliasMap = {
    chennai: "Chennai",
    coimbatore: "Coimbatore",
    tiruchirappalli: "Trichy",
    trichy: "Trichy",
    trichirappalli: "Trichy",
    trichi: "Trichy",
    madurai: "Madurai",
    salem: "Salem",
    erode: "Erode",
    vellore: "Vellore",
    kancheepuram: "Kanchipuram",
    kanchipuram: "Kanchipuram",
    thiruvallur: "Thiruvallur",
    tiruvallur: "Thiruvallur",
    virudhunagar: "Virudhunagar",
    tirunelveli: "Tirunelveli",
    thoothukudi: "Thoothukudi",
    tuticorin: "Thoothukudi",
    cuddalore: "Cuddalore",
    dindigul: "Dindigul",
    namakkal: "Namakkal",
    thanjavur: "Thanjavur",
    karur: "Karur",
    krishnagiri: "Krishnagiri",
    dharmapuri: "Dharmapuri",
    tiruppur: "Tiruppur",
    theni: "Theni",
    nilgiris: "Nilgiris",
    mayiladuthurai: "Mayiladuthurai",
    kallakurichi: "Kallakurichi",
    villupuram: "Villupuram",
    ranipet: "Ranipet",
    thiruvarur: "Thiruvarur",
    sivagangai: "Sivagangai",
    pudukkottai: "Pudukkottai",
    perambalur: "Perambalur",
    nagapattinam: "Nagapattinam",
    ariyalur: "Ariyalur",
    tiruvannamalai: "Tiruvannamalai",
    chengalpattu: "Chengalpattu",
    tenkasi: "Tenkasi",
    kanyakumari: "Kanyakumari",
    nagercoil: "Kanyakumari",
    ramanathapuram: "Ramanathapuram",
    namakal: "Namakkal",
    pallvan: "Chennai",
    pallavan: "Chennai",
  };

  if (aliasMap[text]) return aliasMap[text];

  // Match aliases as whole words inside longer noisy text.
  const aliasKeys = Object.keys(aliasMap).sort((a, b) => b.length - a.length);
  for (const key of aliasKeys) {
    const pattern = new RegExp(`\\b${key}\\b`, "i");
    if (pattern.test(text)) {
      return aliasMap[key];
    }
  }

  // Handle noisy strings such as full college addresses in the city field.
  const noisyKeywords = [
    "engineering",
    "college",
    "technology",
    "campus",
    "road",
    "village",
    "post",
    "taluk",
    "autonomous",
    "institute",
    "university",
  ];

  const looksNoisy = noisyKeywords.some((kw) => text.includes(kw)) || text.length > 35;
  if (looksNoisy) {
    // Fallback: use the last meaningful token from the noisy text.
    const tokens = text
      .split(" ")
      .map((t) => t.trim())
      .filter((t) => t.length >= 3 && !noisyKeywords.includes(t));

    if (tokens.length) {
      const tail = tokens[tokens.length - 1];
      if (aliasMap[tail]) {
        return aliasMap[tail];
      }
      // If still unknown for noisy strings, avoid returning full address-like values.
      if (tail.length <= 20) {
        return tail.charAt(0).toUpperCase() + tail.slice(1);
      }
    }

    return "Unknown";
  }

  // Title case fallback for less common places.
  return text
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function normalizeCollegeCandidate(rawName) {
  const source = String(rawName || "").trim();
  if (!source) return "Unknown College";

  return source
    .replace(/Ã¢â¬â¢|â/g, "'")
    .replace(/Â/g, " ")
    .replace(/\b\d{6}\b/g, "")
    .replace(/\bdistrict\b/gi, "")
    .replace(/\s*-\.\s*/g, " ")
    .replace(/\s+-\s+/g, " - ")
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .trim();
}

function collegeNoiseScore(name) {
  const text = String(name || "").toLowerCase();
  const noisyWords = [
    "village",
    "post",
    "taluk",
    "road",
    "campus",
    "highway",
    "nh",
    "district",
    "p o",
    "(r s)",
  ];

  let score = 0;
  for (const word of noisyWords) {
    if (text.includes(word)) score += 1;
  }

  const digitMatches = text.match(/\d/g);
  score += digitMatches ? digitMatches.length : 0;

  return score;
}

function chooseBetterCollegeName(current, candidate) {
  if (!current) return candidate;
  if (!candidate) return current;

  const currentNorm = normalizeCollegeCandidate(current);
  const candidateNorm = normalizeCollegeCandidate(candidate);

  const currentScore = collegeNoiseScore(currentNorm);
  const candidateScore = collegeNoiseScore(candidateNorm);

  if (candidateScore < currentScore) return candidateNorm;
  if (candidateScore > currentScore) return currentNorm;

  return candidateNorm.length < currentNorm.length ? candidateNorm : currentNorm;
}

function buildCollegeIndex() {
  const byCode = new Map();

  for (const record of state.data.records) {
    const code = String(record.college_code || "").trim();
    if (!code) continue;

    const candidate = normalizeCollegeCandidate(record.college_name || record.college);
    const city = resolveRecordCity(record);

    if (!byCode.has(code)) {
      byCode.set(code, {
        code,
        value: code,
        name: candidate,
        city,
      });
      continue;
    }

    const current = byCode.get(code);
    current.name = chooseBetterCollegeName(current.name, candidate);
    if (current.city === "Unknown" && city !== "Unknown") {
      current.city = city;
    }
  }

  state.collegeNameByCode = new Map([...byCode.entries()].map(([code, item]) => [code, item.name]));

  return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function resolveRecordCity(record) {
  const fromCityField = normalizeCityName(record.city);
  if (fromCityField !== "Unknown") {
    return fromCityField;
  }

  const fromCollegeField = normalizeCityName(record.college);
  if (fromCollegeField !== "Unknown") {
    return fromCollegeField;
  }

  return "Unknown";
}

function isAllCapsLabel(text) {
  const letters = [...String(text)].filter((ch) => /[A-Za-z]/.test(ch));
  if (!letters.length) return false;
  return String(text) === String(text).toUpperCase();
}

function chooseCourseLabel(current, candidate) {
  if (!current) return candidate;

  const currentAllCaps = isAllCapsLabel(current);
  const candidateAllCaps = isAllCapsLabel(candidate);

  if (currentAllCaps && !candidateAllCaps) return candidate;
  if (!currentAllCaps && candidateAllCaps) return current;

  return candidate.length < current.length ? candidate : current;
}

function buildUniqueCourseItems() {
  const byCode = new Map();

  for (const course of state.data.courses) {
    const code = String(course.branch_code || "").trim();
    const name = String(course.branch || "").replace(/\s+/g, " ").trim();
    if (!code || !name) continue;

    if (!byCode.has(code)) {
      byCode.set(code, { value: code, code, name, variants: new Set([name.toLowerCase()]) });
      continue;
    }

    const entry = byCode.get(code);
    entry.name = chooseCourseLabel(entry.name, name);
    entry.variants.add(name.toLowerCase());
  }

  return [...byCode.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => ({ ...item, variantCount: item.variants.size }));
}

function buildPrecomputedIndexes() {
  const records = state.data.records.map((record) => {
    const city = resolveRecordCity(record);
    const collegeDisplay = state.collegeNameByCode.get(String(record.college_code))
      || normalizeCollegeCandidate(record.college_name || record.college);
    return {
      ...record,
      city,
      college_display: collegeDisplay,
    };
  });

  const cities = [...new Set(records.map((r) => r.city || "Unknown"))]
    .sort()
    .map((city) => ({ value: city }));

  const courses = buildUniqueCourseItems();
  const colleges = buildCollegeIndex();

  state.indexes = {
    records,
    cities,
    courses,
    colleges,
  };
}

function renderAllFilterLists() {
  const cityItems = filteredList(
    state.indexes.cities,
    elements.citySearch.value,
    "value"
  );

  const courseItems = filteredList(state.indexes.courses, elements.courseSearch.value, "name");
  const collegeItems = filteredList(state.indexes.colleges, elements.collegeSearch.value, "name");

  buildFilterList(elements.cityList, cityItems, state.selectedCities, (item) => item.value);
  buildFilterList(
    elements.courseList,
    courseItems,
    state.selectedCourses,
    (item) => `${item.name} (${item.code})${item.variantCount > 1 ? ` • ${item.variantCount} names` : ""}`
  );
  buildFilterList(elements.collegeList, collegeItems, state.selectedColleges, (item) => `${item.code} - ${item.name} - ${item.city}`);

  elements.citySelectAll.onclick = () => {
    cityItems.forEach((item) => state.selectedCities.add(item.value));
    renderAllFilterLists();
    scheduleRecalc();
  };
  elements.cityClear.onclick = () => {
    state.selectedCities.clear();
    renderAllFilterLists();
    scheduleRecalc();
  };

  elements.courseSelectAll.onclick = () => {
    courseItems.forEach((item) => state.selectedCourses.add(item.value));
    renderAllFilterLists();
    scheduleRecalc();
  };
  elements.courseClear.onclick = () => {
    state.selectedCourses.clear();
    renderAllFilterLists();
    scheduleRecalc();
  };

  elements.collegeSelectAll.onclick = () => {
    collegeItems.forEach((item) => state.selectedColleges.add(item.value));
    renderAllFilterLists();
    scheduleRecalc();
  };
  elements.collegeClear.onclick = () => {
    state.selectedColleges.clear();
    renderAllFilterLists();
    scheduleRecalc();
  };
}

function renderYears() {
  elements.years.innerHTML = "";
  for (const year of state.data.meta.years_used) {
    const label = document.createElement("label");
    label.className = "flex items-center gap-2 rounded-lg border border-slate-300 px-2 py-1";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = state.selectedYears.has(year);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        state.selectedYears.add(year);
      } else {
        state.selectedYears.delete(year);
      }
      scheduleRecalc();
    });

    const text = document.createElement("span");
    text.textContent = String(year);

    label.appendChild(checkbox);
    label.appendChild(text);
    elements.years.appendChild(label);
  }
}

function percentileMap(values, lowerIsBetter) {
  const sorted = [...values].sort((a, b) => a - b);
  const map = new Map();
  const n = Math.max(1, sorted.length - 1);

  for (let i = 0; i < sorted.length; i += 1) {
    const pct = (i / n) * 100;
    map.set(sorted[i], lowerIsBetter ? (100 - pct) : pct);
  }
  return map;
}

function getReferenceYear(selectedYears) {
  const ordered = [...selectedYears].sort((a, b) => b - a);
  return ordered[0] || 2025;
}

function setYearColumnVisibility(year, isVisible) {
  const display = isVisible ? "" : "none";
  const map = {
    2025: [elements.recYearHeader2025, elements.shortYearHeader2025],
    2024: [elements.recYearHeader2024, elements.shortYearHeader2024],
    2023: [elements.recYearHeader2023, elements.shortYearHeader2023],
  };

  for (const headerEl of map[year] || []) {
    if (headerEl) headerEl.style.display = display;
  }

  document.querySelectorAll(`.year-col-${year}`).forEach((cell) => {
    cell.style.display = display;
  });
}

function applyYearColumnVisibility(selectedYears) {
  const yearSet = new Set(selectedYears);
  [2025, 2024, 2023].forEach((year) => setYearColumnVisibility(year, yearSet.has(year)));
}

function getLastYearValue(record, mode, caste) {
  return record.cutoffs?.[mode]?.["2025"]?.[caste] ?? null;
}

function getYearValue(record, mode, caste, year) {
  return record.cutoffs?.[mode]?.[String(year)]?.[caste] ?? null;
}

function computeTrendCutoff(yearValuePairs) {
  const points = yearValuePairs.filter((item) => typeof item.value === "number" && Number.isFinite(item.value));
  if (!points.length) {
    return null;
  }
  if (points.length === 1) {
    return points[0].value;
  }

  points.sort((a, b) => a.year - b.year);

  // Use a recency-weighted forecast instead of raw linear extrapolation.
  // This is more stable for counselling series where one middle year can spike.
  let weightedSum = 0;
  let totalWeight = 0;
  points.forEach((point, index) => {
    const weight = index + 1;
    weightedSum += point.value * weight;
    totalWeight += weight;
  });

  const weightedAverage = weightedSum / totalWeight;
  const latestValue = points[points.length - 1].value;
  const previousValue = points[points.length - 2].value;
  const lastStep = latestValue - previousValue;
  const dampedMomentum = lastStep * 0.25;

  const rawForecast = weightedAverage + dampedMomentum;
  const values = points.map((point) => point.value);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const spread = maxValue - minValue;

  if (spread === 0) {
    return latestValue;
  }

  const lowerBound = minValue - spread * 0.15;
  const upperBound = maxValue + spread * 0.15;
  return clamp(rawForecast, lowerBound, upperBound);
}

function calculateProbability(mode, referenceCutoff, userValue) {
  if (typeof referenceCutoff !== "number" || !Number.isFinite(referenceCutoff)) {
    return null;
  }

  if (mode === "rank") {
    const delta = referenceCutoff - userValue;
    const scale = clamp(referenceCutoff * 0.08, 800, 9000);
    return clamp(logistic(delta / scale), 0, 100);
  }

  const delta = userValue - referenceCutoff;
  return clamp(logistic(delta / 1.8), 0, 100);
}

function countWeirdChars(text) {
  return [...String(text || "")].filter((ch) => ch === "�" || ch === "Ã").length;
}

function choosePreferredDuplicate(existing, candidate, mode, useOriginal) {
  const existingProjected = useOriginal
    ? (typeof existing.y2025 === "number" ? existing.y2025 : existing.projectedCutoff)
    : existing.projectedCutoff;
  const candidateProjected = useOriginal
    ? (typeof candidate.y2025 === "number" ? candidate.y2025 : candidate.projectedCutoff)
    : candidate.projectedCutoff;

  if (mode === "rank") {
    if (candidateProjected < existingProjected) return candidate;
    if (candidateProjected > existingProjected) return existing;
  } else {
    if (candidateProjected > existingProjected) return candidate;
    if (candidateProjected < existingProjected) return existing;
  }

  const existingNoise = countWeirdChars(existing.college);
  const candidateNoise = countWeirdChars(candidate.college);
  if (candidateNoise < existingNoise) return candidate;
  if (candidateNoise > existingNoise) return existing;

  return candidate.college.length < existing.college.length ? candidate : existing;
}

function dedupeProjectedRows(rows, mode, useOriginal) {
  const grouped = new Map();

  for (const row of rows) {
    const key = `${row.college_code}::${row.branch_code}`;
    if (!grouped.has(key)) {
      grouped.set(key, row);
      continue;
    }
    const winner = choosePreferredDuplicate(grouped.get(key), row, mode, useOriginal);
    grouped.set(key, winner);
  }

  return [...grouped.values()];
}

function formatGap(gap, mode) {
  if (typeof gap !== "number" || !Number.isFinite(gap)) {
    return "-";
  }

  const signed = `${gap > 0 ? "+" : ""}${gap.toFixed(2)}`;
  if (mode === "rank") {
    return `${signed} rank`;
  }
  return `${signed} mark`;
}

function calculateRecommendations() {
  const caste = elements.caste.value;
  const userValue = Number(elements.userValue.value || 0);
  const useOriginal = false;
  const minProbability = clamp(Number(elements.minProbability.value || 0), 0, 100);
  const resultLimit = clamp(Number(elements.resultLimit.value || 100), 10, 500);
  const rankingStyle = elements.rankingStyle.value;
  const years = [...state.selectedYears];

  if (!years.length) {
    alert("Select at least one year for projection.");
    return;
  }

  const referenceYear = getReferenceYear(years);

  if (elements.refCutoffHeader) {
    elements.refCutoffHeader.textContent = `Reference Cutoff (${referenceYear})`;
  }
  if (elements.shortlistRefCutoffHeader) {
    elements.shortlistRefCutoffHeader.textContent = `Reference Cutoff (${referenceYear})`;
  }
  applyYearColumnVisibility(years);

  let projected = state.indexes.records.filter((record) => {
    const cityAllowed = state.selectedCities.size === 0 || state.selectedCities.has(record.city);
    const courseAllowed = state.selectedCourses.size === 0 || state.selectedCourses.has(record.branch_code);
    const collegeAllowed = state.selectedColleges.size === 0 || state.selectedColleges.has(String(record.college_code));
    return cityAllowed && courseAllowed && collegeAllowed;
  }).map((record) => {
    const projectedCutoff = getYearValue(record, state.mode, caste, referenceYear);
    const y2025 = getYearValue(record, state.mode, caste, 2025);
    const y2024 = getYearValue(record, state.mode, caste, 2024);
    const y2023 = getYearValue(record, state.mode, caste, 2023);
    const trendCutoff = computeTrendCutoff(
      years.map((year) => ({
        year,
        value: getYearValue(record, state.mode, caste, year),
      }))
    );
    const lastYearValue = y2025;
    const gapFromLastYear =
      typeof lastYearValue === "number" && Number.isFinite(lastYearValue)
        ? userValue - lastYearValue
        : null;
    return {
      ...record,
      projectedCutoff,
      trendCutoff,
      lastYearValue,
      gapFromLastYear,
      y2025,
      y2024,
      y2023,
    };
  }).filter((row) => typeof row.projectedCutoff === "number" && Number.isFinite(row.projectedCutoff));

  projected = dedupeProjectedRows(projected, state.mode, useOriginal);

  projected = projected.map((item) => {
    const referenceCutoff =
      typeof item.projectedCutoff === "number" && Number.isFinite(item.projectedCutoff)
        ? item.projectedCutoff
        : item.y2025;
    return { ...item, referenceCutoff };
  }).filter((item) => typeof item.referenceCutoff === "number" && Number.isFinite(item.referenceCutoff));

  if (!projected.length) {
    state.recommendations = [];
    renderRecommendations();
    return;
  }

  const qualityLookup = percentileMap(
    projected.map((item) => item.referenceCutoff),
    state.mode === "rank"
  );

  projected = projected.map((item) => {
    const probability = calculateProbability(state.mode, item.referenceCutoff, userValue);
    const trendProbability = calculateProbability(state.mode, item.trendCutoff, userValue);

    const qualityScore = qualityLookup.get(item.referenceCutoff) || 0;
    const balancedScore = probability * 0.45 + qualityScore * 0.55;

    return {
      ...item,
      probability: clamp(probability ?? 0, 0, 100),
      trendProbability: clamp(trendProbability ?? 0, 0, 100),
      qualityScore,
      balancedScore,
      chanceBand: chanceBand(probability ?? 0),
    };
  }).filter((item) => item.probability >= minProbability);

  if (rankingStyle === "balanced") {
    projected.sort((a, b) => b.balancedScore - a.balancedScore || b.qualityScore - a.qualityScore || b.probability - a.probability);
  } else if (rankingStyle === "safe") {
    projected.sort((a, b) => b.probability - a.probability || b.qualityScore - a.qualityScore);
  } else {
    projected.sort((a, b) => b.qualityScore - a.qualityScore || b.probability - a.probability);
  }

  state.recommendations = projected.slice(0, resultLimit);
  renderRecommendations();
}

function renderRecommendations() {
  const rows = state.recommendations;
  elements.recommendationBody.innerHTML = "";
  if (elements.recommendationCards) {
    elements.recommendationCards.innerHTML = "";
  }

  const q = String(elements.gridSearch?.value || "").trim().toLowerCase();
  const minProb = elements.gridMinProb?.value === "" ? null : Number(elements.gridMinProb.value);
  const maxProb = elements.gridMaxProb?.value === "" ? null : Number(elements.gridMaxProb.value);

  const visibleRows = rows.filter((row) => {
    const haystack = `${row.college_code} ${row.college_display} ${row.branch_code} ${row.branch} ${row.city}`.toLowerCase();
    const searchOk = !q || haystack.includes(q);
    const bandOk = state.selectedGridBands.size === 0 || state.selectedGridBands.has(row.chanceBand);
    const minOk = minProb === null || row.probability >= minProb;
    const maxOk = maxProb === null || row.probability <= maxProb;
    return searchOk && bandOk && minOk && maxOk;
  });

  state.visibleRecommendations = visibleRows;

  if (!rows.length) {
    elements.resultSummary.textContent = "No matching results. Change filters or reduce minimum probability.";
    elements.metricHigh.textContent = "0";
    elements.metricGood.textContent = "0";
    elements.metricAvg.textContent = "0%";
    applyYearColumnVisibility([...state.selectedYears]);
    return;
  }

  if (!visibleRows.length) {
    elements.resultSummary.textContent = `0 shown from ${rows.length} recommendations after grid filter.`;
    elements.metricHigh.textContent = "0";
    elements.metricGood.textContent = "0";
    elements.metricAvg.textContent = "0%";
    applyYearColumnVisibility([...state.selectedYears]);
    return;
  }

  const high = visibleRows.filter((row) => row.chanceBand === "High").length;
  const good = visibleRows.filter((row) => row.chanceBand === "Good").length;
  const avg = visibleRows.reduce((sum, row) => sum + row.probability, 0) / visibleRows.length;
  const sameYearCount = visibleRows.filter((row) => {
    const y23 = row.y2023;
    const y24 = row.y2024;
    const y25 = row.y2025;
    return (
      typeof y23 === "number" &&
      typeof y24 === "number" &&
      typeof y25 === "number" &&
      Number.isFinite(y23) &&
      Number.isFinite(y24) &&
      Number.isFinite(y25) &&
      y23 === y24 &&
      y24 === y25
    );
  }).length;

  elements.metricHigh.textContent = String(high);
  elements.metricGood.textContent = String(good);
  elements.metricAvg.textContent = `${avg.toFixed(1)}%`;
  let summary = `${visibleRows.length} shown from ${rows.length} recommendations.`;
  if (sameYearCount > 0) {
    summary += ` Note: ${sameYearCount} rows have identical 2023/2024/2025 values in source data.`;
  }
  elements.resultSummary.textContent = summary;

  visibleRows.forEach((row, index) => {
    const tr = document.createElement("tr");
    tr.className = "border-b border-slate-100";

    const lastYearText =
      typeof row.lastYearValue === "number" && Number.isFinite(row.lastYearValue)
        ? row.lastYearValue.toFixed(2)
        : "-";
    const y2024Text = typeof row.y2024 === "number" && Number.isFinite(row.y2024) ? row.y2024.toFixed(2) : "-";
    const y2023Text = typeof row.y2023 === "number" && Number.isFinite(row.y2023) ? row.y2023.toFixed(2) : "-";
    const trendText = typeof row.trendCutoff === "number" && Number.isFinite(row.trendCutoff) ? row.trendCutoff.toFixed(2) : "-";

    tr.innerHTML = `
      <td class="px-2 py-2"><input type="checkbox" data-rec-index="${index}" /></td>
      <td class="px-2 py-2">${row.college_code}</td>
      <td class="px-2 py-2">${row.college_display}</td>
      <td class="px-2 py-2">${row.branch_code}</td>
      <td class="px-2 py-2">${row.city}</td>
      <td class="px-2 py-2">${row.branch}</td>
      <td class="px-2 py-2">${row.referenceCutoff.toFixed(2)}</td>
      <td class="px-2 py-2 year-col-2025">${lastYearText}</td>
      <td class="px-2 py-2 year-col-2024">${y2024Text}</td>
      <td class="px-2 py-2 year-col-2023">${y2023Text}</td>
      <td class="px-2 py-2 bg-sky-50 font-semibold text-sky-900">${trendText}</td>
      <td class="px-2 py-2">${formatGap(row.gapFromLastYear, state.mode)}</td>
      <td class="px-2 py-2">${row.probability.toFixed(1)}%</td>
      <td class="px-2 py-2">${row.trendProbability.toFixed(1)}%</td>
      <td class="px-2 py-2"><span class="rounded-full px-2 py-1 text-xs font-semibold ${chanceBandBadgeClass(row.chanceBand)}">${row.chanceBand}</span></td>
    `;

    elements.recommendationBody.appendChild(tr);

    if (elements.recommendationCards) {
      const card = document.createElement("div");
      card.className = "rounded-xl border border-slate-200 bg-slate-50 p-3";
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div class="text-sm font-semibold">${row.college_display}</div>
          <label class="flex items-center gap-1 text-xs">
            <input type="checkbox" data-rec-index="${index}" />
            Pick
          </label>
        </div>
        <div class="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-700">
          <div><span class="font-semibold">Code:</span> ${row.college_code}</div>
          <div><span class="font-semibold">Branch:</span> ${row.branch_code}</div>
          <div><span class="font-semibold">City:</span> ${row.city}</div>
          <div><span class="font-semibold">Likelihood:</span> <span class="rounded-full px-2 py-1 text-xs font-semibold ${chanceBandBadgeClass(row.chanceBand)}">${row.chanceBand}</span></div>
          <div class="col-span-2"><span class="font-semibold">Course:</span> ${row.branch}</div>
          <div><span class="font-semibold">Ref:</span> ${row.referenceCutoff.toFixed(2)}</div>
          <div><span class="font-semibold">Prob:</span> ${row.probability.toFixed(1)}%</div>
          <div><span class="font-semibold text-sky-900">Projected 2026:</span> <span class="font-semibold text-sky-900">${trendText}</span></div>
          <div><span class="font-semibold">Forecast Probability:</span> ${row.trendProbability.toFixed(1)}%</div>
          <div><span class="font-semibold">2025:</span> ${lastYearText}</div>
          <div><span class="font-semibold">Gap:</span> ${formatGap(row.gapFromLastYear, state.mode)}</div>
        </div>
      `;
      elements.recommendationCards.appendChild(card);
    }
  });

  // Re-apply after dynamic row render so year value cells follow header visibility.
  applyYearColumnVisibility([...state.selectedYears]);
}

function shortlistKey(item) {
  return `${item.college_code}::${item.branch_code}`;
}

function getOrderedShortlistItems() {
  return [...state.shortlist.values()].sort((a, b) => (a.choiceOrder || 0) - (b.choiceOrder || 0));
}

function getNextChoiceOrder() {
  const items = [...state.shortlist.values()];
  if (!items.length) return 1;
  return Math.max(...items.map((item) => Number(item.choiceOrder || 0))) + 1;
}

function moveShortlistItem(key, direction) {
  const ordered = getOrderedShortlistItems();
  const index = ordered.findIndex((item) => shortlistKey(item) === key);
  if (index < 0) return;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= ordered.length) return;

  const current = ordered[index];
  const target = ordered[targetIndex];
  const temp = current.choiceOrder;
  current.choiceOrder = target.choiceOrder;
  target.choiceOrder = temp;

  state.shortlist.set(shortlistKey(current), current);
  state.shortlist.set(shortlistKey(target), target);
  renderShortlist();
}

function renderShortlist() {
  const items = getOrderedShortlistItems();
  const maxSize = Number(elements.shortlistLimit.value || 200);

  elements.shortlistSummary.textContent = `${items.length} selected (max ${maxSize})`;
  elements.shortlistBody.innerHTML = "";
  if (elements.shortlistCards) {
    elements.shortlistCards.innerHTML = "";
  }

  for (const item of items) {
    const tr = document.createElement("tr");
    tr.className = "border-b border-slate-100";
    const key = shortlistKey(item);
    tr.innerHTML = `
      <td class="px-2 py-2 font-semibold">${item.choiceOrder || "-"}</td>
      <td class="px-2 py-2">${item.college_code}</td>
      <td class="px-2 py-2">${item.college_display}</td>
      <td class="px-2 py-2">${item.branch_code}</td>
      <td class="px-2 py-2">${item.city}</td>
      <td class="px-2 py-2">${item.branch}</td>
      <td class="px-2 py-2">${item.referenceCutoff.toFixed(2)}</td>
      <td class="px-2 py-2 year-col-2025">${typeof item.lastYearValue === "number" && Number.isFinite(item.lastYearValue) ? item.lastYearValue.toFixed(2) : "-"}</td>
      <td class="px-2 py-2 year-col-2024">${typeof item.y2024 === "number" && Number.isFinite(item.y2024) ? item.y2024.toFixed(2) : "-"}</td>
      <td class="px-2 py-2 year-col-2023">${typeof item.y2023 === "number" && Number.isFinite(item.y2023) ? item.y2023.toFixed(2) : "-"}</td>
      <td class="px-2 py-2 bg-sky-50 font-semibold text-sky-900">${typeof item.trendCutoff === "number" && Number.isFinite(item.trendCutoff) ? item.trendCutoff.toFixed(2) : "-"}</td>
      <td class="px-2 py-2">${formatGap(item.gapFromLastYear, state.mode)}</td>
      <td class="px-2 py-2">${item.probability.toFixed(1)}%</td>
      <td class="px-2 py-2">${item.trendProbability.toFixed(1)}%</td>
      <td class="px-2 py-2">
        <div class="flex gap-1">
          <button class="rounded bg-slate-200 px-2 py-1 text-xs" data-move-key="${key}" data-move-dir="up">Up</button>
          <button class="rounded bg-slate-200 px-2 py-1 text-xs" data-move-key="${key}" data-move-dir="down">Down</button>
        </div>
      </td>
    `;
    elements.shortlistBody.appendChild(tr);

    if (elements.shortlistCards) {
      const card = document.createElement("div");
      card.className = "rounded-xl border border-slate-200 bg-slate-50 p-3";
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-sm font-semibold">#${item.choiceOrder || "-"} ${item.college_display}</div>
            <div class="text-xs text-slate-600">${item.branch}</div>
          </div>
          <div class="flex gap-1">
            <button class="rounded bg-slate-200 px-2 py-1 text-xs" data-move-key="${key}" data-move-dir="up">Up</button>
            <button class="rounded bg-slate-200 px-2 py-1 text-xs" data-move-key="${key}" data-move-dir="down">Down</button>
          </div>
        </div>
        <div class="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-700">
          <div><span class="font-semibold">College Code:</span> ${item.college_code}</div>
          <div><span class="font-semibold">Branch Code:</span> ${item.branch_code}</div>
          <div><span class="font-semibold">City:</span> ${item.city}</div>
          <div><span class="font-semibold">Prob:</span> ${item.probability.toFixed(1)}%</div>
          <div><span class="font-semibold">Ref:</span> ${item.referenceCutoff.toFixed(2)}</div>
          <div><span class="font-semibold text-sky-900">Projected 2026:</span> <span class="font-semibold text-sky-900">${typeof item.trendCutoff === "number" && Number.isFinite(item.trendCutoff) ? item.trendCutoff.toFixed(2) : "-"}</span></div>
          <div><span class="font-semibold">Forecast Probability:</span> ${item.trendProbability.toFixed(1)}%</div>
          <div><span class="font-semibold">Gap:</span> ${formatGap(item.gapFromLastYear, state.mode)}</div>
        </div>
      `;
      elements.shortlistCards.appendChild(card);
    }
  }

  applyYearColumnVisibility([...state.selectedYears]);
}

function addSelectedToShortlist() {
  const selected = [...document.querySelectorAll("input[data-rec-index]:checked")];
  if (!selected.length) {
    alert("Select at least one recommendation.");
    return;
  }

  const maxSize = Number(elements.shortlistLimit.value || 200);
  for (const checkbox of selected) {
    const idx = Number(checkbox.getAttribute("data-rec-index"));
    const item = state.visibleRecommendations[idx];
    const key = shortlistKey(item);

    if (state.shortlist.has(key)) {
      continue;
    }

    if (state.shortlist.size >= maxSize) {
      alert(`Shortlist limit reached (${maxSize}).`);
      break;
    }

    state.shortlist.set(key, {
      ...item,
      choiceOrder: getNextChoiceOrder(),
    });
  }

  renderShortlist();
}

function csvEscape(value) {
  const text = String(value ?? "");
  if (text.includes(",") || text.includes("\n") || text.includes('"')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function downloadShortlistCsv() {
  const rows = getOrderedShortlistItems();
  if (!rows.length) {
    alert("Shortlist is empty.");
    return;
  }

  const headers = [
    "college_code",
    "college_name",
    "college_display",
    "college",
    "city",
    "branch_code",
    "branch",
    "reference_cutoff",
    "cutoff_2025",
    "cutoff_2024",
    "cutoff_2023",
    "trend_2026_cutoff",
    "gap_vs_2025",
    "probability",
    "trend_probability",
    "choice_order",
  ];
  const lines = [headers.join(",")];

  for (const row of rows) {
    const values = [
      row.college_code,
      row.college_name,
      row.college_display,
      row.college,
      row.city,
      row.branch_code,
      row.branch,
      row.referenceCutoff.toFixed(2),
      typeof row.lastYearValue === "number" && Number.isFinite(row.lastYearValue) ? row.lastYearValue.toFixed(2) : "",
      typeof row.y2024 === "number" && Number.isFinite(row.y2024) ? row.y2024.toFixed(2) : "",
      typeof row.y2023 === "number" && Number.isFinite(row.y2023) ? row.y2023.toFixed(2) : "",
      typeof row.trendCutoff === "number" && Number.isFinite(row.trendCutoff) ? row.trendCutoff.toFixed(2) : "",
      typeof row.gapFromLastYear === "number" && Number.isFinite(row.gapFromLastYear) ? row.gapFromLastYear.toFixed(2) : "",
      row.probability.toFixed(1),
      row.trendProbability.toFixed(1),
      row.choiceOrder || "",
    ];
    lines.push(values.map(csvEscape).join(","));
  }

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "tnea_2026_choice_shortlist.csv";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function wireEvents() {
  scheduleRecalc = debounce(calculateRecommendations, 180);

  elements.modeSwitch.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mode]");
    if (!button) return;

    state.mode = button.getAttribute("data-mode");

    for (const item of elements.modeSwitch.querySelectorAll("button[data-mode]")) {
      if (item === button) {
        item.className = "rounded-md bg-slate-900 px-3 py-2 text-white";
      } else {
        item.className = "rounded-md px-3 py-2 text-slate-700";
      }
    }

    if (state.mode === "rank") {
      elements.userValueLabel.textContent = "Your Expected Rank";
      elements.userValue.min = "1";
      elements.userValue.max = "500000";
      elements.userValue.step = "1";
      elements.userValue.value = "50000";
    } else {
      elements.userValueLabel.textContent = "Your Cutoff Mark";
      elements.userValue.min = "0";
      elements.userValue.max = "200";
      elements.userValue.step = "0.25";
      elements.userValue.value = "175";
    }

    scheduleRecalc();
  });

  const debouncedFilterRender = debounce(renderAllFilterLists, 180);
  elements.citySearch.addEventListener("input", debouncedFilterRender);
  elements.courseSearch.addEventListener("input", debouncedFilterRender);
  elements.collegeSearch.addEventListener("input", debouncedFilterRender);

  elements.userValue.addEventListener("input", scheduleRecalc);
  elements.caste.addEventListener("change", scheduleRecalc);
  elements.rankingStyle.addEventListener("change", scheduleRecalc);
  elements.minProbability.addEventListener("input", scheduleRecalc);
  elements.resultLimit.addEventListener("input", scheduleRecalc);

  const debouncedGridRender = debounce(renderRecommendations, 120);
  elements.gridSearch?.addEventListener("input", debouncedGridRender);
  elements.gridMinProb?.addEventListener("input", debouncedGridRender);
  elements.gridMaxProb?.addEventListener("input", debouncedGridRender);

  elements.runFilter.addEventListener("click", calculateRecommendations);
  elements.addSelected.addEventListener("click", addSelectedToShortlist);

  elements.shortlistLimit.addEventListener("change", () => {
    const maxSize = Number(elements.shortlistLimit.value || 200);
    while (state.shortlist.size > maxSize) {
      const oldestKey = state.shortlist.keys().next().value;
      state.shortlist.delete(oldestKey);
    }
    renderShortlist();
  });

  elements.clearShortlist.addEventListener("click", () => {
    state.shortlist.clear();
    renderShortlist();
  });

  elements.shortlistBody.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-move-key][data-move-dir]");
    if (!button) return;
    const key = button.getAttribute("data-move-key");
    const direction = button.getAttribute("data-move-dir");
    moveShortlistItem(key, direction);
  });

  elements.shortlistCards?.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-move-key][data-move-dir]");
    if (!button) return;
    const key = button.getAttribute("data-move-key");
    const direction = button.getAttribute("data-move-dir");
    moveShortlistItem(key, direction);
  });

  elements.downloadShortlist.addEventListener("click", downloadShortlistCsv);
}

async function bootstrap() {
  const response = await fetch("data/dataset.json", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Unable to load dataset: ${response.status}`);
  }

  state.data = await response.json();

  state.data.meta.years_used.forEach((year) => state.selectedYears.add(year));

  for (const caste of state.data.castes) {
    const option = document.createElement("option");
    option.value = caste;
    option.textContent = caste;
    elements.caste.appendChild(option);
  }

  // Build all expensive normalized indexes once to keep filter interactions fast.
  buildCollegeIndex();
  buildPrecomputedIndexes();
  renderGridBandFilters();

  renderYears();
  renderAllFilterLists();
  wireEvents();
  calculateRecommendations();
}

bootstrap().catch((error) => {
  console.error(error);
  elements.resultSummary.textContent = `Error: ${error.message}`;
});
