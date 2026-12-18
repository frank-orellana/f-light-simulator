# To do: Bugs and checks

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

Known issues, to deal with later:
- [P] The RC helicopter's cockpit view is broken: it shows the helicopter from behind, not a
      cockpit, nor from on top as an FPV camera would (2026-12-18, Frank).
- [ ] Quest 3 (2D browser, tested on main 2026-12-09): its own controllers are not gamepads
      outside WebXR; a RadioMaster Pocket (ExpressELRS) works. High: 44-45 fps, RC view 27.
      Medium: 72 fps (the display's cap), RC view 53. Probably mostly the radio screen's
      video, fixed on 2026-12-15 (DONE.md). See TREES.md, Steps 1 and 2.
      RC view measured again on 2026-12-15: Quest 3 High 64, Medium 90 (its cap). Budget phone
      (PowerVR, 7 to 14 before) Low 24, Medium 17.
- [ ] Selection screen: the model takes 15 s to show on the BV and kPad phones, 8 s on the S21
      Ultra, before a map is even chosen; and changing the map loads the model again
      (2026-12-17, Frank).
- [ ] Dev server, dev only:
      - [ ] Right after Vite re-optimises the Babylon dependencies, the first load can fail a
        shader (served HTML). A reload fixes it. Restart `pnpm dev` after a new Babylon import.
- [ ] Performance, found with `pnpm bench` (PERFORMANCE.md):
      - [ ] A cross-country flight in `pnpm bench` with the streamed world, from tiles kept on disk: it
        leaves that world out, so it missed the stutter of December 2026 (PERFORMANCE.md). Count the
        frames over 50 and 100 ms and the tiles asked for while standing still (should be 0).
      - [ ] **Loading** (PERFORMANCE.md, Loading). The aircraft come first since 2026-12-15; the
        scenery still holds the script for seconds, and Fly waits for it on slow phones:
            - [ ] Look at `pnpm stats --remote` after a release: are the aircraft quicker on phones?
            - [ ] Phones, 2026-12-17, dev server, first load (`?debug=1`): kPad, the aircraft
              shows 5.8 s after opening (was about 15), S21 Ultra 5.8 s (preview model 0.4 s).
              BV4900 Pro: the menu came only after 16 s, its preview model loaded at 16.2 s
              (4.2 s, 2.6 of it compiling), but the aircraft never showed in the next 90 s
              (`.stage .drag` absent). Look at it first: the shared 3D view (`ui/turntable.ts`)
              may not come back onto the page after the off-page preload on that phone.
            - [ ] The map's ground and buildings in pieces too (`buildField`: one task of 2 s with
              the CPU 4× slower; the trees are done): `terrainMeshes` first.
            - [ ] Smaller tree pictures: `billboards.png` is 2.7 MB; KTX2, below.
      - [ ] The woods on Medium and High, slow on nearly every device (Quest 3 46 fps, HP Pavilion
        30, S21 Ultra on High 10-15): on Medium, most of it is the near trees' leaf clusters.
        The most important one for VR.
      - [ ] The first preset on slow phones: the browser tells the memory only over HTTPS, and
        Firefox never, so an 8-core budget phone starts on Medium (4 to 18 fps) and takes about
        25 s to go down to Low (`guessPreset`, `checkFrameRate`):
      - [ ] S21 Ultra, Firefox, High: slower since 2026-12-15 (chase 55, then 46 fps), not from
        heat. The trees drawn near to far? Try without `setRenderingOrder` (`scene.ts`).
      - [ ] Draw calls: a tile of houses is three meshes (walls, gables, slopes). As one it would
        be a third of the calls, in the view and in the shadow maps.
      - [ ] Texture memory: 150 MB on Low, 280 on High. The ground photos, the world's base
        picture and the trees' are over 100 of them; as KTX2 about a quarter or less.
      - [ ] Garbage: about 160 KB a frame on High, most of it Babylon binding materials and
        checking the aircraft's shadow. Every collection is a stutter in VR.
      - [ ] A VR scene in the benchmark: two eyes, perhaps with an emulated headset (Meta's
        Immersive Web Emulator) in headless Chromium.
- [ ] Check with a free camera from outside the flying area that window bands and roofs no
      longer show through the boundary wall (fixed 2026-12-16, DONE.md).
- [ ] Boundary haze wall: check it up close on a phone and on a computer.
- [ ] Stall warning: tune the 0.85 on / 0.80 off thresholds in flight (it now beeps, and the
      wing buffets from 0.9: heard, and shaking the views on board).
