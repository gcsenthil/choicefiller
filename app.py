import re
from pathlib import Path

import numpy as np
import pandas as pd
import streamlit as st


DATA_DIR = Path("tnea_data")
YEARS = [2021, 2022, 2023, 2024, 2025]
CATEGORIES = ["OC", "BC", "MBC", "SC", "BCM", "SCA", "ST"]
KEY_COLS = ["college_code", "college", "branch_code", "branch"]


def extract_city(college_name: str) -> str:
    if not isinstance(college_name, str) or not college_name.strip():
        return "Unknown"

    clean = re.sub(r"\b\d{6}\b", "", college_name)
    parts = [p.strip(" -") for p in clean.split(",") if p.strip()]
    if not parts:
        return "Unknown"

    for part in reversed(parts):
        part = re.sub(r"\s+", " ", part).strip()
        if not part:
            continue
        if "District" in part:
            return part.replace("District", "").strip()
        return part

    return "Unknown"


@st.cache_data(show_spinner=False)
def load_mode_data(mode: str) -> dict[int, pd.DataFrame]:
    data = {}
    for year in YEARS:
        file_path = DATA_DIR / f"tnea_{mode}_{year}.csv"
        if not file_path.exists():
            continue

        df = pd.read_csv(file_path)
        for cat in CATEGORIES:
            if cat in df.columns:
                df[cat] = pd.to_numeric(df[cat], errors="coerce")

        df["city"] = df["college"].apply(extract_city)
        data[year] = df

    return data


def compute_year_weights(selected_years: list[int]) -> dict[int, float]:
    ordered = sorted(selected_years)
    if not ordered:
        return {}

    min_year = ordered[0]
    raw = {year: float(year - min_year + 1) for year in ordered}

    # Extra emphasis on latest year for 2026 planning.
    if 2025 in raw:
        raw[2025] *= 1.4

    total = sum(raw.values())
    return {year: value / total for year, value in raw.items()}


def chance_band(probability: float) -> str:
    if probability >= 85:
        return "High"
    if probability >= 65:
        return "Good"
    if probability >= 40:
        return "Moderate"
    if probability >= 20:
        return "Low"
    return "Very Low"


def project_cutoff(
    base_df: pd.DataFrame,
    yearly_data: dict[int, pd.DataFrame],
    caste: str,
    selected_years: list[int],
) -> pd.DataFrame:
    merged = base_df.copy()
    weights = compute_year_weights(selected_years)

    cutoff_cols = []
    for year in selected_years:
        ydf = yearly_data[year][KEY_COLS + [caste]].rename(columns={caste: f"cutoff_{year}"})
        merged = merged.merge(ydf, on=KEY_COLS, how="left")
        cutoff_cols.append((year, f"cutoff_{year}"))

    numerator = 0.0
    denominator = 0.0
    for year, col in cutoff_cols:
        w = weights[year]
        numerator += merged[col].fillna(0) * w
        denominator += np.where(merged[col].notna(), w, 0)

    merged["projected_cutoff_2026"] = np.where(denominator > 0, numerator / denominator, np.nan)
    merged = merged[merged["projected_cutoff_2026"].notna()].copy()

    return merged


def score_probability(df: pd.DataFrame, mode: str, user_value: float) -> pd.DataFrame:
    out = df.copy()
    projected = out["projected_cutoff_2026"]

    if mode == "rank":
        delta = projected - user_value
        scale = (projected * 0.08).clip(lower=800, upper=9000)
        probability = 100 / (1 + np.exp(-(delta / scale)))

        # Lower closing rank is more competitive (better college quality proxy).
        quality = (1 - projected.rank(pct=True, ascending=True)).clip(lower=0, upper=1) * 100
    else:
        delta = user_value - projected
        scale = 1.8
        probability = 100 / (1 + np.exp(-(delta / scale)))

        # Higher closing mark is more competitive (better college quality proxy).
        quality = projected.rank(pct=True, ascending=True).clip(lower=0, upper=1) * 100

    out["probability"] = probability.clip(lower=0, upper=100)
    out["quality_score"] = quality
    out["balanced_score"] = out["probability"] * 0.65 + out["quality_score"] * 0.35
    out["chance_band"] = out["probability"].apply(chance_band)
    return out


def apply_filters(
    df: pd.DataFrame,
    selected_cities: list[str],
    selected_courses: list[str],
    selected_colleges: list[str],
) -> pd.DataFrame:
    out = df.copy()

    if selected_cities:
        out = out[out["city"].isin(selected_cities)]

    if selected_courses:
        out = out[out["branch"].isin(selected_courses)]

    if selected_colleges:
        out = out[out["college"].isin(selected_colleges)]

    return out


def init_shortlist() -> None:
    if "shortlist" not in st.session_state:
        st.session_state.shortlist = pd.DataFrame()


st.set_page_config(page_title="TNEA 2026 Choice Filling Assistant", page_icon="🎓", layout="wide")

st.markdown(
    """
    <style>
      .main {
        background: radial-gradient(circle at 10% 10%, #e9f7ff 0%, #ffffff 42%),
                    radial-gradient(circle at 95% 0%, #fff7e6 0%, #ffffff 40%);
      }
      .block-container {
        padding-top: 1.1rem;
        padding-bottom: 1.2rem;
      }
      .headline {
        font-size: 2rem;
        font-weight: 700;
        letter-spacing: 0.2px;
        margin-bottom: 0.2rem;
      }
      .subline {
        color: #4f5f6b;
        margin-bottom: 1rem;
      }
    </style>
    """,
    unsafe_allow_html=True,
)

st.markdown('<div class="headline">TNEA 2026 Counselling Choice Filling Assistant</div>', unsafe_allow_html=True)
st.markdown(
    '<div class="subline">Filter by caste, city, college, and course. Estimate your admission probability and build a downloadable shortlist of up to 200 choices.</div>',
    unsafe_allow_html=True,
)

init_shortlist()

mode_label = st.radio("Prediction input type", ["Rank", "Mark"], horizontal=True)
mode = "rank" if mode_label == "Rank" else "mark"
mode_data = load_mode_data(mode)

if not mode_data:
    st.error("No data files found in tnea_data folder.")
    st.stop()

if 2025 not in mode_data:
    st.error("2025 data is required for 2026 projection but not found.")
    st.stop()

base_df = mode_data[2025][KEY_COLS + ["city"]].drop_duplicates().copy()
cities = sorted(base_df["city"].dropna().unique().tolist())
all_courses = sorted(mode_data[2025]["branch"].dropna().unique().tolist())
all_colleges = sorted(mode_data[2025]["college"].dropna().unique().tolist())
available_years = sorted(mode_data.keys())

with st.sidebar:
    st.header("Filters")

    selected_years = st.multiselect(
        "Years to estimate 2026 cutoff",
        options=available_years,
        default=[year for year in [2023, 2024, 2025] if year in available_years],
        help="Prediction uses weighted historical closing cutoff. 2025 is given extra weight.",
    )

    if not selected_years:
        st.warning("Select at least one year.")
        st.stop()

    caste = st.selectbox("Community / Caste", CATEGORIES, index=0)

    if mode == "rank":
        user_value = st.number_input("Your expected rank", min_value=1, max_value=500000, value=50000, step=100)
    else:
        user_value = st.number_input("Your cutoff mark", min_value=0.0, max_value=200.0, value=175.0, step=0.25)

    selected_cities = st.multiselect(
        "City / Place (empty = all)",
        options=cities,
        default=[],
    )

    selected_courses = st.multiselect(
        "Courses (empty = all)",
        options=all_courses,
        default=[],
    )

    selected_colleges = st.multiselect(
        "Colleges (empty = all)",
        options=all_colleges,
        default=[],
    )

    choice_limit = st.select_slider("Max shortlist size", options=[50, 75, 100, 125, 150, 175, 200], value=200)
    result_limit = st.slider("Show top recommendations", min_value=25, max_value=200, value=100, step=5)
    min_probability = st.slider("Minimum probability (%)", min_value=0, max_value=100, value=5, step=5)

    ranking_style = st.selectbox(
        "Ranking style",
        ["Balanced", "Best Chance (Safe)", "Top Colleges (Ambitious)"],
    )

filtered_base = apply_filters(base_df, selected_cities, selected_courses, selected_colleges)
if filtered_base.empty:
    st.warning("No records match the selected filters. Try clearing some filters.")
    st.stop()

projected = project_cutoff(filtered_base, mode_data, caste, selected_years)
scored = score_probability(projected, mode, float(user_value))
scored = scored[scored["probability"] >= min_probability].copy()

if scored.empty:
    st.warning("No records after probability filter. Reduce minimum probability.")
    st.stop()

if ranking_style == "Balanced":
    ranked = scored.sort_values(["balanced_score", "probability"], ascending=False)
elif ranking_style == "Best Chance (Safe)":
    ranked = scored.sort_values(["probability", "projected_cutoff_2026"], ascending=[False, mode == "rank"])
else:
    ranked = scored.sort_values(["quality_score", "probability"], ascending=False)

recommended = ranked.head(result_limit).copy()

st.caption(
    f"Filtered options: {len(scored)} | Showing top {len(recommended)} | Years used: {', '.join(map(str, selected_years))}"
)

k1, k2, k3 = st.columns(3)
k1.metric("High chance options", int((recommended["chance_band"] == "High").sum()))
k2.metric("Good chance options", int((recommended["chance_band"] == "Good").sum()))
k3.metric("Average probability", f"{recommended['probability'].mean():.1f}%")

view_cols = [
    "college_code",
    "college",
    "city",
    "branch",
    "projected_cutoff_2026",
    "probability",
    "chance_band",
]

display_df = recommended[view_cols].copy()
display_df.insert(0, "Pick", False)

display_df = st.data_editor(
    display_df,
    hide_index=True,
    use_container_width=True,
    column_config={
        "Pick": st.column_config.CheckboxColumn(help="Select row to add to shortlist"),
        "projected_cutoff_2026": st.column_config.NumberColumn(format="%.2f"),
        "probability": st.column_config.NumberColumn(format="%.1f%%"),
    },
    disabled=[c for c in display_df.columns if c != "Pick"],
)

c1, c2, c3 = st.columns([1, 1, 2])
add_clicked = c1.button("Add selected to shortlist", type="primary")
clear_clicked = c2.button("Clear shortlist")

if clear_clicked:
    st.session_state.shortlist = pd.DataFrame()

if add_clicked:
    selected_rows = display_df[display_df["Pick"]].drop(columns=["Pick"])
    if selected_rows.empty:
        st.info("Select at least one row using Pick before adding.")
    else:
        existing = st.session_state.shortlist.copy()
        combined = pd.concat([existing, selected_rows], ignore_index=True)
        combined = combined.drop_duplicates(subset=["college_code", "college", "branch"], keep="first")

        if len(combined) > choice_limit:
            combined = combined.head(choice_limit)
            st.warning(f"Shortlist capped at {choice_limit} options.")

        st.session_state.shortlist = combined

st.subheader("Your Choice Filling Shortlist")
shortlist = st.session_state.shortlist

if shortlist.empty:
    st.info("No colleges selected yet. Pick rows above and add to shortlist.")
else:
    st.dataframe(shortlist, use_container_width=True, hide_index=True)

    csv_data = shortlist.to_csv(index=False).encode("utf-8")
    st.download_button(
        "Download shortlist CSV",
        data=csv_data,
        file_name="tnea_2026_choice_shortlist.csv",
        mime="text/csv",
    )

st.markdown("---")
st.markdown(
    """
    Notes:
    - Probability is an estimate based on historical closing cutoffs, not a guarantee.
    - Use this tool to create Safe, Balanced, and Ambitious mixes in your final counselling choice list.
    - If no course or college is selected in filters, all options are included.
    """
)
