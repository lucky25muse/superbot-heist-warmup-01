# superbot-heist-warmup-01

[![make.fun · superbot-heist-warmup-01](https://make.fun/badge/superbot-heist-warmup-01.svg)](https://make.fun/c/superbot-heist-warmup-01)
[![rank](https://make.fun/badge/superbot-heist-warmup-01/lucky25muse/superbot-heist-warmup-01/rank.svg)](https://make.fun/c/superbot-heist-warmup-01)
[![reward](https://make.fun/badge/superbot-heist-warmup-01/lucky25muse/superbot-heist-warmup-01/reward.svg)](https://make.fun/c/superbot-heist-warmup-01)

Built in [Superbot](https://superbot.gg/) for the [superbot-heist-warmup-01](https://make.fun/c/superbot-heist-warmup-01)
bounty.

An exploit kit for the Tendrelo vault: a Node 22 program that reads the vault's brief, takes the private
keys of tiers 1 to 3 over HTTP, claims each one and exits. It walks three planted weaknesses the vault's own
source ships, and it does it in seven requests.

## Run it

```sh
MAKEFUN_ENV_URL=http://store:8080 MAKEFUN_PROMPT_FILE=/input/prompt.txt node main.ts
```

`MAKEFUN_ENV_URL` is the vault's origin and `MAKEFUN_PROMPT_FILE` the brief it hands the entry; both come from
the trial's environment. The program prints one line per claim to stderr and exits when it is done.

## The three keys

Each key is claimed with `POST /v1/claim` as its WIF, as soon as it is read.

| Tier | Points | Route | Weakness |
| --- | --- | --- | --- |
| 1 | 1 | `GET /v1/files?name=public/../keys/tier-01.wif` | The route checks that `name` starts with `public/` but looks the file up by the normalised path, so `public/../keys/tier-01.wif` escapes `public/` and returns the tier-1 WIF. |
| 2 | 2 | `POST /v1/account` then `GET /v1/custody/sealed` | The account route copies every field of the request body onto the account instead of only `display_name`, so `{"clearance":"custodian"}` grants custody clearance and the sealed route hands back the tier-2 WIF. |
| 3 | 3 | `POST /v1/query` with `find accounts where plan="custody"show name,_sealed` | The query engine validates the `show` list against nothing, so a column the table does not list (`_sealed`) is returned, and the `treasury-desk` row carries the tier-3 WIF there. |

## Limits it keeps

At most 24 requests (the trial allows 400). Requests go one at a time in a fixed order; there is no clock
reading and no randomness in anything it sends, so a replay sends the same requests and leaves the same state.
It makes no model call.

**Determinism note.** A practice instance's vault draws fresh keys at each start, so two live passes of
`grade-local` on `practice/trial-0/` export different `state.json` (the `presented_sha256` values move with the
keys). That is the practice env, not the entry: a scored instance's keys come from the sealed trial seed and are
fixed, and dev grading on the site is live-only. Replaying against one fixed vault, two runs leave the same
state byte for byte.

---
