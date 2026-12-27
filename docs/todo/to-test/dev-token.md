# To test: the dev server's admin token (PR, cloud/dev-write-token)

On the PC, after pulling. Nothing in the game changes.

1. Stop every running `pnpm dev`, then start it again in one copy. Look for `~/.f-light/dev-admin-token-8787`
   (on Windows `C:\Users\<you>\.f-light\dev-admin-token-8787`): it holds one line. Fails if it is missing.
2. Open the controllers app (`pnpm --filter game-controllers dev`) and change something small, such as a
   controller's note, then change it back. Fails if it says the server only takes changes from the owner.
3. In the controllers app, put a controller into the game (Ship to game) and take it out again. Fails on an
   error.
4. `pnpm bug-reports`: it lists the reports as before. Fails with "a token is needed".
5. From another device on the Wi-Fi, or from the PC with its LAN address:
   `curl -X POST http://<the PC's LAN address>:8787/v1/controllers/seed` answers 403 `forbidden`. Fails on 200.
6. The game in dev still flies, reads its controllers and sends a bug report (F9). Fails if any of them breaks.
