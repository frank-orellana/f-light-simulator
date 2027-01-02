p='apps/web/src/render/scene.ts'; s=open(p).read()
def r(a,b):
    global s
    assert s.count(a)==1,a; s=s.replace(a,b)
r("    setCovered(on) { keepPictures(covered = on); },","    setCovered(on) { if (covered && !on) { const g = globalThis as never as { __log: { off?: number } }; (g.__log ??= [] as never).off = performance.now(); } keepPictures(covered = on); },")
r("    cost.cpu = drawn + built - now;","    { const g = globalThis as never as { __log: unknown[] }; (g.__log ??= []).push([now, dt * 1000, covered, tilesAwaited(), buildsNeeded(), slicesUnderWay(), !!field?.whole, field?.version ?? 0, field?.trees.length ?? 0, counters.drawCallsCounter.current, drawn + built - now, built]); }\n    cost.cpu = drawn + built - now;")
open(p,'w').write(s)
