import csv
import os


FOLDER = "tnea_data"

import csv
import json
import re
from pathlib import Path

import pandas as pd


DATA_FOLDER = Path("tnea_data")
OUTPUT_FOLDER = Path("source")
DOCS_DATA_FOLDER = Path("docs") / "data"
CUTOFF_FALLBACK_FOLDER = Path("source")

YEARS = [2021, 2022, 2023, 2024, 2025]
WEB_YEARS = [2023, 2024, 2025]

CATEGORIES = ["OC", "BC", "MBC", "SC", "BCM", "SCA", "ST"]
KEY_COLS = ["college_code", "college", "branch_code", "branch"]
MERGE_KEYS = ["college_code", "branch_code"]


def extract_city(college_name: str) -> str:
    if not isinstance(college_name, str) or not college_name.strip():
        return "Unknown"

    clean = re.sub(r"\b\d{6}\b", "", college_name)
    parts = [part.strip(" -") for part in clean.split(",") if part.strip()]
    if not parts:
        return "Unknown"

    for part in reversed(parts):
        compact = re.sub(r"\s+", " ", part).strip()
        if not compact:
            continue
        if "District" in compact:
            return compact.replace("District", "").strip()
        return compact

    return "Unknown"


def college_name_only(college_field: str) -> str:
    if not isinstance(college_field, str) or not college_field.strip():
        return "Unknown"
    return college_field.split(",", 1)[0].strip()


def is_all_caps_label(text: str) -> bool:
    letters = [char for char in text if char.isalpha()]
    if not letters:
        return False
    return text == text.upper()


def pick_canonical_course_name(names: list[str]) -> str:
    cleaned = []
    seen = set()
    for name in names:
        value = re.sub(r"\s+", " ", str(name)).strip()
        if not value:
            continue
        key = value.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(value)

    if not cleaned:
        return "Unknown Course"

    def score(label: str) -> tuple[int, int]:
        # Prefer mixed case labels, then shorter readable labels.
        mixed_case_bonus = 0 if is_all_caps_label(label) else 1
        return (mixed_case_bonus, -len(label))

    cleaned.sort(key=score, reverse=True)
    return cleaned[0]


def is_rank_row(row: dict) -> bool:
    values = []
    for category in CATEGORIES:
        value = row.get(category, "")
        try:
            if value != "":
                values.append(float(value))
        except ValueError:
            continue

    if not values:
        return False

    # Marks are on a 0-200 scale; higher values indicate rank datasets.
    return max(values) > 200


def split_year_from_cutoff(year: int) -> None:
    input_file = DATA_FOLDER / f"tnea_cutoffs_{year}.csv"
    if not input_file.exists():
        fallback_file = CUTOFF_FALLBACK_FOLDER / f"tnea_cutoffs_{year}.csv"
        if fallback_file.exists():
            input_file = fallback_file

    mark_file = DATA_FOLDER / f"tnea_mark_{year}.csv"
    rank_file = DATA_FOLDER / f"tnea_rank_{year}.csv"

    if not input_file.exists():
        if mark_file.exists() and rank_file.exists():
            print(f"{year} -> Split skipped (mark/rank files already available)")
        else:
            print(f"[WARN] Missing cutoff file for {year} in tnea_data/ and source/")
        return

    marks = []
    ranks = []

    with input_file.open("r", encoding="utf-8") as file_obj:
        reader = csv.DictReader(file_obj)
        for row in reader:
            if is_rank_row(row):
                ranks.append(row)
            else:
                marks.append(row)

    print(f"{year} -> Marks: {len(marks)} | Ranks: {len(ranks)}")

    if marks:
        with mark_file.open("w", newline="", encoding="utf-8") as file_obj:
            writer = csv.DictWriter(file_obj, fieldnames=marks[0].keys())
            writer.writeheader()
            writer.writerows(marks)

    if ranks:
        with rank_file.open("w", newline="", encoding="utf-8") as file_obj:
            writer = csv.DictWriter(file_obj, fieldnames=ranks[0].keys())
            writer.writeheader()
            writer.writerows(ranks)


def read_mode_year(mode: str, year: int) -> pd.DataFrame:
    file_path = DATA_FOLDER / f"tnea_{mode}_{year}.csv"
    if not file_path.exists():
        return pd.DataFrame()

    frame = pd.read_csv(file_path)
    for category in CATEGORIES:
        if category in frame.columns:
            frame[category] = pd.to_numeric(frame[category], errors="coerce")

    return frame


def dedupe_by_codes(frame: pd.DataFrame) -> pd.DataFrame:
    if frame.empty:
        return frame

    work = frame.copy()
    for col in ["college", "branch", "college_code", "branch_code"]:
        if col not in work.columns:
            work[col] = ""

    for key in MERGE_KEYS:
        work[key] = work[key].astype(str).str.strip()

    # Keep the first source occurrence for each college_code + branch_code
    # so generated values match raw input ordering.
    return work.drop_duplicates(subset=MERGE_KEYS, keep="first")


def build_master_lists(rank_2025: pd.DataFrame, mark_2025: pd.DataFrame) -> dict:
    base = pd.concat([rank_2025[KEY_COLS], mark_2025[KEY_COLS]], ignore_index=True)
    base = base.drop_duplicates().copy()

    base["city"] = base["college"].apply(extract_city)
    base["college_name"] = base["college"].apply(college_name_only)

    college_master = (
        base[["college_code", "college_name", "college", "city"]]
        .drop_duplicates(subset=["college_code", "college"])
        .rename(columns={"college": "address"})
        .sort_values(["college_code", "college_name"])
    )

    course_rows = base[["branch_code", "branch"]].dropna().copy()
    grouped = course_rows.groupby("branch_code")["branch"].apply(list).reset_index()
    grouped["branch"] = grouped["branch"].apply(pick_canonical_course_name)
    course_master = grouped.sort_values(["branch", "branch_code"])

    caste_master = pd.DataFrame({"caste_code": CATEGORIES, "display_name": CATEGORIES})

    OUTPUT_FOLDER.mkdir(parents=True, exist_ok=True)
    college_master.to_csv(OUTPUT_FOLDER / "master_colleges.csv", index=False, encoding="utf-8")
    course_master.to_csv(OUTPUT_FOLDER / "master_courses.csv", index=False, encoding="utf-8")
    caste_master.to_csv(OUTPUT_FOLDER / "master_castes.csv", index=False, encoding="utf-8")

    print("[OK] Master files created in source/")

    return {
        "colleges": college_master,
        "courses": course_master,
        "castes": caste_master,
        "base": base,
    }


def build_web_dataset(master_payload: dict) -> None:
    rank_data = {year: dedupe_by_codes(read_mode_year("rank", year)) for year in WEB_YEARS}
    mark_data = {year: dedupe_by_codes(read_mode_year("mark", year)) for year in WEB_YEARS}

    base = dedupe_by_codes(master_payload["base"].copy())
    base["city"] = base["college"].apply(extract_city)

    merged = base.drop_duplicates().copy()

    for mode_name, yearly_frames in [("rank", rank_data), ("mark", mark_data)]:
        for year, frame in yearly_frames.items():
            if frame.empty:
                continue

            subset = frame[MERGE_KEYS + CATEGORIES].copy()
            renamed = {category: f"{mode_name}_{year}_{category}" for category in CATEGORIES}
            subset = subset.rename(columns=renamed)
            merged = merged.merge(subset, on=MERGE_KEYS, how="left")

    records = []
    for _, row in merged.iterrows():
        rank_cutoffs = {}
        mark_cutoffs = {}

        for year in WEB_YEARS:
            rank_year = {}
            mark_year = {}
            for caste in CATEGORIES:
                r_val = row.get(f"rank_{year}_{caste}")
                m_val = row.get(f"mark_{year}_{caste}")
                rank_year[caste] = None if pd.isna(r_val) else float(r_val)
                mark_year[caste] = None if pd.isna(m_val) else float(m_val)

            rank_cutoffs[str(year)] = rank_year
            mark_cutoffs[str(year)] = mark_year

        records.append(
            {
                "college_code": str(row["college_code"]),
                "college": row["college"],
                "college_name": college_name_only(row["college"]),
                "city": row["city"],
                "branch_code": row["branch_code"],
                "branch": row["branch"],
                "cutoffs": {
                    "rank": rank_cutoffs,
                    "mark": mark_cutoffs,
                },
            }
        )

    web_payload = {
        "meta": {
            "generated_for": "TNEA 2026 counselling",
            "years_used": WEB_YEARS,
            "rank_weight_boost_year": 2025,
            "rank_weight_boost": 1.4,
        },
        "castes": CATEGORIES,
        "colleges": master_payload["colleges"].to_dict(orient="records"),
        "courses": master_payload["courses"].to_dict(orient="records"),
        "records": records,
    }

    DOCS_DATA_FOLDER.mkdir(parents=True, exist_ok=True)
    output_path = DOCS_DATA_FOLDER / "dataset.json"
    with output_path.open("w", encoding="utf-8") as file_obj:
        json.dump(web_payload, file_obj, ensure_ascii=False)

    print(f"[OK] Web dataset generated: {output_path}")


def main() -> None:
    print("Splitting yearly cutoffs into mark/rank files...")
    for year in YEARS:
        split_year_from_cutoff(year)

    rank_2025 = read_mode_year("rank", 2025)
    mark_2025 = read_mode_year("mark", 2025)

    if rank_2025.empty or mark_2025.empty:
        raise RuntimeError("2025 rank/mark files are required to build master and web datasets.")

    print("Building master lists...")
    master_payload = build_master_lists(rank_2025, mark_2025)

    print("Building web dataset for UI...")
    build_web_dataset(master_payload)

    print("Done.")


if __name__ == "__main__":
    main()