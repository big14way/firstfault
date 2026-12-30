# Firstfault

Firstfault tells an engineer the first step where a failed agent run went wrong and the working run it split from. Every finding is a TrajectDB query you can rerun.

Built for Future AGI Hacks, Track 4 (Best use of TrajectDB).

## Status

Work in progress. What runs today:

- Reads recorded runs as TrajectDB spans, OpenTelemetry JSON, or plain lists of steps or chat messages, and loads them into TrajectDB.
- Checks each run with rules that need only what every recorder keeps (step order, names, status, error text): a tool that fails and never recovers, a retry loop, an action taken before the checks that good runs of the same agent always make first, a run that reports success anyway.
- Picks the nearest good run and shows where the two split, with the `DIFF TRAJECTORIES` query.
- Says nothing about a run when the evidence is weak.

## Try it

Needs Node 22.18 or newer. macOS on Apple Silicon or Linux.

```bash
npm ci
npm run setup        # downloads TrajectDB 1.14.2 into .tools/ and checks its checksum
npm run db           # starts it on 127.0.0.1:4318, leave it running
npm run check -- path/to/runs.json
```

`npm test` runs the unit tests. No model key is needed for any of this.

## Licence

MIT
