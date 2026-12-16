# Tools

Run from the root of the repo. **Use these before writing a script or doing the steps by hand**;
if something is missing and will be wanted again, add an option here rather than a throwaway.
`--help` after `pnpm check`, `ship`, `bench`, `shot`, `prof` and `stats` lists the options.

| I want to | Run |
|---|---|
| Set up a new computer | `pnpm bootstrap` |
| Play it while developing | `pnpm dev` |
| Know if everything still holds (types and tests, every project) | `pnpm check` (under a minute); `--full` adds the build and a smoke test; GitHub runs `--full` on pull requests |
| Push what I committed | `pnpm ship`: pulls, checks the two together, pushes |
| See how something looks | `pnpm shot cockpit`, `pnpm shot --at 950,700`: a picture from anywhere, without the menus |
| Know if a change made drawing slower | `pnpm bench` |
| Compare speed and pictures with another commit | `pnpm bench --against main~3` |
| Know how long the start menu and the start of a flight take | `pnpm bench --menu`; `--against main~3` compares |
| Find what makes it slow | `pnpm prof flight`: the functions, garbage, textures and meshes of one scene |
| Measure on a phone or headset | `pnpm bench --serve`, then `pnpm bench --results` |
| See what players and testers get: frame rates, aircraft loading, errors, controllers | `pnpm stats`; `--remote` for production |
| Open owner reports | `pnpm --filter controller dev` → Telemetry. Leave the token blank for local dev writes. For a remote API use HTTPS and the server's admin token. The token stays in the tab's form until you leave the report page. |
| Copy the production database here | `pnpm db:pull` |
| Ship the controller database | `pnpm controllers:export` (CONTROLLER_DB.md) |
| Rebuild the aircraft or tree models | `pnpm models`, `pnpm trees` (need Blender) |
| Build a real place, terrain or world tiles | `pnpm --filter geodata build-place <ICAO>` and others (TERRAIN.md) |
| Edit race tracks, or controllers | `pnpm --filter race-track-builder dev`, `pnpm --filter controller dev` |

`bench`, `shot` and `prof` need Playwright's Chromium, once:
`pnpm --filter @f-light/web exec playwright install chromium` (`pnpm bootstrap` does it). Their
pictures and numbers go to `apps/web/.perf` (not in git). More on them: PERFORMANCE.md.

## Pictures
`pnpm shot` takes a view (`chase`, `cockpit`, `onboard`, `ground`), a scene of the benchmark
(`houses`, `woods`, `overview`…), a place on the map (`--at x,z --away 60 --up 35`) or a camera
(`--eye x,y,z --look x,y,z`). `--aircraft`, `--preset`, `--season`, `--map` and `--size` change
the rest; `--ui` keeps the buttons. With `--at`, the camera looks into the sun, so shadows fall
towards it and show; `--sun behind` hides most of them behind what casts them.

## Pushing
`pnpm ship` wants everything committed. It stops without pushing if the pull conflicts or a check
fails, and starts again if someone else pushed meanwhile.
