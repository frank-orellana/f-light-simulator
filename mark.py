p='apps/web/src/render/scene.ts'; s=open(p).read()
def r(a,b):
    global s
    assert s.count(a)==1,a; s=s.replace(a,b)
MARK="if (covered && !on) { const g = globalThis as never as { __log: { off?: number } }; (g.__log ??= [] as never).off = performance.now(); } "
if "setCovered(on) { keepPictures" in s: r("setCovered(on) { keepPictures", "setCovered(on) { "+MARK+"keepPictures")
else: r("    setCovered(on) {\n", "    setCovered(on) {\n      "+MARK+"\n")
r("    cost.cpu = drawn + built - now;","    { const g = globalThis as never as { __log: unknown[] }; (g.__log ??= []).push([now, dt * 1000, covered, tilesAwaited(), buildsNeeded(), slicesUnderWay(), !!field?.whole, field?.version ?? 0, field?.trees.length ?? 0, counters.drawCallsCounter.current, drawn + built - now, built]); }\n    cost.cpu = drawn + built - now;")
open(p,'w').write(s)
