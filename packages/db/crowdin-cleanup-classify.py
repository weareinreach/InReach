#!/usr/bin/env python3
"""
Local-only helper, not for commit as part of any migration.

Classifies every Crowdin string (by crowdinId) from the exports produced by
crowdin-cleanup-export.sql (prod.csv / dev.csv / local.csv) into KEEP / HIDE / DELETE,
per the 2026-11-27 stakeholder-approved rule:
  - Unpublished orgs stay HIDDEN in Crowdin (isHidden), not deleted.
  - Only Deleted entities, or Orgs unpublished with reason UNRESPONSIVE/UNAFFIRMING,
    get a hard delete.
  - OrgLocation/OrgService have no "reason" field, so for them: deleted -> delete,
    unpublished (no reason) -> hide.

Decision source: prod is authoritative. For a given crowdinId, if it appears in
prod.csv, prod's rows (and ONLY prod's rows) decide the action. A crowdinId that
does NOT appear in prod at all is not needed in Crowdin regardless of its dev/local
status, so it's always DELETE - dev/local are only consulted to report which entity
the now-removable string came from, not to decide KEEP/HIDE for it.

A single crowdinId can be attached to more than one entity (a shared OrgPhone/OrgEmail/
OrgWebsite linked to an org, a location, and/or a service at once) - 18% of prod
crowdinIds are like this, and a third of THOSE have mixed publish status across their
attachments. So the action is computed per crowdinId across ALL of its attachments in
the chosen source, not per row:
  - If ANY attachment is published (and not deleted) -> KEEP (string is live somewhere).
  - Else if ALL attachments are delete-eligible -> DELETE.
  - Else -> HIDE (safe default; reversible, unlike delete).

Output: a CSV with one row per crowdinId (action, source env used, attachment summary)
and a printed summary of counts, plus how many crowdinIds only exist in dev/local.
"""
import argparse
import csv
from collections import defaultdict
from pathlib import Path

DELETE_REASONS = {"UNRESPONSIVE", "UNAFFIRMING"}


def load(path):
    rows_by_cid = defaultdict(list)
    if not path.exists():
        return rows_by_cid
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            cid = row["tk_crowdin_id"]
            if cid and cid != "NULL":
                rows_by_cid[cid].append(row)
    return rows_by_cid


def is_delete_eligible(row):
    if row["deleted"] == "True":
        return True
    if row["entity_type"] == "Organization" and row["reason"] in DELETE_REASONS:
        return True
    return False


def is_published(row):
    return row["published"] == "True" and row["deleted"] != "True"


def classify(rows):
    if any(is_published(r) for r in rows):
        return "KEEP"
    if all(is_delete_eligible(r) for r in rows):
        return "DELETE"
    return "HIDE"


def attachment_summary(rows):
    parts = []
    for r in rows:
        parts.append(
            f"{r['entity_type']}:{r['entity_id']}:{r['slot']}"
            f"(pub={r['published']},del={r['deleted']},reason={r['reason']})"
        )
    return "; ".join(parts)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prod", default=str(Path.home() / "Downloads" / "prod.csv"))
    ap.add_argument("--dev", default=str(Path.home() / "Downloads" / "dev.csv"))
    ap.add_argument("--local", default=str(Path.home() / "Downloads" / "local.csv"))
    ap.add_argument(
        "--out",
        default=str(Path.home() / "Downloads" / "crowdin-cleanup-classification.csv"),
    )
    args = ap.parse_args()

    prod = load(Path(args.prod))
    dev = load(Path(args.dev))
    local = load(Path(args.local))

    all_cids = set(prod) | set(dev) | set(local)

    counts = defaultdict(int)
    source_counts = defaultdict(int)
    out_rows = []

    for cid in sorted(all_cids):
        if cid in prod:
            source, rows = "prod", prod[cid]
            action = classify(rows)
        else:
            # Not in prod at all -> not needed in Crowdin, regardless of dev/local status.
            source, rows = ("dev", dev[cid]) if cid in dev else ("local", local[cid])
            action = "DELETE"

        counts[action] += 1
        source_counts[source] += 1

        out_rows.append(
            {
                "crowdinId": cid,
                "action": action,
                "source_env": source,
                "attachment_count": len(rows),
                "attachments": attachment_summary(rows),
            }
        )

    out_path = Path(args.out)
    with out_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(
            f,
            fieldnames=["crowdinId", "action", "source_env", "attachment_count", "attachments"],
        )
        w.writeheader()
        w.writerows(out_rows)

    print(f"Total distinct crowdinIds across all three envs: {len(all_cids)}")
    print(f"  from prod:  {source_counts['prod']}")
    print(f"  from dev only (not in prod):   {source_counts['dev']}")
    print(f"  from local only (not in prod/dev): {source_counts['local']}")
    print()
    print("Action breakdown:")
    for action in ("KEEP", "HIDE", "DELETE"):
        print(f"  {action}: {counts[action]}")
    print()
    print(f"Full classification written to: {out_path}")


if __name__ == "__main__":
    main()
