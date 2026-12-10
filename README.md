# clutch5-broadcasts

Public, data-only repository for the Clutch5 app's broadcast listings: which
US television network or streaming service shows a game, with a link to the
official source that says so.

## What is here
- `data/latest.json`: the rows the app reads (team names, kickoff time, network
  names, the source URL, the date it was checked). Nothing else.
- `data/runs.md`: one log line per daily research run.
- `kit/`: a small standalone checker plus the public lists it checks against
  (team names, network names, permitted sources). Generated from the app.
- `TASK.md`: the instructions the daily research task follows.

## What is not here
No application code, no credentials or keys, no user data, no quoted text,
logos or images from any source.

## Sources
Rows may only cite sources listed in `kit/sources.json`. A source is listed
only after its terms of use were reviewed and found to permit this use, or
its owner gave written permission. Being a public press room is not treated
as permission. The list is currently **empty**, so the research task collects
nothing and the file stays empty.

## Use
The data is published for the Clutch5 app. No licence is granted to anyone
else. If you represent a source and want a row corrected or removed, open an
issue.
