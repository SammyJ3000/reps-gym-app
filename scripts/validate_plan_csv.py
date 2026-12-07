#!/usr/bin/env python3
"""Validate a workout plan CSV against the app's import
parser.

Mirrors parseCSV() in index.html. The app silently skips rows it can't read,
so a malformed file imports as a partial plan instead of failing. This catches
that before it happens.

Usage:
    python3 scripts/validate_plan_csv.py examples/starter-programme.csv

Exit codes: 0 clean, 1 errors found, 2 file problem.
"""

import csv
import sys
from collections import defaultdict

DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday",
        "Friday", "Saturday", "Sunday"]
HEADER_WORDS = {"day", "week", "session"}
DAY_ABBREVS = {"mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun"}


def is_int(value):
    try:
        int(value)
        return True
    except (TypeError, ValueError):
        return False


def parse(path):
    """Return (plan, errors, warnings). plan is {week: {day: [exercise dicts]}}."""
    with open(path, encoding="utf-8-sig") as handle:
        lines = handle.read().strip().splitlines()

    plan = defaultdict(lambda: defaultdict(list))
    errors, warnings = [], []
    has_week_column = None

    for lineno, raw in enumerate(lines, start=1):
        if not raw.strip():
            continue

        # Same rules as the app: "quoted, fields" may contain commas.
        parts = [p.strip() for p in next(csv.reader([raw]))]

        if len(parts) < 4:
            errors.append(
                f"line {lineno}: only {len(parts)} column(s), need at least 4. "
                f"This row would be skipped silently. -> {raw.strip()!r}"
            )
            continue

        row_has_week = is_int(parts[0])

        if row_has_week:
            week, day, exercise, sets, reps = parts[0], parts[1], parts[2], parts[3], parts[4] if len(parts) > 4 else ""
            weight = parts[5] if len(parts) > 5 else ""
            if len(parts) < 5:
                errors.append(
                    f"line {lineno}: has a Week column but only {len(parts)} fields, "
                    f"need Week,Day,Exercise,Sets,Reps. -> {raw.strip()!r}"
                )
                continue
        else:
            week = "1"
            day, exercise, sets, reps = parts[0], parts[1], parts[2], parts[3]
            weight = parts[4] if len(parts) > 4 else ""

        # Header row: the parser skips these, so do the same without complaining.
        if day.lower() in HEADER_WORDS or parts[0].lower() in HEADER_WORDS:
            continue

        if has_week_column is None:
            has_week_column = row_has_week
        elif has_week_column != row_has_week:
            warnings.append(
                f"line {lineno}: mixes rows with and without a Week column. "
                f"Rows without one default to week 1."
            )

        # The Day column is a session name ("Chest", "Push", "Legs A"). Weekday names
        # still work but aren't required: since v4 sessions aren't tied to days.
        if not day:
            errors.append(f"line {lineno}: session name (Day column) is empty. -> {raw.strip()!r}")
            continue
        day_key = next((d for d in DAYS if d.lower() == day.lower()), day[0].upper() + day[1:])
        if day.lower() in DAY_ABBREVS:
            warnings.append(f"line {lineno}: {day!r} looks like a shortened weekday. It will be a session called {day_key!r}.")

        if not is_int(sets) or int(sets) <= 0:
            errors.append(f"line {lineno}: Sets is {sets!r}, needs a positive whole number.")
            continue
        if not is_int(reps) or int(reps) <= 0:
            errors.append(f"line {lineno}: Reps is {reps!r}, needs a positive whole number.")
            continue

        if not exercise:
            errors.append(f"line {lineno}: exercise name is empty.")
            continue

        plan[str(int(week))][day_key].append({
            "exercise": exercise,
            "sets": int(sets),
            "reps": int(reps),
            "weight": weight,
        })

    return plan, errors, warnings


def check_weeks(plan, warnings):
    if not plan:
        return
    numbers = sorted(int(w) for w in plan)
    expected = set(range(1, max(numbers) + 1))
    missing = sorted(expected - set(numbers))
    if missing:
        warnings.append(
            "missing week(s) " + ", ".join(str(m) for m in missing) +
            ". Those weeks will show as empty in the app."
        )
    if numbers and numbers[0] != 1:
        warnings.append(f"plan starts at week {numbers[0]}, not week 1.")


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2

    path = sys.argv[1]
    try:
        plan, errors, warnings = parse(path)
    except FileNotFoundError:
        print(f"No file at {path}")
        return 2
    except UnicodeDecodeError:
        print(f"{path} isn't readable as text. Export it as CSV, not xlsx.")
        return 2

    check_weeks(plan, warnings)

    if plan:
        print(f"\n{path}")
        print(f"{len(plan)} week(s) parsed\n")
        for week in sorted(plan, key=int):
            days = plan[week]
            total = sum(len(v) for v in days.values())
            print(f"  Week {week} — {len(days)} session(s), {total} exercise(s)")
            for day in days:
                names = ", ".join(e["exercise"] for e in days[day])
                print(f"    {day:<10} {len(days[day])}  {names}")
        print()
    else:
        print(f"\n{path}: nothing parsed. The app would reject this file.\n")

    for warning in warnings:
        print(f"  warning: {warning}")
    for error in errors:
        print(f"  error:   {error}")

    if errors:
        print(f"\n{len(errors)} error(s). Fix these before importing.\n")
        return 1
    if not plan:
        return 1

    print("Valid. Safe to import.\n" if not warnings else "Valid, with warnings above.\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
