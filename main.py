import csv
import json
import os

import requests


BASE_URL = "https://tneacutoff.com"
YEARS = ["2021", "2022", "2023", "2024", "2025"]
OUTPUT_FOLDER = "tnea_data"


def get_rsc_payload() -> str:
    session = requests.Session()
    headers = {
        "User-Agent": "Mozilla/5.0",
        "Rsc": "1",
        "Accept": "text/x-component",
    }

    session.get(BASE_URL, headers=headers, timeout=20)
    # Endpoint returns a bundled payload that contains datasets for multiple years.
    response = session.get(
        f"{BASE_URL}/search",
        headers=headers,
        params={"year": "2025", "page": 1},
        timeout=40,
    )
    response.raise_for_status()
    return response.text


def extract_object_around_key(text: str, key: str) -> dict:
    key_idx = text.find(key)
    if key_idx < 0:
        raise ValueError(f"Key not found in payload: {key}")

    start = text.rfind("{", 0, key_idx)
    if start < 0:
        raise ValueError("Unable to locate JSON object start")

    depth = 0
    in_string = False
    escaped = False

    for idx in range(start, len(text)):
        ch = text[idx]

        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue

        if ch == '"':
            in_string = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return json.loads(text[start : idx + 1])

    raise ValueError("Unterminated JSON object in payload")


def normalize_rows(rows: list[dict], year: str) -> list[dict]:
    out = []
    for row in rows:
        out.append(
            {
                "year": year,
                "college_code": row.get("coc"),
                "college": row.get("con"),
                "branch": row.get("brn"),
                "branch_code": row.get("brc"),
                "OC": row.get("OC"),
                "BC": row.get("BC"),
                "MBC": row.get("MBC"),
                "SC": row.get("SC"),
                "BCM": row.get("BCM"),
                "SCA": row.get("SCA"),
                "ST": row.get("ST"),
                "total_seats": row.get("tl"),
                "available_seats": row.get("al"),
            }
        )
    return out


def extract_yearwise_cutoffs(text: str) -> dict[str, list[dict]]:
    block = extract_object_around_key(text, '"yearOptions"')
    year_options = block.get("yearOptions", [])
    cutoff_options = block.get("cutoffOptions", [])
    datasets = block.get("datasets", {})

    if not year_options or not datasets:
        raise ValueError("Missing yearOptions/datasets in payload")

    dataset_prefixes = []
    for option in cutoff_options:
        value = str(option.get("value", "")).strip()
        if value:
            dataset_prefixes.append(value)

    if not dataset_prefixes:
        dataset_prefixes = ["c"]

    out = {}
    for option in year_options:
        year = str(option.get("label", "")).strip()
        value = str(option.get("value", "")).strip()
        if year not in YEARS:
            continue

        combined_rows = []
        for prefix in dataset_prefixes:
            dataset_key = f"{prefix}{value}"
            rows = datasets.get(dataset_key, [])
            if not isinstance(rows, list) or not rows:
                print(f"[WARN] No rows for year {year} ({dataset_key})")
                continue

            combined_rows.extend(normalize_rows(rows, year))

        out[year] = combined_rows

    return out


def save_csv(data: list[dict], year: str) -> None:
    if not os.path.exists(OUTPUT_FOLDER):
        os.makedirs(OUTPUT_FOLDER)

    filename = f"{OUTPUT_FOLDER}/tnea_cutoffs_{year}.csv"
    with open(filename, "w", newline="", encoding="utf-8") as file_obj:
        writer = csv.DictWriter(file_obj, fieldnames=data[0].keys())
        writer.writeheader()
        writer.writerows(data)

    print("Saved:", filename)


def main() -> None:
    try:
        raw = get_rsc_payload()
        yearwise = extract_yearwise_cutoffs(raw)

        for year in YEARS:
            rows = yearwise.get(year, [])
            print(year, "records:", len(rows))
            if rows:
                save_csv(rows, year)
            else:
                print(f"[WARN] Skipped year {year}: no data extracted")

    except Exception as exc:
        print("Fatal error:", exc)


if __name__ == "__main__":
    main()