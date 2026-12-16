#!/usr/bin/env python3
"""
Local-only helper, not for commit as part of any migration.

Scoped specifically to phone-TYPE-label-like Crowdin strings (not descriptions, not org/service
names, not anything else) - the duplicate "Fax"/"Main"/etc. strings left over from before phone type
was normalized to the shared PhoneType reference table.

Workflow:
  1. Take every live Crowdin string (from crowdin-live-vs-db-diff.csv, produced by
     packages/crowdin/scratch-list-database-strings.ts) whose text matches one of the canonical
     PhoneType names (queried live from the DB - see below) - case-insensitive, trimmed.
  2. For each match, look up its crowdinId in prod.csv / dev.csv / local.csv's phone.description rows:
     is it STILL linked to a live OrgPhone.description in any of the three right now?
  3. If yes: report which env(s) it's still linked in, plus that row's entity_type/entity_id/parent_id/
     published/deleted/reason - so you can see the real org/location/service and its status.
  4. If no: flag as fully unlinked everywhere - the entity may still exist, just not via this string.

This does NOT try to determine which environment originally created a string (not reliably possible -
see conversation) - it reports current linkage across all three, which is the actionable question.
"""
import argparse
import csv
from collections import defaultdict
from pathlib import Path

# Queried live from the local DB (packages/db/scratch-get-phone-types.ts) - keep in sync if types change.
PHONE_TYPE_NAMES = {
	'fax', 'hotline/helpline', 'main', 'mobile', 'office', 'other', 'sms', 'toll-free', 'tty', 'whatsapp',
}


def load_live_crowdin(path: Path):
	rows = []
	with path.open(newline='', encoding='utf-8') as f:
		for row in csv.DictReader(f):
			rows.append(row)
	return rows


def load_db_phone_descriptions(path: Path):
	"""crowdinId -> list of rows (slot == phone.description) from one env's export."""
	by_cid = defaultdict(list)
	if not path.exists():
		return by_cid
	with path.open(newline='', encoding='utf-8') as f:
		for row in csv.DictReader(f):
			if row['slot'] == 'phone.description' and row['tk_crowdin_id'] not in ('', 'NULL'):
				by_cid[row['tk_crowdin_id']].append(row)
	return by_cid


def main():
	ap = argparse.ArgumentParser()
	ap.add_argument('--crowdin-diff', default=str(Path.home() / 'Downloads' / 'crowdin-live-vs-db-diff.csv'))
	ap.add_argument('--prod', default=str(Path.home() / 'Downloads' / 'prod.csv'))
	ap.add_argument('--dev', default=str(Path.home() / 'Downloads' / 'dev.csv'))
	ap.add_argument('--local', default=str(Path.home() / 'Downloads' / 'local.csv'))
	ap.add_argument('--out', default=str(Path.home() / 'Downloads' / 'phonetype-string-audit.csv'))
	args = ap.parse_args()

	live = load_live_crowdin(Path(args.crowdin_diff))
	envs = {
		'prod': load_db_phone_descriptions(Path(args.prod)),
		'dev': load_db_phone_descriptions(Path(args.dev)),
		'local': load_db_phone_descriptions(Path(args.local)),
	}

	matches = [row for row in live if row['text'].strip().lower() in PHONE_TYPE_NAMES]
	print(f'Live Crowdin strings whose text matches a phone-type name: {len(matches)} of {len(live)} total')

	out_rows = []
	linked_count = 0
	unlinked_count = 0

	for row in matches:
		cid = row['crowdinId']
		linkages = []
		for env_name, by_cid in envs.items():
			for db_row in by_cid.get(cid, []):
				linkages.append(
					{
						'env': env_name,
						'entity_type': db_row['entity_type'],
						'entity_id': db_row['entity_id'],
						'entity_label': db_row['entity_label'],
						'parent_id': db_row['parent_id'],
						'published': db_row['published'],
						'deleted': db_row['deleted'],
						'reason': db_row['reason'],
					}
				)

		if linkages:
			linked_count += 1
			for link in linkages:
				out_rows.append(
					{
						'crowdinId': cid,
						'text': row['text'],
						'still_linked': 'yes',
						**link,
					}
				)
		else:
			unlinked_count += 1
			out_rows.append(
				{
					'crowdinId': cid,
					'text': row['text'],
					'still_linked': 'no',
					'env': '',
					'entity_type': '',
					'entity_id': '',
					'entity_label': '',
					'parent_id': '',
					'published': '',
					'deleted': '',
					'reason': '',
				}
			)

	out_path = Path(args.out)
	with out_path.open('w', newline='', encoding='utf-8') as f:
		fieldnames = [
			'crowdinId', 'text', 'still_linked', 'env', 'entity_type', 'entity_id', 'entity_label',
			'parent_id', 'published', 'deleted', 'reason',
		]
		w = csv.DictWriter(f, fieldnames=fieldnames)
		w.writeheader()
		w.writerows(out_rows)

	print(f'Still linked to a live phone description in at least one env: {linked_count}')
	print(f'Not linked anywhere (prod, dev, or local): {unlinked_count}')
	print(f'Full detail written to: {out_path}')


if __name__ == '__main__':
	main()
